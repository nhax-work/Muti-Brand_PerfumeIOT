# ADR-0066 — Truy vết chai theo slot, người phụ trách máy tự phân công việc, CCCD của nhân sự

Ngày: 20/12/2026. Theo góp ý của người dùng sau khi thử luồng rút bình (ADR-0062 mục 1).

## Bối cảnh

Công tắc bình chỉ biết có bình, không biết đúng bình (ADR-0062). Một nhân sự nền tảng đứng trước máy có thể lắp
chai không tem rồi nhập mã tem của chai thật để mở khóa slot. Người xác nhận ở vai trò khác cũng chỉ xem ảnh, không
tới máy. Phần mềm không chặn được việc tráo; chặn hẳn cần máy tự nhận ra chai (chip NFC trong tem), là hướng phát
triển phần cứng. Mục tiêu của ADR này là **truy vết chặt**: mỗi lần chai rời hay vào slot đều trả lời được ai, lúc
nào, trong phiếu nào, ảnh gì, đoạn camera nào; thương hiệu thấy và khiếu nại được; danh tính nhân sự được xác minh.

Trước ADR này: rút bình trong bảo trì không báo thương hiệu (FR-ALR-19 AC3); mở khóa bằng mã tem không cần ảnh và
không hiện ai mở; nhật ký kiểm toán chỉ có UUID; yêu cầu trích camera chỉ gắn với phiếu nạp; phiếu bảo trì, cảnh
báo, khiếu nại hoàn tiền do người phân công chọn tay.

## Quyết định

### 1. Người phụ trách máy

Mỗi máy có một nhân viên vận hành phụ trách (`machines.operations_staff_id`, đổi tên từ
`periodic_maintenance_staff_id`) và một nhân viên kho phụ trách (`machines.inventory_staff_id`, mới).

- `PUT /machines/{id}/staff` (Platform Super Admin): đặt hai người. Người vận hành phải là Operations Staff đang hoạt
  động, người kho phải là Inventory Staff đang hoạt động, và cả hai phải đã có CCCD (mục 7). Sai vai trò thì 400
  `VALIDATION_ERROR`, chưa có CCCD thì 409 `IDENTITY_DOCUMENT_REQUIRED`. `null` là bỏ trống. Mỗi lần đổi ghi một
  AuditLog `mch.machine.staff_updated`, kèm danh sách việc đã chuyển người.
- `GET /machines/{id}` trả thêm `operationsStaffName`, `inventoryStaffName` để mọi nhân sự thấy ai phụ trách.
- `PUT /machines/{id}/periodic-maintenance` thôi nhận `staffId` làm người phụ trách riêng: gửi kèm thì đi đúng đường
  của `PUT /machines/{id}/staff` cho vai trò vận hành. `Machine.periodicMaintenanceStaffId` giữ lại, cùng giá trị với
  `operationsStaffId`, để client cũ đọc được.
- ~~Người phụ trách không giới hạn quyền~~ (thay bởi ADR-0068: nhân sự chỉ xem, thao tác trên máy mình phụ trách). Người phụ trách là người được giao
  việc và nhận thông báo.

### 2. Tự phân công, bỏ phân công thủ công

Việc phát sinh trên máy tự giao cho người phụ trách đúng vai trò ngay khi tạo:

| Việc | Giao cho |
|---|---|
| Phiếu bảo trì (mọi nguồn: tạo tay, tự tạo từ cảnh báo, định kỳ, `OPERATOR_MAINTENANCE`) | vận hành |
| Cảnh báo `LOW_STOCK`, `SLOT_EMPTY` | kho |
| Cảnh báo khác | vận hành |
| Phiếu khiếu nại hoàn tiền (máy của đơn, hoặc máy khách khai) | vận hành |
| Yêu cầu trích camera (mục 5, FR-INV-39) | vận hành |

- Đổi người phụ trách thì việc chưa làm của máy chuyển sang người mới trong cùng transaction: phiếu `OPEN`,
  `ASSIGNED`, `REOPENED`, `WAITING_PART`; cảnh báo `OPEN`, `ACKNOWLEDGED`; khiếu nại `OPEN`; yêu cầu trích hình
  `OPEN`. Phiếu đang làm (`IN_PROGRESS`, `POST_TEST`) giữ người đang làm. Mỗi phiếu chuyển có một dòng nhật ký phiếu;
  AuditLog của lần đổi liệt kê mọi việc đã chuyển.
- Người được tự giao nhận thông báo (`MAINTENANCE_TICKET_ASSIGNED`, `ALERT_ASSIGNED`, `REFUND_CLAIM_ASSIGNED`,
  yêu cầu trích hình). Cảnh báo vẫn báo thương hiệu như trước.
- Máy chưa có người phụ trách thì việc chưa giao ai và ~~mọi người có quyền đều được báo~~ chỉ Platform Super Admin được
  báo (ADR-0068 mục 5).
- Bỏ phân công thủ công trên web. Các endpoint `POST /maintenance-tickets/{id}/assign`, `/alerts/{id}/assign`,
  `/refund-claims/{id}/assign` chỉ còn cho **tự nhận** việc chưa giao ai (app nhân viên đã nộp dùng nút này). Giao cho
  người khác trả 403 `FORBIDDEN_SCOPE`; nhận việc đã có người khác trả 409 `ALREADY_ASSIGNED`. Tự nhận không tự báo
  chính mình.

### 3. Nhật ký chai của slot

Bảng mới `slot_bottle_events`, chỉ thêm (trigger chặn sửa, xóa như `audit_logs`). Mỗi dòng: máy, slot, chai hệ thống
ghi lúc đó, loại sự kiện, thời điểm, người chịu trách nhiệm, phiếu liên quan.

- Loại: `REMOVED` (công tắc chuyển sang `ABSENT`), `REINSERTED` (từ `ABSENT` về `PRESENT`), `UNLOCKED` (mở khóa bằng mã
  tem), `REFILL_CLOSED` (đóng phiếu nạp của slot).
- Chỉ ghi khi trạng thái công tắc **đổi**: `machine_slots.last_bottle_presence` giữ trạng thái chắc chắn gần nhất
  (`PRESENT`/`ABSENT`); `UNKNOWN` không đổi nó. Slot không có chai cũng ghi, để thấy bình lắp ngoài phiếu.
- Người chịu trách nhiệm của `REMOVED`/`REINSERTED`: phiếu nạp `STARTED` của slot thì là người nạp; không có thì phiếu
  bảo trì `IN_PROGRESS` của máy thì là người xử lý phiếu; không có cả hai thì để trống (`attribution = UNATTRIBUTED`)
  và ghi kèm hai người phụ trách máy lúc đó.
- `GET /machines/{id}/bottle-events` cho nhân sự nền tảng; `GET /slot-rentals/{id}/bottle-events` cho Brand Admin của
  hóa đơn (chỉ sự kiện trong thời gian hóa đơn giữ slot).

### 4. Mở khóa bằng mã tem phải có bằng chứng

`POST /slots/{id}/bottle-check` thành multipart: mã tem, **ảnh tem trên chai đang nằm trong slot** (bắt buộc) và ghi
chú. Ảnh lưu kho riêng tư. Dòng `UNLOCKED` ghi người mở, ảnh, ghi chú và cờ `selfConfirmed`: người mở cũng là người
chịu trách nhiệm của lần `REMOVED` hoặc `REINSERTED` gần nhất của slot. Cờ không chặn (như cờ người chiết cũng là
người lắp, ADR-0061), nhưng hiện cảnh báo trên web và kéo theo mục 5.

### 5. Camera tự động cho sự kiện chai

Yêu cầu trích camera và bằng chứng camera gắn thêm được với một sự kiện chai (`slot_bottle_event_id`), bên cạnh phiếu
nạp và phiếu khiếu nại. Hệ thống tự tạo yêu cầu trích hình khi:

- slot bị khóa vì rút bình mà không có người chịu trách nhiệm (`UNATTRIBUTED`), hoặc
- mở khóa có `selfConfirmed = true`.

Khung giờ: từ lúc rút tới lúc mở khóa (hoặc lúc tạo), nới `CAMERA_WINDOW_PADDING_SEC`. Yêu cầu do hệ thống tạo
(`requested_by` rỗng), giao cho người vận hành phụ trách; người đó không được là người của sự kiện (đã có quy tắc không
tự làm chứng, FR-INV-38 AC1). Brand Admin của slot xem được bằng chứng.

### 6. Thương hiệu được biết

- Brand Admin của hóa đơn đang bán trên slot nhận thông báo `SLOT_BOTTLE_UNLOCKED` mỗi lần mở khóa (thêm một câu khi
  người mở tự xác nhận), và `SLOT_BOTTLE_REMOVED` khi bình bị rút lúc máy đang sửa, kể cả rút trong phiếu bảo trì:
  nội dung có tên người chịu trách nhiệm (nếu có), giờ, phiếu liên quan. Rút ngoài bảo trì đã có cảnh báo
  `BOTTLE_REMOVED` mức HIGH báo thương hiệu (FR-ALR-19) nên không gửi thêm; rút trong phiếu nạp là việc thương hiệu
  đã yêu cầu nên không báo.
- Trang slot của Brand Admin có mục "Lịch sử chai" (mục 3), mở được ảnh tem của lần mở khóa và bằng chứng camera.
  Thương hiệu khiếu nại qua kênh khiếu nại có sẵn (ADR-0039). BR-012 không bị ảnh hưởng: chỉ slot của mình, tên nhân
  sự nền tảng không phải thông tin của thương hiệu khác.

### 7. CCCD của nhân viên vận hành và nhân viên kho

- Tạo tài khoản Operations Staff hoặc Inventory Staff (FR-USR-01) bắt buộc: ảnh mặt trước, ảnh mặt sau CCCD, số CCCD
  (12 chữ số), họ tên trên CCCD và xác nhận nhân viên đã đồng ý cho nền tảng lưu để định danh (Nghị định 13/2023/NĐ-CP).
  Super Admin không cần.
- Lưu ở bảng `staff_identity_documents` (module USR). Số CCCD và họ tên mã hóa bằng khóa PII (như tài khoản hoàn tiền,
  NFR-DAT-04), giữ thêm 4 số cuối để hiện và tìm. Hai ảnh **mã hóa trước khi lưu** vào kho tệp riêng tư; không có URL
  công khai.
- Chỉ Platform Super Admin xem: `GET /users/{id}/identity` trả số đầy đủ, họ tên và hai đường dẫn ảnh có hạn
  `CAMERA_EVIDENCE_URL_TTL_SEC`. Mỗi lần xem ghi AuditLog. Danh sách tài khoản chỉ có `hasIdentityDocument` và 4 số
  cuối. Không ai khác xem được, kể cả chính nhân viên.
- `PUT /users/{id}/identity` để bổ sung hoặc thay cho tài khoản cũ. Tài khoản chưa có CCCD vẫn làm việc nhưng không
  được đặt làm người phụ trách máy (mục 1).
- Tài khoản bị vô hiệu hóa: giữ thêm `STAFF_IDENTITY_RETENTION_DAYS` (365) ngày để còn truy vết sự kiện cũ, sau đó job
  xóa ảnh và bản mã, dòng còn `purged_at`. Hệ thống chưa có kích hoạt lại tài khoản; tải CCCD mới (`PUT`) thì hủy hạn
  xóa.

### 8. Hiện người thật

- `AuditLogEntry` thêm `actorName`, `actorEmail`; trang Nhật ký hiện tên, lọc theo người bằng chọn trong danh sách.
- Trang máy có bảng Nhật ký chai ngay dưới bảng Đối chiếu bình: mỗi lần rút, cắm lại, mở khóa, lắp qua phiếu nạp có
  người chịu trách nhiệm (hoặc nhãn "Không rõ người"), phiếu, ảnh tem, ghi chú, cờ tự xác nhận và trạng thái yêu cầu
  trích camera. Trang hóa đơn thuê hiện cùng bảng cho Brand Admin.

## Chưa làm

- App nhân viên (Flutter, đã nộp) chưa chụp ảnh tem khi mở khóa và chưa có màn hình CCCD; mở khóa và tạo tài khoản
  làm trên web.
- Quét tem chai khi chai rời máy (thay chai, trả hàng cho thương hiệu).
- Chip NFC trong tem và đầu đọc ở mỗi slot: cách duy nhất chặn được tráo chai.

## Hệ quả

- Migration: đổi tên cột người phụ trách máy, thêm `inventory_staff_id`, `machine_slots.last_bottle_presence`, bảng
  `slot_bottle_events`, `staff_identity_documents`; `camera_evidence` và `footage_requests` thêm đích sự kiện chai.
- Contract: openapi (endpoint mới và đổi ở mục 1–8), `errors.md` (`ALREADY_ASSIGNED`, `IDENTITY_DOCUMENT_REQUIRED`),
  `constraints.md` (`BOTTLE_EVENT_PHOTO_MAX_BYTES`, `STAFF_IDENTITY_RETENTION_DAYS`, `STAFF_IDENTITY_IMAGE_MAX_BYTES`).
- FR: thêm FR-MCH-22 (người phụ trách và tự phân công), FR-MCH-23 (nhật ký chai), FR-USR-08 (CCCD), NFR-SEC-09 (bảo vệ
  CCCD); sửa FR-MNT-02, FR-ALR-11, FR-ALR-19, FR-MCH-21, FR-INV-38, FR-INV-39, FR-ORD-20, FR-USR-02, FR-AUD-10.
- Tài khoản Operations Staff, Inventory Staff đang có phải bổ sung CCCD trước khi được đặt làm người phụ trách máy.
- Staging phải chạy migrate khi deploy.
