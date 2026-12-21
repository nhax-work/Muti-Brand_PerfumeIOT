# FR-MCH — Máy và slot

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A5 · 22 FR; FR-MCH-19 thêm ngày 2026-11-12 theo ADR-0028; FR-MCH-20 thêm ngày 2026-11-17 theo ADR-0032; FR-MCH-21 thêm ngày 2026-12-20 theo ADR-0062; FR-MCH-22, 23 thêm cùng ngày theo ADR-0066  
> Trạng thái AC: **một phần** — FR-MCH-09 (soát lại), FR-MCH-15÷17, và FR-MCH-18 (thêm mới theo ADR-0015) đã hoàn thành; FR-MCH-01÷08, 10÷14 dạng CRUD/phát biểu  
> Phụ trách: TV4 / Tài  
> Mức chi tiết: AC cho FR có điều kiện; CRUD để dạng phát biểu  

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`,
`spec/decisions/0015-dung-ban-an-toan-va-bao-ve-khach-tai-may.md`

---

## FR-MCH-09 — Hiển thị chế độ vận hành máy
* **Statement:** Hệ thống phải hiển thị chế độ hoạt động của máy theo tập: NORMAL, DRAINING, MAINTENANCE trên màn hình quản trị và cập nhật ngay khi thay đổi (ADR-0015).
* **Traces:** BR-004, BR-006 · **Priority:** M
* **API:** `GET /machines`, `GET /machines/{id}`
* **Acceptance criteria:**
  * **AC1:** Given máy `M` đang ở chế độ `operating_mode` thuộc enum (`'NORMAL'`, `'DRAINING'`, `'MAINTENANCE'`),  
    When người dùng xem thông tin máy trên web quản trị,  
    Then hệ thống hiển thị chính xác nhãn chế độ tương ứng kèm số lượng đơn đang phục vụ nốt (nếu đang `DRAINING`).
  * **AC2:** Given máy `M` vừa chuyển từ `DRAINING` sang `MAINTENANCE` do hết đơn dở dang,  
    When truy vấn lại thông tin máy,  
    Then trạng thái phản hồi cập nhật thành `MAINTENANCE` ngay lập tức.
* **Test:** `test_FR_MCH_09_display_operating_mode`

---

## FR-MCH-11 — Bật hoặc tắt toàn bộ máy từ xa
* **Statement:** Hệ thống phải cho phép Operations Staff bật hoặc tắt toàn bộ máy từ xa; tắt máy phải kèm lý do (ADR-0065 mục 1).
* **Traces:** BR-004 · **Priority:** M
* **API:** `PUT /machines/{id}/mode`
* **Acceptance criteria:**
  * **AC1 (Bắt buộc lý do, ADR-0065):** Given Operations Staff đã xác thực lại,  
    When gửi `operatingMode = DISABLED` mà thiếu `reason` hoặc `reason` chỉ có khoảng trắng,  
    Then hệ thống từ chối với HTTP 400 `REASON_REQUIRED` và máy giữ nguyên chế độ.
  * **AC2 (Web):** Given pop-up "Đổi chế độ hoạt động máy",  
    When danh sách máy tải lại trong lúc đang nhập,  
    Then lựa chọn chế độ, ô ép bảo trì và lý do đang nhập được giữ nguyên; chọn lại đúng chế độ đang chạy thì nút xác nhận bị khóa.
* **Test:** `test_FR_MCH_11_disable_requires_reason`

---

## FR-MCH-15 — Tập trạng thái khả dụng của slot
* **Statement:** Hệ thống phải quản lý trạng thái khả dụng của slot theo tập: AVAILABLE, UNAVAILABLE, MAINTENANCE, DISABLED.
* **Traces:** BR-002, BR-005 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given một slot bất kỳ,  
    When hệ thống lưu trạng thái khả dụng,  
    Then giá trị chỉ thuộc enum `slot_status`.
  * **AC2:** Given giá trị nằm ngoài tập quy định,  
    When yêu cầu cập nhật trạng thái slot,  
    Then hệ thống từ chối giá trị đó.
  * **AC3:** Given slot vừa được tạo cùng máy mới,  
    When kiểm tra bản ghi,  
    Then trạng thái mặc định là `DISABLED` — slot chưa dùng được cho tới khi đủ điều kiện ở FR-MCH-16.
* **Test:** `test_FR_MCH_15_slot_status_set`

---

## FR-MCH-16 — Điều kiện chuyển slot sang AVAILABLE
* **Statement:** Hệ thống phải chuyển slot sang AVAILABLE khi đồng thời thỏa: có hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE hoặc LIQUIDATED; đã gán sản phẩm và đặt giá lượt xịt; có chai đang lắp với lượng còn lại đủ cho một lượt xịt; và slot không bị tắt thủ công.
* **Traces:** BR-002, BR-005 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` thỏa **đồng thời cả bốn** điều kiện — hóa đơn ở một trong bốn trạng thái chiếm dụng, `fragrance_product_id` và `price_per_spray` khác NULL, `active_bottle_id` khác NULL với `estimated_remaining_ml >= calibrated_dosage_ml`, và slot không bị tắt thủ công,  
    When hệ thống tính lại trạng thái khả dụng,  
    Then slot `S` chuyển sang `AVAILABLE`.
  * **AC2 (Thiếu hóa đơn):** Given slot `S` không có hóa đơn ở trạng thái chiếm dụng,  
    When tính trạng thái,  
    Then slot **không** chuyển `AVAILABLE` (FR-SLT-10).
  * **AC3 (Thiếu sản phẩm hoặc giá):** Given hóa đơn trên slot `S` có `fragrance_product_id` hoặc `price_per_spray` là NULL (thương hiệu đã thanh toán nhưng chưa cấu hình slot xong — FR-SLT-08, FR-SLT-27),  
    When tính trạng thái,  
    Then slot **không** chuyển `AVAILABLE` (FR-SLT-29).
  * **AC4 (Không đủ cho một lượt xịt):** Given chai đang lắp có `estimated_remaining_ml < calibrated_dosage_ml`,  
    When tính trạng thái,  
    Then slot **không** chuyển `AVAILABLE` (FR-INV-12).
  * **AC5 (Hàng thanh lý vẫn bán được):** Given hóa đơn trên slot `S` ở trạng thái `LIQUIDATED` và ba điều kiện còn lại đều thỏa,  
    When tính trạng thái,  
    Then slot `S` vẫn chuyển `AVAILABLE` — doanh thu từ đó thuộc nền tảng (FR-EXP-17, FR-REV-02).
* **Test:** `test_FR_MCH_16_slot_becomes_available`

---

## FR-MCH-17 — Chuyển slot sang UNAVAILABLE khi mất điều kiện
* **Statement:** Hệ thống phải chuyển slot sang UNAVAILABLE ngay khi bất kỳ điều kiện tại FR-MCH-16 không còn thỏa.
* **Traces:** BR-002, BR-005 · **Priority:** M
* **Acceptance criteria:**
  * **AC1 (Hết hàng):** Given slot `S` đang `AVAILABLE`,  
    When lượt xịt thành công làm `estimated_remaining_ml` tụt xuống dưới `calibrated_dosage_ml`,  
    Then slot chuyển `UNAVAILABLE` ngay trong cùng luồng cập nhật tồn kho (FR-INV-10, FR-INV-12).
  * **AC2 (Hóa đơn kết thúc):** Given slot `S` đang `AVAILABLE`,  
    When hóa đơn chuyển sang `TERMINATED` hoặc `CLOSED`,  
    Then slot chuyển `UNAVAILABLE` (FR-SLT-11).
  * **AC3 (Tháo chai):** Given slot `S` đang `AVAILABLE`,  
    When Inventory Staff tháo chai khỏi slot,  
    Then slot chuyển `UNAVAILABLE` (FR-INV-15).
  * **AC4 (Tắt thủ công):** Given slot `S` đang `AVAILABLE`,  
    When Operations Staff tắt slot từ xa,  
    Then slot chuyển `UNAVAILABLE` (FR-MCH-12).
  * **AC5 (Không nhận đơn mới):** Given slot `S` vừa chuyển `UNAVAILABLE`,  
    When kiosk yêu cầu tạo đơn trên slot `S`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_UNAVAILABLE` (FR-ORD-04).
* **Test:** `test_FR_MCH_17_slot_becomes_unavailable`

---

## FR-MCH-18 — Tự chuyển slot sang MAINTENANCE khi lỗi xịt liên tiếp
* **Statement:** Hệ thống phải tự chuyển slot sang MAINTENANCE khi `CONSECUTIVE_FAIL_ALERT` lệnh xịt khách hàng liên tiếp trên slot kết thúc bằng FAILED, UNKNOWN hoặc REJECTED với mã khác `PRESS_TIMEOUT` và `CMD_DUPLICATE`; slot chỉ bán lại khi Operations Staff bật lại (FR-MCH-12) (ADR-0015).
* **Traces:** BR-002, BR-006 · **Priority:** M · ADR-0015 mục 4
* **Acceptance criteria:**
  * **AC1 (Tự khóa sang MAINTENANCE):** Given slot `S` trên máy `M` gặp `CONSECUTIVE_FAIL_ALERT = 3` lượt xịt khách hàng liên tiếp thất bại (`FAILED`, `UNKNOWN` timeout, hoặc thiết bị từ chối với mã khác `PRESS_TIMEOUT` và `CMD_DUPLICATE`),  
    When lượt thất bại thứ 3 được ghi nhận,  
    Then hệ thống tự động cập nhật trạng thái slot `S` sang `MAINTENANCE`, đồng thời sinh cảnh báo `CONSECUTIVE_FAIL_ALERT` (FR-ALR-04) và ghi AuditLog.
  * **AC2 (Loại trừ PRESS_TIMEOUT và CMD_DUPLICATE):** Given lượt xịt thất bại do khách không bấm nút (`PRESS_TIMEOUT`) hoặc bản sao lệnh (`CMD_DUPLICATE`),  
    When ghi nhận kết quả,  
    Then bộ đếm lỗi liên tiếp của slot không bị tăng và không kích hoạt tự động khóa bảo trì.
  * **AC3 (Chỉ mở lại bằng thao tác thủ công):** Given slot đang ở trạng thái `MAINTENANCE` do lỗi liên tiếp,  
    When máy vẫn hoạt động,  
    Then slot tuyệt đối không tự động mở lại bán hàng cho đến khi Operations Staff kiểm tra, khắc phục và chủ động bật lại thủ công qua API bật slot (FR-MCH-12).
* **Test:** `test_FR_MCH_18_auto_slot_maintenance_on_consecutive_fails`

## FR-MCH-19 — Báo máy đang dừng bán

**Tuyên bố:** Hệ thống phải cho người dùng web quản trị biết máy nào đang không nhận đơn mới và vì sao, theo đúng luật kiosk áp khi tạo đơn (ADR-0028).

**Dấu vết:** BR-006, BR-012 · **Ưu tiên:** M · ADR-0028 · **API:** `GET /machine-sales-stops`

**Tiêu chí xét tuyển**

- AC1 (Cùng luật với kiosk): Cho máy mà kiosk đang từ chối tạo đơn (mất kết nối, chế độ khác `NORMAL`, hoặc có phiếu nạp mở), Khi xem danh sách máy dừng bán, Thì máy có mặt kèm lý do; máy đang nhận đơn thì không có mặt.
- AC2 (Thứ tự lý do): Cho máy vừa mất kết nối vừa ở chế độ khác `NORMAL` vừa có phiếu nạp mở, Khi xem danh sách, Thì lý do là `OFFLINE`; không mất kết nối thì là chế độ; chỉ có phiếu nạp mở thì là `REFILL_SESSION`.
- AC3 (Phạm vi thương hiệu): Cho Brand Admin, Khi xem danh sách, Thì chỉ có máy mà thương hiệu đang khai thác slot, và không kèm thông tin phiếu nạp (người mở, slot); tài khoản nền tảng thấy mọi máy kèm phiếu nạp đang mở.

**Kiểm tra:** `test_FR_MCH_19_*` (`tests/integration/test_adr_0028_sales_stop_cancel_bell.test.ts`)

---

## FR-MCH-20 — Nhãn camera an ninh của máy

**Tuyên bố:** Hệ thống phải cho Platform Super Admin ghi nhãn camera an ninh gắn với mỗi máy (ADR-0032).

**Dấu vết:** BR-004 · **Ưu tiên:** S · ADR-0032 · **API:** `PUT /machines/{id}/camera-label`

**Tiêu chí xét tuyển**

- AC1: Cho Super Admin, Khi ghi nhãn, Thì máy trả `cameraLabel` đã cắt khoảng trắng; chuỗi rỗng hoặc null là xóa nhãn; mỗi lần đổi ghi AuditLog.
- AC2: Cho tài khoản không có `machine.manage`, Khi ghi nhãn, Thì 403.
- AC3: Khung giờ đề xuất của phiếu khiếu nại và phiếu nạp trên máy hiện nhãn camera này.

**Kiểm tra:** `test_FR_MCH_20_*` (`tests/integration/test_evd_camera_evidence.test.ts`)

---

## FR-MCH-21 — Khóa slot khi bình bị rút

**Tuyên bố:** Hệ thống phải dừng bán riêng slot đang có chai khi thiết bị báo bình bị rút mà slot không có phiếu nạp đang mở, và chỉ mở bán lại khi đóng phiếu nạp của slot hoặc khi Platform Super Admin/Operations Staff nhập lại đúng mã tem của chai đang lắp lúc thiết bị không báo slot trống (ADR-0062 mục 1).

**Dấu vết:** BR-005, BR-010 · **Ưu tiên:** M · ADR-0062 · **API:** `POST /slots/{id}/bottle-check`; khóa hiện ở `MachineSlot.bottleCheckRequiredAt` và `SlotReconciliation.bottleCheckRequiredAt`

**Tiêu chí xét tuyển**

- AC1 (Khóa): Cho slot có chai đang lắp, chưa khóa, không có `RefillSession` `STARTED`, Khi telemetry báo `bottle_presence.state = ABSENT` cho slot đó, Thì `machine_slots.bottle_check_required_at` nhận lúc máy chủ nhận bản tin và ghi AuditLog `mch.slot.bottle_check_required`. Slot khác của máy không bị ảnh hưởng.
- AC2 (Không khóa): Cho máy báo `PRESENT` hoặc `UNKNOWN` (kể cả không kèm công tắc), hoặc slot không có chai, hoặc slot có phiếu nạp đang mở, Thì không khóa. `UNKNOWN` cũng không gỡ khóa: máy chưa đấu công tắc chạy như trước ADR-0062.
- AC3 (Dừng bán): Cho slot đang khóa, Khi kiosk lấy danh mục, Thì slot hiện không khả dụng; Khi tạo đơn, Thì 409 `SLOT_UNAVAILABLE`; cấu hình gửi thiết bị đặt slot `enabled = false`.
- AC4 (Đơn đã trả tiền): Cho đơn `PAID` chưa có lệnh xịt trên slot vừa bị khóa, Khi tới lượt ghi lệnh, Thì đơn chuyển `FAILED` với `SLOT_UNAVAILABLE`, `needs_manual_review = true`, không tạo lệnh.
- AC5 (Mở bằng mã tem): Cho người có `machine.operate` (Platform Super Admin, Operations Staff), Khi nhập mã tem của chai đang lắp lúc công tắc không báo `ABSENT` (theo cùng quy tắc tươi của FR-IOT-16) kèm ảnh tem bắt buộc (FR-MCH-23 AC4, ADR-0066 mục 4), Thì khóa được gỡ và ghi AuditLog `mch.slot.bottle_check_confirmed`. Thiếu ảnh trả 400 `VALIDATION_ERROR`. Công tắc báo `ABSENT` trả 409 `BOTTLE_NOT_DETECTED`; mã tem sai trả 409 `SEAL_CODE_INVALID`; slot không có chai trả 409 `SLOT_UNAVAILABLE`; slot không khóa thì trả nguyên slot. Brand Admin nhận 403.
- AC6 (Mở bằng phiếu nạp): Đóng phiếu nạp của slot (FR-INV-43) gỡ khóa trong cùng transaction.

**Kiểm tra:** `test_FR_MCH_21_*` (`tests/integration/test_adr0062_bottle_removal.test.ts`, `tests/unit/ord.test.ts`, `tests/unit/bottle-presence.test.ts`)

---

## FR-MCH-22 — Người phụ trách máy và tự phân công việc

**Tuyên bố:** Hệ thống phải cho Platform Super Admin đặt cho mỗi máy một Operations Staff và một Inventory Staff phụ trách đã có CCCD, tự giao việc phát sinh trên máy cho người phụ trách đúng vai trò, và chỉ cho nhân sự tự nhận việc chưa có người (ADR-0066 mục 1, 2).

**Dấu vết:** BR-004, BR-006, BR-008 · **Ưu tiên:** M · ADR-0066 · **API:** `PUT /machines/{id}/staff`; `Machine.operationsStaffId`, `inventoryStaffId`, `operationsStaffName`, `inventoryStaffName`; `POST /maintenance-tickets/{id}/assign`, `/alerts/{id}/assign`, `/refund-claims/{id}/assign` (tự nhận)

**Tiêu chí xét tuyển**

- AC1 (Đặt người): Cho Platform Super Admin, Khi đặt người vận hành là Operations Staff đang hoạt động và người kho là Inventory Staff đang hoạt động, cả hai đã có CCCD (FR-USR-08), Thì máy lưu hai người và ghi AuditLog `mch.machine.staff_updated`. Sai vai trò trả 400 `VALIDATION_ERROR`; chưa có CCCD trả 409 `IDENTITY_DOCUMENT_REQUIRED`; người khác Super Admin nhận 403. `null` là bỏ trống.
- AC2 (Tự giao): Cho máy có người phụ trách, Khi phát sinh phiếu bảo trì (mọi nguồn), cảnh báo, phiếu khiếu nại hoàn tiền hoặc yêu cầu trích camera trên máy, Thì việc giao ngay cho người vận hành; riêng cảnh báo `LOW_STOCK`, `SLOT_EMPTY` giao cho người kho. Người được giao nhận thông báo. Máy chưa có người phụ trách thì việc chưa giao ai và chỉ Platform Super Admin được báo (ADR-0068 mục 5).
- AC3 (Đổi người): Cho việc chưa xong của máy (phiếu `OPEN`, `ASSIGNED`, `REOPENED`, `WAITING_PART`; cảnh báo `OPEN`, `ACKNOWLEDGED`; khiếu nại `OPEN`; yêu cầu trích hình `OPEN`), Khi đổi người phụ trách, Thì việc chuyển sang người mới trong cùng transaction; phiếu đang làm (`IN_PROGRESS`, `POST_TEST`) giữ người đang làm. Mỗi phiếu chuyển có dòng nhật ký phiếu.
- AC4 (Chỉ tự nhận): Khi gọi endpoint phân công với người khác chính mình, Thì 403 `FORBIDDEN_SCOPE`; tự nhận việc đã có người khác trả 409 `ALREADY_ASSIGNED`; tự nhận việc chưa có người thì được.
- AC5 (Giới hạn theo máy, ADR-0068): Operations Staff, Inventory Staff chỉ xem và thao tác trên máy mình phụ trách; máy khác trả 403 `FORBIDDEN_SCOPE` (FR-AUTH-12). Platform Super Admin không bị giới hạn.

**Kiểm tra:** `test_FR_MCH_22_*` (`tests/integration/test_adr0066_traceability.test.ts`, `apps/admin-web/src/routes/machines/MachineStaffCard.test.tsx`, `apps/admin-web/src/shared/lookups.test.tsx`)

---

## FR-MCH-23 — Nhật ký chai của slot

**Tuyên bố:** Hệ thống phải ghi lại, chỉ thêm không sửa, mỗi lần chai bị rút, cắm lại, mở khóa bằng mã tem hoặc lắp qua phiếu nạp ở một slot, kèm người chịu trách nhiệm, phiếu liên quan, ảnh tem và yêu cầu trích camera, và cho Brand Admin xem nhật ký của slot mình thuê (ADR-0066 mục 3 ÷ 6).

**Dấu vết:** BR-005, BR-008, BR-012 · **Ưu tiên:** M · ADR-0066 · **API:** `GET /machines/{id}/bottle-events`, `GET /slot-rentals/{id}/bottle-events`, `GET /bottle-event-photos/{id}`, `GET /bottle-events/{id}/evidence-window`, `GET|POST /bottle-events/{id}/evidence`

**Tiêu chí xét tuyển**

- AC1 (Ghi khi đổi trạng thái): Cho công tắc bình của slot, Khi trạng thái chắc chắn đổi từ `PRESENT` sang `ABSENT` hoặc ngược lại, Thì ghi `REMOVED` hoặc `REINSERTED`; báo lặp cùng trạng thái, `UNKNOWN` và bản tin `PRESENT` đầu tiên không ghi. Đóng phiếu nạp ghi `REFILL_CLOSED`.
- AC2 (Người chịu trách nhiệm): Có phiếu nạp `STARTED` của slot thì là người nạp; không có thì phiếu bảo trì `IN_PROGRESS` của máy thì là người xử lý; không có cả hai thì `UNATTRIBUTED`. Dòng ghi kèm chai, hóa đơn giữ slot, thương hiệu và hai người phụ trách máy lúc đó.
- AC3 (Chỉ thêm): Trigger CSDL chặn sửa và xóa `slot_bottle_events`.
- AC4 (Mở khóa có bằng chứng): Mở khóa bằng mã tem (FR-MCH-21 AC5) bắt buộc ảnh tem, ghi `UNLOCKED` với người mở, ảnh, ghi chú và cờ `selfConfirmed` khi người mở cũng là người chịu trách nhiệm lần rút hoặc cắm lại gần nhất. Cờ không chặn; AuditLog của lần mở tự xác nhận có mức `WARNING`.
- AC5 (Camera tự động): Rút bình `UNATTRIBUTED` và mở khóa `selfConfirmed` tự tạo yêu cầu trích camera, giao người vận hành phụ trách máy trừ khi chính người đó chịu trách nhiệm sự kiện.
- AC6 (Thương hiệu biết): Brand Admin của hóa đơn nhận thông báo `SLOT_BOTTLE_UNLOCKED` mỗi lần mở khóa và `SLOT_BOTTLE_REMOVED` khi bình bị rút lúc máy đang sửa (ngoài sửa thì cảnh báo FR-ALR-19 đã báo). Brand Admin xem nhật ký qua hóa đơn của mình; hóa đơn của thương hiệu khác trả 403 hoặc 404; nhật ký toàn máy chỉ cho nhân sự nền tảng.
- AC7 (Ảnh tem): Ảnh mở qua đường dẫn ký hết hạn sau `CAMERA_EVIDENCE_URL_TTL_SEC`; chữ ký sai không mở được.

**Kiểm tra:** `test_FR_MCH_23_*` (`tests/integration/test_adr0066_traceability.test.ts`, `apps/admin-web/src/shared/bottle-events/BottleEventsCard.test.tsx`)
