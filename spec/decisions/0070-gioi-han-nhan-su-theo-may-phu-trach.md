# ADR-0070 — Nhân viên vận hành và nhân viên kho chỉ xem, thao tác trên máy mình phụ trách

**Ngày:** 21/12/2026 · **Trạng thái:** đã duyệt 21/12/2026 · Theo yêu cầu của người dùng sau ADR-0066.

## Bối cảnh

ADR-0066 mục 1 giao mỗi máy một nhân viên vận hành (`machines.operations_staff_id`) và một nhân viên kho
(`machines.inventory_staff_id`), nhưng ghi rõ "người phụ trách không giới hạn quyền": mọi Operations Staff,
Inventory Staff vẫn xem và thao tác được trên mọi máy. Truy vết của ADR-0066 vì vậy còn hở: nhân viên của máy A
vẫn mở khóa slot, rút bình, nạp chai, xem camera của máy B.

FR-AUTH-12 (giới hạn Operations Staff theo địa điểm hoặc máy, ưu tiên S) đã có trong đặc tả nhưng chưa làm.
`Principal.scope` có kiểu `MACHINE` đọc từ `user_roles.scope_type`, chưa module nào dùng.

Người dùng đã chốt (21/12/2026):

1. Chặn ở API, không chỉ lọc trên web. App nhân viên dùng chung API nên bị giới hạn theo.
2. Máy chưa có người phụ trách vai trò nào thì chỉ Platform Super Admin thấy phần của vai trò đó.
3. Nhân viên kho chỉ thấy hàng dành cho máy mình, kể cả phần trong kho chưa lắp vào máy.

## Quyết định

### 1. Nguồn của phạm vi

Phạm vi máy của một nhân sự lấy từ người phụ trách máy hiện tại (ADR-0066), không từ `user_roles.scope_type`:

- Operations Staff `U` phụ trách các máy có `operations_staff_id = U`.
- Inventory Staff `U` phụ trách các máy có `inventory_staff_id = U`.
- Tài khoản mang cả hai vai trò phụ trách hợp của hai tập.
- Platform Super Admin không bị giới hạn. Brand Admin giữ nguyên phạm vi thương hiệu (FR-AUTH-07), ADR này
  không đổi gì cho họ.

Phạm vi tính theo **người phụ trách hiện tại**, không theo thời gian: đổi người phụ trách (`PUT /machines/{id}/staff`)
thì người mới thấy toàn bộ lịch sử của máy, người cũ mất quyền xem cả việc mình đã làm trên máy đó. Lịch sử vẫn
còn nguyên trong nhật ký kiểm toán và nhật ký chai cho Super Admin. Khi thương hiệu vừa có hóa đơn chiếm dụng trên
máy của nhân viên kho `K`, hàng kho của thương hiệu đó (kể cả phiếu đang xử lý dở) chuyển sang chỉ `K` thấy; nhân
viên khác đang mở phiếu sẽ nhận 403 `FORBIDDEN_SCOPE` ở thao tác kế tiếp.

`user_roles.scope_type = LOCATION | MACHINE` không dùng tới. FR-AUTH-12 viết lại theo mục này.

### 2. Một chốt chặn duy nhất

Thêm `shared/scoping/machine-scope.ts`, cùng tinh thần với `brand-scope.ts` (QT4, ADR-0003):

- `resolveMachineScope(principal)` → `UNRESTRICTED` hoặc `STAFF { userId, roles }`.
- `machineScopedById(scope, machineColumn)`, `machineScopedBySlot(scope, slotColumn)`: điều kiện SQL `EXISTS` trên
  `machines` theo cột người phụ trách đúng vai trò.
- `machineScopedBrand(scope, brandColumn)`: cho hàng trong kho (mục 4).
- `machineScopeCheck(executor, scope, kind, id)` và decorator `@InMachineScope(kind, key, from)` trên route chi tiết
  hay thao tác: `AccessGuard` tra máy của bản ghi rồi ném 403 `FORBIDDEN_SCOPE` (`auth.machineOutOfScope`); bản ghi
  không có thì để handler trả 404 như trước.

Module không tự viết `WHERE operations_staff_id = ...`. Test truy cập chéo kiểm từng endpoint ở bảng mục 3, 4.

### 3. Phần gắn với máy

| Nhóm | Endpoint | Danh sách | Chi tiết và thao tác |
|---|---|---|---|
| Máy, slot | `GET /machines`, `/machines/{id}`, `/slots`, `/status-history`, `/bottle-events`, `PUT /mode`, `GET /slots/{id}`, `PUT /slots/{id}/enabled`, `POST /slots/{id}/bottle-check`, `GET /machine-sales-stops` | lọc | 403 |
| Địa điểm | `GET /locations`, `/locations/{id}` | chỉ địa điểm có máy mình phụ trách | 403 |
| Thiết bị | `/machines/{id}/mqtt-monitor`, `slot-reconciliation`, `sensor-readings`, `device-events`, `config/push`, `door-access`, `test-session*`, `diagnostic-dispense*` | — | 403 |
| Bảo trì | `/maintenance-tickets*` | lọc theo máy của phiếu | 403 |
| Cảnh báo | `/alerts*` | lọc theo máy của cảnh báo; cảnh báo không gắn máy chỉ Super Admin | 403 |
| Đơn, lượt xịt | `GET /orders`, `/orders/manual-review`, `/orders/{id}*`, `/dispense-commands` | lọc theo máy của đơn | 403 |
| Khiếu nại hoàn tiền | `/refund-claims*` | lọc theo máy của đơn, không có đơn thì máy khách khai; không có máy nào thì chỉ Super Admin | 403 |
| Camera | `/footage-requests*`, `/refill-sessions/{id}/evidence*`, `/refund-claims/{id}/evidence*`, `/bottle-events/{id}/evidence*` | lọc | 403 |
| Nạp chai | `/refill-sessions*`, `/refill-worklist`, `DELETE /slots/{id}/bottle`, `POST /slots/{id}/notify-restock` | lọc theo slot | 403 |
| Yêu cầu bổ sung | `/refill-requests*` (phía xử lý) | lọc theo slot của yêu cầu | 403 |
| Trả hàng | `/bottle-returns*` (phía kho) | lọc theo slot của hóa đơn | 403 |
| Báo cáo | `/reports/platform-dashboard`, `orders-timeseries`, `machine-uptime`, `inventory` | chỉ số liệu của máy mình | — |

Thao tác tạo mới nhận `machineId` hoặc `slotId` (tạo phiếu bảo trì, mở phiếu nạp, lượt xịt chẩn đoán…) kiểm phạm vi
trước khi làm, ngoài phạm vi trả 403 `FORBIDDEN_SCOPE`.

### 4. Hàng trong kho

Hàng chưa nằm trong slot không gắn máy. Nhân viên kho `U` thấy hàng của thương hiệu `B` khi `B` có hóa đơn đang
chiếm dụng (`ACTIVE`, `EXPIRING`, `GRACE`, `LIQUIDATED`) trên một slot của máy `U` phụ trách:

| Nhóm | Endpoint |
|---|---|
| Khai báo gửi hàng | `GET /shipment-declarations`, `POST …/receive`, `…/reject`, `…/discrepancy-evidence*` |
| Lô, chai | `GET /inventory-batches`, `GET /bottles`, `GET /bottles/{id}/history`, `POST /bottles/{id}/mark-damaged`, `POST /inventory-adjustments` |
| Chai rỗng | `GET /empty-bottle-issues`, `POST …/packing-photos`, `…/prepare-box-seal`, `…/issue`; `POST /empty-bottle-issues` (phiếu xuất thẳng) chỉ cho thương hiệu trong phạm vi |
| Phiếu chiết cũ | `GET /decant-sessions*` |

Hệ quả cần biết: thương hiệu thuê slot trên hai máy có hai nhân viên kho khác nhau thì cả hai cùng thấy hàng trong
kho của thương hiệu đó. Thương hiệu **chưa có người phụ trách kho đang `ACTIVE`** (chưa có hóa đơn chiếm dụng, mới
đăng ký, hóa đơn còn `DRAFT`, chỉ thuê trên máy có `inventory_staff_id IS NULL`, hoặc người phụ trách đã bị vô hiệu
hóa) thì **mọi Inventory Staff đang `ACTIVE`** đều thấy và xử lý được hàng của họ (không mở cho tài khoản chỉ có
vai trò Operations Staff).

Thông báo việc kho (khai báo gửi hàng mới, yêu cầu và nhận chai rỗng, lô sắp hết hạn) theo cùng luật: gửi nhân viên
kho phụ trách thương hiệu đó; chưa có ai thì gửi mọi Inventory Staff đang `ACTIVE`; vẫn không có ai thì gửi Super
Admin.

*Sửa 21/12/2026:* Lý do mở ngoại lệ cho thương hiệu chưa có người phụ trách kho là vì thương hiệu được xin chai rỗng
và gửi hàng **trước khi** có hóa đơn `ACTIVE` (hóa đơn chỉ kích hoạt khi lắp chai đầu tiên, ADR-0006).

### 5. Máy chưa có người phụ trách

Sửa ADR-0066 mục 2, dòng "Máy chưa có người phụ trách thì việc chưa giao ai và mọi người có quyền đều được báo":

- Việc phát sinh trên máy không có người phụ trách đúng vai trò thì không giao ai, và **chỉ Platform Super Admin**
  được báo và thấy việc đó.
- Super Admin tự nhận được (`POST …/assign` cho chính mình), hoặc đặt người phụ trách để việc tự chuyển
  (ADR-0066 mục 2).
- Nhân viên tự nhận việc chưa giao ai chỉ còn khi việc nằm trên máy trong phạm vi của mình; với quy tắc trên, thực
  tế không còn trường hợp đó, nhưng endpoint giữ nguyên để app nhân viên đã nộp không lỗi.

### 6. Giao diện

- Admin-web không cần màn hình mới: danh sách tự rút gọn theo API. Bộ lọc chọn máy chỉ liệt kê máy trong phạm vi.
- Nhân viên chưa phụ trách máy nào: các trang máy, bảo trì, cảnh báo, kho hiện trạng thái trống kèm câu "Bạn chưa
  được giao máy nào. Liên hệ quản trị viên." thay vì bảng rỗng không lời giải thích.
- Trang chi tiết máy ghi rõ người phụ trách (đã có từ ADR-0066).

## Chưa làm

- Phân quyền theo địa điểm (`scope_type = LOCATION`) của FR-AUTH-12 AC1: không cần khi đã có người phụ trách máy.
- App nhân viên (Flutter, đã nộp) không đổi giao diện; nó nhận danh sách đã lọc và lỗi 403 như web.

## Hệ quả

- Contract: `openapi.yaml` thêm `403 FORBIDDEN_SCOPE` cho các endpoint ở mục 3, 4 còn thiếu; `errors.md` mở rộng mô
  tả `FORBIDDEN_SCOPE` thành "Ngoài phạm vi slot của thương hiệu hoặc ngoài máy nhân sự phụ trách". Không đổi lược đồ.
- FR: viết lại FR-AUTH-12; sửa FR-MCH-22 (ADR-0066), FR-MNT-02, FR-ALR-11 (người được báo khi máy chưa có người
  phụ trách).
- Test tích hợp: fixture `seed-isolation` gán Operations Staff, Inventory Staff mẫu làm người phụ trách máy mẫu;
  thêm test truy cập chéo `test_FR_AUTH_12_*` cho từng nhóm ở mục 3, 4.
- Dữ liệu demo: `scripts/seed.ts` và `scripts/reset-defense.ps1` phải đặt người phụ trách cho M001 (kèm CCCD mẫu),
  nếu không nhân viên đăng nhập sẽ không thấy gì.
- Staging: không cần migrate, nhưng phải đặt người phụ trách cho từng máy trước khi nhân viên dùng.
