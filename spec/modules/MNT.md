# FR-MNT — Bảo trì

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` Mục A15 · 20 FR  
> Trạng thái AC: **hoàn thành** (FR-MNT-05, 06 soát lại và FR-MNT-17 thêm ngày 2026-10-17 theo ADR-0015 — dừng bán an toàn & chế độ DRAINING)  
> Phụ trách: Hoàng (TV4) / Tài  
> Mức chi tiết: AC cho FR có điều kiện; CRUD để dạng phát biểu

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`,
`spec/decisions/0015-dung-ban-an-toan-va-bao-ve-khach-tai-may.md`,
`spec/decisions/0037-hoan-thien-theo-nhan-xet-review-1.md` (mục 1),
`spec/decisions/0038-hoan-thien-theo-nhan-xet-review-2.md` (mục 1, 2),
`spec/decisions/0042-phieu-cuoi-cung-pass-mo-ban-lai.md`, `spec/decisions/0050-tu-tao-phieu-khi-chuyen-bao-tri.md`

## FR-MNT-01 — Tạo phiếu bảo trì thủ công

**Tuyên bố:** Hệ thống phải cho phép Operations Staff tạo phiếu bảo trì thủ công cho một máy.

**Dấu vết:** BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Operations Staff có quyền bảo trì, Khi tạo phiếu cho một máy, Thì hệ thống tạo phiếu gắn với đúng máy.
- AC2: Cho yêu cầu tạo phiếu không xác định được máy, Khi gửi yêu cầu, Thì hệ thống từ chối tạo phiếu.

**Kiểm tra:** `test_FR_MNT_01_create_ticket`

## FR-MNT-02 — Phân công phiếu cho một tài khoản Operations Staff

**Tuyên bố:** Hệ thống phải giao phiếu bảo trì cho một tài khoản Operations Staff cụ thể của nền tảng: tự giao người vận hành phụ trách máy, hoặc để nhân sự tự nhận phiếu chưa có người (ADR-0066 mục 2, thay ADR-0057).

**Dấu vết:** BR-004, BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho máy có người vận hành phụ trách (FR-MCH-22), Khi tạo phiếu bảo trì cho máy, Thì phiếu giao ngay cho người đó và người đó nhận thông báo `MAINTENANCE_TICKET_ASSIGNED`.
- AC2: Cho phiếu chưa có người, Khi nhân sự xử lý được bảo trì tự nhận, Thì phiếu ghi người đó; người không xử lý được bảo trì bị từ chối. Giao cho người khác trả 403 `FORBIDDEN_SCOPE`, nhận phiếu đã có người khác trả 409 `ALREADY_ASSIGNED`.

> Nền tảng có thể có nhiều tài khoản Operations Staff phụ trách máy/địa điểm khác nhau, nên việc
> phân công vẫn cần thiết sau khi gộp Operations Manager và Technician thành một vai trò duy nhất
> (`docs/FR_NFR_SCENTSTATION.md` Phần D, FR-AUTH-12).

**Kiểm tra:** `test_FR_MNT_02_*` (`tests/integration/test_mnt_maintenance.test.ts`, `tests/integration/test_adr_0029_platform_notifications.test.ts`)

## FR-MNT-03 — Phân loại phiếu

**Tuyên bố:** Hệ thống phải phân loại phiếu bảo trì theo nhóm sự cố, mức độ nghiêm trọng, độ ưu tiên và hạn xử lý.

**Dấu vết:** BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho phiếu bảo trì được tạo, Khi hệ thống lưu thông tin phân loại, Thì phiếu có nhóm sự cố, mức độ nghiêm trọng, độ ưu tiên và hạn xử lý.
- AC2: Cho phiếu thiếu một thông tin phân loại bắt buộc, Khi hệ thống hoàn tất tạo phiếu, Thì hệ thống không lưu phiếu ở trạng thái hoàn chỉnh.

**Kiểm tra:** `test_FR_MNT_03_ticket_classification`

## FR-MNT-04 — Trạng thái phiếu

**Tuyên bố:** Hệ thống phải quản lý trạng thái phiếu theo tập: OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED.

**Dấu vết:** BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho phiếu bảo trì, Khi trạng thái được cập nhật theo quy trình, Thì hệ thống chỉ lưu một giá trị thuộc tập trạng thái quy định.
- AC2: Cho giá trị trạng thái ngoài tập quy định, Khi yêu cầu cập nhật, Thì hệ thống từ chối giá trị đó.

**Kiểm tra:** `test_FR_MNT_04_ticket_status`

## FR-MNT-05 — Yêu cầu đưa máy vào bảo trì qua chế độ DRAINING
**Tuyên bố:** Hệ thống phải cho phép Operations Staff yêu cầu đưa máy vào bảo trì: máy chuyển sang DRAINING, phục vụ nốt đơn đã thanh toán và lệnh đang chạy, rồi tự chuyển sang MAINTENANCE khi không còn lệnh xịt khách hàng hiệu lực, đơn chờ thanh toán hay đơn chờ lượt (ADR-0015).

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M · **API:** `PUT /machines/{id}/mode`

**Tiêu chí xét tuyển**

- AC1 (Chuyển sang DRAINING): Cho Operations Staff gửi yêu cầu chuyển máy `M` sang bảo trì mềm, Khi gọi `PUT /machines/{id}/mode` với `mode = 'DRAINING'`, Thì máy chuyển `operating_mode = 'DRAINING'`, kiosk dừng nhận đơn mới và hiển thị thông báo máy chuẩn bị bảo trì.
- AC2 (Tự chuyển MAINTENANCE khi cạn đơn): Cho máy đang ở `DRAINING`, Khi không còn lệnh xịt khách hàng nào đang gửi/chờ kết quả, không còn đơn nào ở `CREATED`/`PENDING_PAYMENT`, và không còn đơn `PAID` nào trong hàng đợi chờ lượt, Thì hệ thống tự động cập nhật `operating_mode = 'MAINTENANCE'`, sinh thông báo cho các Brand Admin có slot trên máy (FR-MNT-07) và ghi AuditLog.
- AC3 (Chuyển thẳng nếu máy rảnh): Cho máy `M` đang không có đơn hàng dở dang hay lệnh xịt nào, Khi yêu cầu đưa vào bảo trì, Thì máy có thể tự động chuyển ngay từ `DRAINING` sang `MAINTENANCE`.
- AC4 (Mở phiếu tại máy, ADR-0037): Cho máy `NORMAL`, Khi mở phiếu qua `POST /maintenance-tickets/{id}/start`, Thì máy đi theo đúng luồng DRAINING ở trên và hệ thống ghi nhớ phiếu này (`machines.maintenance_ticket_id`). Máy ở chế độ khác thì giữ nguyên và không ghi nhớ phiếu.
- AC5 (Phiếu không mở được): Cho phiếu đã ghi kết quả xử lý, đã đạt `PASS` hoặc đã đóng, Khi mở phiếu, Thì hệ thống từ chối (409).
- AC6 (Đường khác): Cho máy đang giữ một phiếu, Khi Operations Staff đổi chế độ máy hoặc ép bảo trì, Thì hệ thống bỏ ghi nhớ phiếu đó, trừ phiếu tự tạo ở AC7 khi yêu cầu vẫn là bảo trì.
- AC7 (Tự tạo phiếu, ADR-0050): Cho máy chưa báo gỡ và không có phiếu chưa xong, Khi Operations Staff yêu cầu bảo trì hoặc ép bảo trì (kể cả khi máy đang ở `MAINTENANCE`), Thì trong cùng transaction hệ thống tạo một phiếu nhóm `OPERATOR_MAINTENANCE` với mô tả là lý do đã nhập, giao cho người phụ trách máy nếu có, và ghi nhớ phiếu đó. Yêu cầu lại khi phiếu này chưa xong thì không tạo thêm. Máy đã có phiếu khác chưa xong thì không tạo và không ghi nhớ phiếu nào.
- AC8 (Rút yêu cầu, ADR-0050): Cho máy còn `DRAINING`, Khi Operations Staff đưa máy về `NORMAL`, Thì phiếu `OPERATOR_MAINTENANCE` chưa ai bắt đầu được đóng (`CLOSED`) và ghi nhật ký.

**Kiểm tra:** `test_FR_MNT_05_enter_maintenance`, `test_FR_MNT_05_operator_mode_creates_ticket`, `test_FR_MNT_05_no_duplicate_ticket`, `test_FR_MNT_05_open_ticket_reused`, `test_FR_MNT_05_stuck_machine_gets_ticket`, `test_FR_MNT_05_cancel_draining_closes_ticket`, `test_FR_MNT_05_cancel_draining_keeps_started`

---

## FR-MNT-06 — Chặn tạo đơn khi máy DRAINING hoặc MAINTENANCE
**Tuyên bố:** Hệ thống phải từ chối tạo đơn hàng mới trên máy đang ở chế độ DRAINING hoặc MAINTENANCE (ADR-0015).

**Dấu vết:** BR-002, BR-010 · **Ưu tiên:** M · **API:** `POST /kiosk/machines/{serialNumber}/orders`

**Tiêu chí xét tuyển**

- AC1 (Từ chối khi DRAINING): Cho máy `M` đang ở chế độ `DRAINING`, Khi khách hàng/kiosk gửi yêu cầu tạo đơn hàng mới, Thì hệ thống từ chối với HTTP 409 `MACHINE_IN_MAINTENANCE` (hoặc `MACHINE_BUSY`).
- AC2 (Từ chối khi MAINTENANCE): Cho máy `M` đang ở chế độ `MAINTENANCE`, Khi kiosk gửi yêu cầu tạo đơn, Thì hệ thống từ chối với HTTP 409 `MACHINE_IN_MAINTENANCE`.
- AC3 (Bình thường khi NORMAL): Cho máy `M` ở `NORMAL` và các điều kiện slot hợp lệ, Khi gửi yêu cầu tạo đơn, Thì hệ thống cho phép tạo đơn thành công.

**Kiểm tra:** `test_FR_MNT_06_block_order_during_maintenance`

## FR-MNT-07 — Thông báo Brand Admin

**Tuyên bố:** Hệ thống phải thông báo cho tất cả Brand Admin có slot trên máy khi máy chuyển sang chế độ MAINTENANCE.

**Dấu vết:** BR-006, BR-012 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho máy có các slot đang thuộc các thương hiệu có hóa đơn hiệu lực, Khi máy chuyển sang MAINTENANCE, Thì hệ thống thông báo cho Brand Admin của các thương hiệu bị ảnh hưởng.
- AC2: Cho thương hiệu không có slot đang thuộc máy, Khi máy chuyển sang MAINTENANCE, Thì Brand Admin của thương hiệu đó không nhận thông báo ảnh hưởng máy.

**Kiểm tra:** `test_FR_MNT_07_maintenance_notification`

## FR-MNT-08 — Xem dữ liệu chẩn đoán máy

**Tuyên bố:** Hệ thống phải cho phép Operations Staff xem dữ liệu cảm biến, mã lỗi và sự kiện thiết bị gần đây của máy được phân công.

**Dấu vết:** BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Operations Staff được phân công máy, Khi xem dữ liệu chẩn đoán, Thì hệ thống trả về dữ liệu cảm biến, mã lỗi và sự kiện thiết bị gần đây của máy đó.
- AC2: Cho Operations Staff không được phân công máy, Khi yêu cầu dữ liệu chẩn đoán của máy đó, Thì hệ thống từ chối truy cập.

**Kiểm tra:** `test_FR_MNT_08_view_device_diagnostics`

## FR-MNT-09 — Xịt chẩn đoán

**Tuyên bố:** Hệ thống phải cho phép Operations Staff thực hiện lượt xịt chẩn đoán trên slot được chọn sau khi xác thực lại.

**Dấu vết:** BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Operations Staff được phân công và đã xác thực lại, Khi chọn slot và thực hiện xịt chẩn đoán, Thì hệ thống tạo/thực hiện lượt xịt chẩn đoán trên đúng slot.
- AC2: Cho Operations Staff chưa xác thực lại, Khi yêu cầu xịt chẩn đoán, Thì hệ thống từ chối thao tác.

**Kiểm tra:** `test_FR_MNT_09_diagnostic_dispense`

## FR-MNT-10 — Ghi kết quả chẩn đoán

**Tuyên bố:** Hệ thống phải cho phép Operations Staff ghi kết quả chẩn đoán, nguyên nhân, biện pháp xử lý và linh kiện đã thay.

**Dấu vết:** BR-006, BR-008 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Operations Staff đang xử lý phiếu, Khi ghi kết quả chẩn đoán cùng nguyên nhân, biện pháp xử lý và linh kiện đã thay, Thì hệ thống lưu đầy đủ thông tin vào phiếu.
- AC2: Cho kết quả xử lý chưa được ghi nhận, Khi Operations Staff yêu cầu hoàn tất phiếu, Thì hệ thống không coi phiếu đã có kết quả xử lý.

**Kiểm tra:** `test_FR_MNT_10_diagnostic_result`

## FR-MNT-11 — Checklist sau bảo trì

**Tuyên bố:** Hệ thống phải cung cấp checklist kiểm tra sau bảo trì mà Operations Staff phải hoàn thành.

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho Operations Staff đang hoàn tất bảo trì, Khi mở bước kiểm tra sau bảo trì, Thì hệ thống cung cấp checklist.
- AC2: Cho checklist còn mục chưa hoàn thành, Khi Operations Staff yêu cầu hoàn tất bước kiểm tra, Thì hệ thống không cho ghi nhận checklist hoàn thành.
- AC3 (ADR-0037): Web và app nhân viên dùng chung 4 bước cho phiếu sửa và phiếu định kỳ: nguồn điện và kết nối mạng ổn định; khoang máy khô ráo, cửa đóng kín; kiểm tra áp suất và xịt thử đạt chuẩn; vệ sinh đầu vòi xịt và khu vực xung quanh. Phải tích đủ mới gửi được. Không lưu kết quả từng bước.

**Kiểm tra:** `test_FR_MNT_11_post_maintenance_checklist`

## FR-MNT-12 — Chặn NORMAL khi checklist chưa xong

**Tuyên bố:** Hệ thống phải từ chối đưa máy trở lại chế độ NORMAL khi máy còn phiếu bảo trì chưa xong, hoặc khi máy đã vào MAINTENANCE mà chưa có phiếu nào đạt checklist sau lần vào gần nhất (ADR-0037).

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho máy còn phiếu chưa đóng và chưa đạt `PASS` (ở bất kỳ trạng thái nào), Khi Operations Staff yêu cầu đưa máy về NORMAL, Thì hệ thống từ chối với 409 `MACHINE_IN_MAINTENANCE`.
- AC2: Cho máy đã vào MAINTENANCE kể từ lần về NORMAL gần nhất và chưa có phiếu nào đạt `PASS` sau lần vào MAINTENANCE gần nhất, Khi yêu cầu đưa máy về NORMAL, kể cả khi máy đã đi vòng qua DISABLED, Thì hệ thống từ chối với 409 `MACHINE_IN_MAINTENANCE`.
- AC3: Cho máy mới chỉ DRAINING, hoặc có phiếu đạt `PASS` sau lần vào MAINTENANCE gần nhất và không còn phiếu chưa xong, Khi yêu cầu đưa máy về NORMAL, Thì hệ thống không từ chối vì lý do checklist.
- AC4 (ADR-0042, ADR-0050): Cho máy đã vào bảo trì nhờ một phiếu, Khi một phiếu của máy đạt `PASS`, phiếu đã đưa máy vào bảo trì cũng đã `PASS` (chính phiếu này hoặc trước đó) và máy không còn phiếu chưa xong, Thì máy tự về NORMAL trong cùng transaction. Máy vào bảo trì bằng nút đổi chế độ hoặc ép bảo trì cũng theo quy tắc này nhờ phiếu tự tạo (FR-MNT-05 AC7); nếu lúc đó máy đã có phiếu khác chưa xong thì Operations Staff tự đưa máy về NORMAL.
- AC5: Cho phiếu đã đạt `PASS`, Khi gửi lại checklist hoặc ghi lại kết quả xử lý, Thì hệ thống từ chối và không đổi thời điểm `PASS`.

**Kiểm tra:** `test_FR_MNT_12_restore_normal`

## FR-MNT-13 — Chặn đóng phiếu thiếu kết quả

**Tuyên bố:** Hệ thống phải từ chối đóng phiếu bảo trì khi chưa ghi nhận kết quả xử lý.

**Dấu vết:** BR-006 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho phiếu chưa có kết quả xử lý, Khi Operations Staff yêu cầu đóng phiếu, Thì hệ thống từ chối đóng.
- AC2: Cho phiếu đã có kết quả xử lý, Khi Operations Staff yêu cầu đóng và các điều kiện khác hợp lệ, Thì hệ thống không từ chối vì thiếu kết quả.
- AC3 (ADR-0037): Cho phiếu chưa có biện pháp xử lý, Khi gửi checklist `PASS`, Thì hệ thống từ chối vì `PASS` kết thúc phiếu.

**Kiểm tra:** `test_FR_MNT_13_close_without_result`

## FR-MNT-14 — Lịch sử bảo trì máy

**Tuyên bố:** Hệ thống phải lưu lịch sử bảo trì của từng máy.

**Dấu vết:** BR-006, BR-008 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho máy phát sinh một phiếu bảo trì, Khi phiếu được cập nhật trong quá trình xử lý, Thì lịch sử bảo trì của máy lưu được sự kiện liên quan.
- AC2: Cho máy chưa có hoạt động bảo trì, Khi xem lịch sử, Thì hệ thống không tạo bản ghi bảo trì giả.

**Kiểm tra:** `test_FR_MNT_14_maintenance_history`

## FR-MNT-15 — Đính kèm ghi chú và hình ảnh

**Tuyên bố:** Hệ thống phải cho phép đính kèm ghi chú và hình ảnh vào phiếu bảo trì.

**Dấu vết:** BR-006 · **Ưu tiên:** S

**Tiêu chí xét tuyển**

- AC1: Cho phiếu bảo trì hợp lệ, Khi Operations Staff thêm ghi chú và hình ảnh, Thì hệ thống lưu các nội dung đính kèm với phiếu.
- AC2: Cho người dùng không có quyền chỉnh sửa phiếu, Khi cố thêm ghi chú hoặc hình ảnh, Thì hệ thống từ chối thao tác.

**Kiểm tra:** `test_FR_MNT_15_notes_images`

## FR-MNT-16 — Tính thời gian xử lý

**Tuyên bố:** Hệ thống phải tính thời gian từ khi phát sinh sự cố đến khi tiếp nhận và đến khi xử lý xong.

**Dấu vết:** BR-006 · **Ưu tiên:** S

**Tiêu chí xét tuyển**

- AC1: Cho sự cố có thời điểm phát sinh, thời điểm tiếp nhận và thời điểm xử lý xong, Khi hệ thống tính thời gian, Thì hệ thống cung cấp thời gian từ phát sinh đến tiếp nhận và từ phát sinh đến xử lý xong.
- AC2: Cho phiếu chưa có thời điểm tiếp nhận hoặc chưa có thời điểm xử lý xong, Khi xem thời gian xử lý, Thì hệ thống không coi khoảng thời gian chưa kết thúc là thời gian hoàn tất.

**Kiểm tra:** `test_FR_MNT_16_maintenance_timing`

---

## FR-MNT-17 — Ép máy chuyển sang MAINTENANCE khẩn cấp
**Tuyên bố:** Hệ thống phải cho phép Operations Staff ép máy chuyển thẳng sang MAINTENANCE kèm lý do bắt buộc trong trường hợp khẩn cấp; đơn bị ảnh hưởng đi theo FR-ORD-19 (ADR-0015).

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M · ADR-0015 mục 4 · **API:** `PUT /machines/{id}/mode` với `force = true` (ADR-0017)

**Tiêu chí xét tuyển**

- AC1 (Ép bảo trì khẩn cấp): Cho máy `M` đang ở `NORMAL` hoặc `DRAINING` gặp sự cố nghiêm trọng, Khi Operations Staff gửi `PUT /machines/{id}/mode` với `operatingMode = MAINTENANCE`, `force = true` kèm lý do `reason = "Cháy nổ/khẩn cấp..."` và đã xác thực lại mật khẩu (`X-Reauth-Token`), Thì máy chuyển ngay lập tức sang `operating_mode = 'MAINTENANCE'`, không chờ xịt nốt.
- AC2 (Đơn hàng bị ảnh hưởng xử lý theo FR-ORD-19): Cho máy bị ép sang `MAINTENANCE` khi đang có đơn `PAID` chờ xịt hoặc lệnh xịt đang gửi dở dang, Khi lệnh bị hủy hoặc thiết bị từ chối, Thì toàn bộ các đơn hàng đó chuyển sang `FAILED`, đánh dấu `needs_manual_review = TRUE` và tạo Alert để hỗ trợ hoàn tiền cho khách hàng.
- AC3 (Bắt buộc lý do): Cho yêu cầu ép bảo trì nhưng không cung cấp `reason`, Khi gửi yêu cầu, Thì hệ thống từ chối với HTTP 400 `REASON_REQUIRED`.
- AC4 (Bắt buộc xác thực lại): Cho yêu cầu thiếu `X-Reauth-Token` hợp lệ, Khi gửi yêu cầu, Thì hệ thống từ chối với HTTP 403 `REAUTH_REQUIRED` (FR-AUTH-09).
- AC5 (Phiếu, ADR-0050): Khi ép bảo trì, Thì hệ thống tạo phiếu theo FR-MNT-05 AC7 với mức ưu tiên `HIGH`.

**Kiểm tra:** `test_FR_MNT_17_force_emergency_maintenance`, `test_FR_MNT_17_force_creates_ticket`

---

## FR-MNT-18 — Lịch kiểm tra định kỳ cho mọi máy

**Tuyên bố:** Hệ thống phải duy trì lịch kiểm tra định kỳ cho mọi máy, kể cả máy chưa gán nhân viên phụ trách, với chu kỳ mặc định `PERIODIC_MAINTENANCE_DEFAULT_DAYS` ngày (ADR-0036, ADR-0037).

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M · **API:** `PUT /machines/{id}/periodic-maintenance`

**Tiêu chí xét tuyển**

- AC1: Cho máy mới được tạo, Khi lưu máy, Thì mốc kiểm tra tiếp theo là thời điểm tạo cộng chu kỳ mặc định.
- AC2: Cho Platform Super Admin, Khi đổi người phụ trách hoặc chu kỳ mà không gửi mốc mới, Thì hệ thống giữ mốc hiện tại.
- AC3: Cho tài khoản không phải nhân sự nền tảng đang hoạt động có quyền xử lý bảo trì, Khi đặt làm người phụ trách, Thì hệ thống từ chối.
- AC4: Cho phiếu kiểm tra định kỳ, Khi phiếu đạt `PASS`, Thì mốc tiếp theo là thời điểm `PASS` cộng chu kỳ của máy. Phiếu sửa chữa không đổi lịch.

**Kiểm tra:** `test_FR_MNT_18_default_schedule`, `test_FR_MNT_18_update_schedule`, `test_FR_MNT_18_next_due_after_pass`

## FR-MNT-19 — Phiếu kiểm tra định kỳ và nhắc hạn

**Tuyên bố:** Hệ thống phải tự tạo phiếu kiểm tra định kỳ và nhắc người phụ trách trước hạn `PERIODIC_MAINTENANCE_REMIND_DAYS` ngày, mỗi mốc một lần và không tạo phiếu trùng (ADR-0036, ADR-0037).

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M

**Tiêu chí xét tuyển**

- AC1: Cho máy đến hạn trong `PERIODIC_MAINTENANCE_REMIND_DAYS` ngày và chưa có phiếu định kỳ chưa xong, Khi job chạy, Thì hệ thống tạo phiếu, giao cho người phụ trách và nhắc người đó một lần cho mốc này.
- AC2: Cho máy chưa gán người phụ trách, hoặc người phụ trách không còn xử lý được bảo trì, Khi job chạy, Thì phiếu chưa phân công và chỉ Platform Super Admin nhận nhắc nhở (ADR-0068 mục 5).
- AC3: Cho máy đã có phiếu định kỳ chưa xong ở bất kỳ trạng thái nào, hoặc nhiều job chạy song song, Khi job chạy, Thì không tạo thêm phiếu.
- AC4: Cho máy DISABLED, Khi job chạy, Thì bỏ qua máy đó.

**Kiểm tra:** `test_FR_MNT_19_unassigned_machine`, `test_FR_MNT_19_assigned_machine`, `test_FR_MNT_19_reminds_once`, `test_FR_MNT_19_concurrent_jobs`, `test_FR_MNT_19_no_duplicate_ticket`

## FR-MNT-20 — Phiếu bảo hành

**Tuyên bố:** Hệ thống phải cho phép tạo phiếu bảo hành ghi nhà cung cấp nhận bảo hành và mã phiếu bảo hành, và theo dõi phiếu ở trạng thái chờ trong lúc nhà cung cấp sửa (ADR-0038).

**Dấu vết:** BR-006 · **Ưu tiên:** M · **API:** `POST /maintenance-tickets`, `POST /maintenance-tickets/{id}/warranty`

**Tiêu chí xét tuyển**

- AC1: Cho phiếu nhóm `WARRANTY`, Khi tạo phiếu mà thiếu nhà cung cấp, Thì hệ thống từ chối với `VALIDATION_ERROR`. Mã phiếu bảo hành nhập sau được.
- AC2: Cho phiếu nhóm khác, Khi tạo phiếu kèm nhà cung cấp hoặc mã phiếu bảo hành, Thì hệ thống từ chối với `VALIDATION_ERROR`.
- AC3: Cho người dùng tạo phiếu, Khi chọn nhóm chỉ hệ thống tạo (`PERIODIC_INSPECTION`, `CONSECUTIVE_DISPENSE_FAILURES`, `ACTUATOR_FAULT`, `MACHINE_OFFLINE`, `OPERATOR_MAINTENANCE`), Thì hệ thống từ chối với `VALIDATION_ERROR`.
- AC4: Cho phiếu bảo hành chưa ghi kết quả, Khi Operations Staff gửi bảo hành, Thì phiếu sang `WAITING_PART`, lưu nhà cung cấp và mã phiếu bảo hành, ghi nhật ký phiếu và AuditLog; chế độ máy không đổi. Gọi lại khi đang `WAITING_PART` thì sửa thông tin.
- AC5: Cho phiếu không phải bảo hành, Khi gửi bảo hành, Thì hệ thống từ chối với `VALIDATION_ERROR`. Cho phiếu đã ghi kết quả, đã đạt `PASS` hoặc đã đóng, Thì hệ thống từ chối với 409.
- AC6: Cho phiếu bảo hành, Khi nhận hàng về, Thì nhân viên mở phiếu tại máy hoặc ghi kết quả xử lý; checklist (FR-MNT-11) và chặn về `NORMAL` (FR-MNT-12) áp như phiếu thường.

**Kiểm tra:** `test_FR_MNT_20_create_warranty_ticket`, `test_FR_MNT_20_warranty_requires_provider`, `test_FR_MNT_20_other_ticket_rejects_warranty_fields`, `test_FR_MNT_20_system_category_rejected`, `test_FR_MNT_20_db_enforces_warranty_fields`, `test_FR_MNT_20_send_to_warranty_waiting_part`, `test_FR_MNT_20_warranty_lifecycle_checklist`, `test_FR_MNT_20_send_rejected_for_non_warranty`, `test_FR_MNT_20_send_rejected_after_result`, `test_FR_MNT_20_send_requires_permission`, `test_FR_MNT_20_send_to_warranty_from_web`

## FR-MNT-21 — Đạt kiểm tra sau bảo trì phải thấy đủ bình

**Tuyên bố:** Hệ thống phải từ chối ghi nhận kiểm tra sau bảo trì đạt khi công tắc bình báo một slot đang có chai không thấy bình (ADR-0065 mục 4).

**Dấu vết:** BR-006, BR-010 · **Ưu tiên:** M · ADR-0065 · **API:** `POST /maintenance-tickets/{id}/post-test`

**Tiêu chí xét tuyển**

- AC1: Cho máy có slot hệ thống ghi đang có chai (`machine_slots.active_bottle_id` khác NULL) mà công tắc bình báo `ABSENT` (máy ONLINE, bản tin không cũ hơn `MACHINE_OFFLINE_SEC`), Khi Operations Staff gửi checklist với `result = PASS`, Thì hệ thống từ chối với 409 `BOTTLE_NOT_DETECTED`, nêu các slot thiếu bình; phiếu, chế độ máy và thời điểm `PASS` không đổi.
- AC2: Cho slot có chai mà trạng thái bình là `UNKNOWN` (máy không ONLINE, bản tin cũ, chưa có bản tin hoặc máy tự báo UNKNOWN), Khi gửi `PASS`, Thì hệ thống không từ chối vì lý do bình, giống FR-INV-43.
- AC3: Cho slot không có chai theo hệ thống, Khi công tắc báo `ABSENT`, Thì không tính là thiếu bình.
- AC4: Cho checklist với `result = FAIL`, Khi gửi, Thì hệ thống không xét bình.
- AC5 (Web): Pop-up checklist hiện trạng thái công tắc của từng slot đang có chai và khóa nút gửi khi chọn Đạt mà còn slot báo `ABSENT`.

**Kiểm tra:** `test_FR_MNT_21_pass_requires_bottles_present`, `test_FR_MNT_21_unknown_presence_does_not_block`, `test_FR_MNT_21_fail_not_blocked`
