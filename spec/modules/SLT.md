# FR-SLT — Hóa đơn thuê slot

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A6 · 56 mục = 49 FR hiệu lực + 7 FR bãi bỏ (mức X)  
> Trạng thái AC: **hoàn thành** (bổ sung FR-SLT-48 ÷ 56 theo ADR-0013, ADR-0014; FR-SLT-63 thêm ngày 2026-12-19 theo ADR-0062)  
> Phụ trách: TV3 / Tài  
> Cập nhật: 2026-12-19

"Hóa đơn thuê slot" là thuật ngữ tiếng Việt của thực thể `SlotRental`; định danh kỹ thuật không đổi.
"Phiên thanh toán" (`RentalCheckout`, ADR-0008) gom các hóa đơn tạo trong cùng một lần chọn để trả
tiền một lần; mỗi slot vẫn là một hóa đơn với số hóa đơn và vòng đời riêng.

Luồng của Brand Admin: đăng nhập → xem slot trống (FR-SLT-19) → chọn một hoặc nhiều slot và chọn dịch
vụ cho từng slot (FR-SLT-34, 35) → thanh toán một lần cho cả phiên (FR-SLT-37, 38) → nhận một hóa đơn
cho mỗi slot (FR-SLT-40) → cấu hình từng slot (FR-SLT-08, 27). Thời hạn mỗi hóa đơn bắt đầu khi
Inventory Staff lắp chai đầu tiên vào slot đó (FR-SLT-24).

Đọc kèm: `spec/glossary.md` (state machine SlotRental), `spec/errors.md`, `spec/constraints.md`,
`spec/decisions/0006-mua-goi-thue-slot-tu-phuc-vu-va-hoa-don.md`

---

## FR-SLT-01 — ~~Tạo hợp đồng thuê slot~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải cho phép Platform Super Admin tạo hợp đồng thuê slot gồm slot, thương hiệu, ngày bắt đầu, ngày kết thúc, phí cố định theo kỳ và tỷ lệ ăn chia doanh thu.~~
* **Traces:** BR-009, BR-011 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** hóa đơn chỉ sinh ra khi Brand Admin mua gói (FR-SLT-35); không còn đường Platform Super Admin tạo tay. Ràng buộc tham số tiền chuyển sang FR-SLT-30 ÷ 33 và FR-SLT-36.

---

## FR-SLT-02 — Một hóa đơn hiệu lực trên mỗi slot
* **Statement:** Hệ thống phải bảo đảm mỗi slot chỉ có tối đa một hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE hoặc LIQUIDATED tại một thời điểm.
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` đã có một hóa đơn ở trạng thái `ACTIVE`,  
    When tạo hóa đơn mới trên slot `S`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_OCCUPIED`.
  * **AC2:** Given slot `S` có hóa đơn ở trạng thái `LIQUIDATED` (đang bán hàng tồn thanh lý),  
    When tạo hóa đơn mới trên slot `S`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_OCCUPIED`.
  * **AC3:** Given slot `S` có hóa đơn cũ đã chuyển sang `CLOSED` hoặc `TERMINATED`,  
    When tạo hóa đơn mới trên slot `S`,  
    Then hệ thống chấp nhận tạo hóa đơn.
  * **AC4 (Đồng thời - Concurrency):** Given hai yêu cầu tạo hóa đơn trên cùng slot `S` đến đồng thời,  
    Then đúng một yêu cầu thành công, yêu cầu còn lại bị chặn và nhận mã lỗi HTTP 409 `SLOT_OCCUPIED`.
* **Ràng buộc CSDL bắt buộc:**
  ```sql
  CREATE UNIQUE INDEX uq_slot_active_rental
    ON slot_rentals (slot_id)
    WHERE status IN ('ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED');
  ```
  AC4 phải được bảo đảm bằng index này, **không** bằng kiểm tra ở tầng ứng dụng.
* **Test:** `test_FR_SLT_02_reject_occupied_slot`

---

## FR-SLT-03 — Thuê đồng thời nhiều slot trên cùng một máy
* **Statement:** Hệ thống phải cho phép một thương hiệu thuê đồng thời nhiều slot trên cùng một máy.
* **Traces:** BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` đang có hóa đơn ACTIVE trên slot 1 của máy `M`, slot 2 của máy `M` đang trống,  
    When tạo hóa đơn mới cho thương hiệu `B` trên slot 2,  
    Then hệ thống tạo hóa đơn thành công và cả hai slot đều thuộc quyền khai thác của thương hiệu `B`.
  * **AC2:** Given máy `M` có `N` slot trống,  
    When tạo `N` hóa đơn cho cùng thương hiệu `B` trên `N` slot này,  
    Then hệ thống chấp nhận toàn bộ `N` hóa đơn độc lập nhau.
* **Test:** `test_FR_SLT_03_brand_multiple_slots_same_machine`

---

## FR-SLT-04 — Độc lập cấu hình giữa các slot của cùng thương hiệu
* **Statement:** Hệ thống phải cho phép mỗi slot của cùng một thương hiệu trên cùng một máy có sản phẩm, giá và kỳ hạn riêng biệt.
* **Traces:** BR-009, BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` thuê slot 1 và slot 2 trên cùng máy `M`,  
    When cấu hình slot 1 với sản phẩm `P1`, giá 20,000 VND, kỳ hạn Q1; và slot 2 với sản phẩm `P2`, giá 35,000 VND, kỳ hạn Q2,  
    Then hệ thống lưu trữ và áp dụng độc lập các cấu hình mà không làm ghi đè lẫn nhau.
  * **AC2:** Given slot 1 hết hạn trước slot 2 và chuyển sang trạng thái `EXPIRING` hoặc `GRACE`,  
    When kiểm tra slot 2,  
    Then slot 2 vẫn duy trì trạng thái `ACTIVE` bình thường, giá và cấu hình không bị thay đổi.
* **Test:** `test_FR_SLT_04_independent_slot_configurations`

---

## FR-SLT-05 — Chống chồng lấn kỳ hạn trên cùng slot
* **Statement:** Hệ thống phải từ chối tạo hóa đơn có kỳ hạn chồng lấn với hóa đơn đang tồn tại trên cùng slot.
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` đã có hóa đơn ACTIVE với kỳ hạn `01/01 - 31/03`,  
    When tạo hóa đơn mới trên `S` với kỳ hạn `01/02 - 30/04`,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_OVERLAP`.
  * **AC2:** Given slot `S` có hóa đơn ACTIVE `01/01 - 31/03`,  
    When tạo hóa đơn mới trên `S` bắt đầu từ `01/04`,  
    Then hệ thống chấp nhận.
  * **AC3 (Ca biên - Trùng mốc biên):** Given slot `S` có hóa đơn ACTIVE `01/01 - 31/03`,  
    When tạo hóa đơn mới trên `S` bắt đầu đúng ngày `31/03`,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_OVERLAP` (khoảng đóng hai đầu `[start, end]`).
  * **AC4:** Given slot `S` có hóa đơn cũ bị `TERMINATED` hiệu lực đến `15/02`,  
    When tạo hóa đơn mới trên `S` từ `16/02`,  
    Then hệ thống chấp nhận.
* **Test:** `test_FR_SLT_05_reject_overlapping_rental`

---

## FR-SLT-06 — Quản lý vòng đời trạng thái hóa đơn
* **Statement:** Hệ thống phải quản lý trạng thái hóa đơn theo tập: DRAFT, ACTIVE, EXPIRING, GRACE, RENEWED, LIQUIDATED, CLOSED, TERMINATED, CANCELLED.
* **Traces:** BR-009, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn đang ở trạng thái hợp lệ,  
    When thực hiện chuyển đổi trạng thái tuân thủ đúng sơ đồ State Machine (`DRAFT -> ACTIVE -> EXPIRING -> GRACE -> RENEWED/LIQUIDATED -> CLOSED`, `EXPIRING -> RENEWED`, `ACTIVE -> TERMINATED`, hoặc `DRAFT -> CANCELLED`),  
    Then hệ thống cập nhật trạng thái mới và ghi vết AuditLog.
  * **AC2 (Chuyển đổi sai quy tắc):** Given hóa đơn đang ở trạng thái `CLOSED`, `TERMINATED` hoặc `CANCELLED`,  
    When có yêu cầu chuyển sang `ACTIVE` hoặc `GRACE`,  
    Then hệ thống từ chối với HTTP 400.
  * **AC3:** Given hóa đơn đang ở `LIQUIDATED`,  
    When có yêu cầu chuyển sang `RENEWED`,  
    Then hệ thống từ chối với HTTP 400 (hàng thanh lý không thể phục hồi gia hạn).
  * **AC4 (Đã thanh toán thì không hủy):** Given hóa đơn `DRAFT` đã thanh toán (`paid_at` khác NULL),  
    When có yêu cầu chuyển sang `CANCELLED`,  
    Then hệ thống từ chối với HTTP 400.
* **Test:** `test_FR_SLT_06_contract_lifecycle_transitions`

---

## FR-SLT-07 — Ràng buộc sản phẩm thuộc thương hiệu thuê slot
* **Statement:** Hệ thống phải chỉ cho phép gán vào slot sản phẩm thuộc thương hiệu đang có hóa đơn thuê slot đó.
* **Traces:** BR-003, BR-012 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` có hóa đơn ACTIVE của thương hiệu `B`, sản phẩm `P` thuộc danh mục của thương hiệu `B`,  
    When cấu hình gán sản phẩm `P` cho slot `S`,  
    Then hệ thống lưu thành công.
  * **AC2:** Given slot `S` có hóa đơn ACTIVE của thương hiệu `B`, sản phẩm `P` thuộc sở hữu thương hiệu `C` (`C != B`),  
    When cố gắng gán sản phẩm `P` cho slot `S`,  
    Then hệ thống từ chối với HTTP 403 `PRODUCT_NOT_OWNED`.
  * **AC3:** Given slot `S` hiện không có hóa đơn thuê hiệu lực nào,  
    When cố gắng gán bất kỳ sản phẩm nào cho slot `S`,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`.
* **Test:** `test_FR_SLT_07_slot_product_ownership_validation`

---

## FR-SLT-08 — Thương hiệu tự do đặt giá mỗi lượt xịt, theo sản phẩm
* **Statement:** Hệ thống phải cho phép Brand Admin tự do đặt giá mỗi lượt xịt cho từng sản phẩm của thương hiệu mình, không bị giới hạn bởi giá sàn hay giá trần; mọi slot bán sản phẩm đó áp dụng cùng một giá (ADR-0023).
* **Traces:** BR-009, BR-011 · **Priority:** M
* **API:** `POST /products`, `PATCH /products/{id}` (`defaultPrice`), `PUT /slot-rentals/{id}/product`
* **Acceptance criteria:**
  * **AC1:** Given Brand Admin của thương hiệu `B` tạo hoặc sửa sản phẩm `P` với giá bất kỳ lớn hơn 0 (ví dụ: 1,000 VND hoặc 500,000 VND),  
    When lưu,  
    Then hệ thống chấp nhận giá và ghi AuditLog.
  * **AC2 (Gán sản phẩm lấy giá):** Given hóa đơn `H` của `B` đã thanh toán và sản phẩm `P` có giá `G`,  
    When Brand Admin gán `P` vào `H`,  
    Then `H.price_per_spray = G`.
  * **AC3 (Đổi giá áp cho mọi slot):** Given `P` đang được bán ở các hóa đơn `H1`, `H2` (`DRAFT` đã thanh toán, `ACTIVE`, `EXPIRING` hoặc `GRACE`),  
    When Brand Admin đổi giá `P` thành `G2`,  
    Then trong cùng giao dịch `H1.price_per_spray = H2.price_per_spray = G2`; hóa đơn `LIQUIDATED` không đổi.
  * **AC4 (Ca biên - Giá không hợp lệ):** Given Brand Admin đặt giá sản phẩm `<= 0`,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 400.
  * **AC5 (Không đặt giá riêng cho slot):** Given hóa đơn `H` của `B` không ở `LIQUIDATED`,  
    When gọi `PUT /slot-rentals/{id}/price`,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR` và giá của `H` không đổi.
* **Test:** `test_FR_SLT_08_brand_cannot_set_slot_price_price_follows_product`, `test_FR_SLT_27_assign_product_to_slot`

---

## FR-SLT-09 — Áp dụng giá mới bất biến với đơn hàng đang chờ
* **Statement:** Hệ thống phải áp dụng giá mới cho các đơn hàng tạo sau thời điểm thay đổi, không ảnh hưởng đơn hàng đang chờ thanh toán.
* **Traces:** BR-002, BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` có giá cũ `P_old`, đơn hàng `O1` được tạo tại thời điểm `t1` với giá `P_old` đang ở trạng thái `PENDING_PAYMENT`,  
    When giá của slot `S` được cập nhật thành `P_new` tại thời điểm `t2` (`t2 > t1`),  
    Then đơn hàng `O1` vẫn giữ nguyên giá `P_old`, cổng thanh toán vẫn thu đúng `P_old`.
  * **AC2:** Given giá slot `S` đã đổi thành `P_new` tại `t2`,  
    When khách hàng tạo đơn hàng mới `O2` tại `t3` (`t3 > t2`),  
    Then đơn hàng `O2` được tính giá `P_new`.
* **Test:** `test_FR_SLT_09_price_change_does_not_affect_pending_orders`

---

## FR-SLT-10 — Từ chối tạo đơn khi slot không có hóa đơn hợp lệ
* **Statement:** Hệ thống phải từ chối tạo đơn hàng mới trên slot không có hóa đơn ở trạng thái ACTIVE, EXPIRING, GRACE hoặc LIQUIDATED.
* **Traces:** BR-002, BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` có hóa đơn ở một trong các trạng thái `ACTIVE`, `EXPIRING`, `GRACE`, hoặc `LIQUIDATED` (máy ONLINE, slot AVAILABLE),  
    When khách hàng gửi yêu cầu tạo đơn trên slot `S`,  
    Then hệ thống cho phép tạo đơn thành công.
  * **AC2:** Given slot `S` có hóa đơn ở trạng thái `DRAFT`, `RENEWED`, `CLOSED`, `TERMINATED` hoặc không có hóa đơn nào,  
    When khách hàng gửi yêu cầu tạo đơn trên slot `S`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_UNAVAILABLE`.
* **Test:** `test_FR_SLT_10_reject_order_on_inactive_rental_slot`

---

## FR-SLT-11 — Chuyển trạng thái slot khi hóa đơn kết thúc
* **Statement:** Hệ thống phải chuyển slot sang trạng thái UNAVAILABLE khi hóa đơn chuyển sang TERMINATED hoặc CLOSED.
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` đang ở trạng thái `AVAILABLE` với hóa đơn `H`,  
    When hóa đơn `H` chuyển sang `TERMINATED`,  
    Then slot `S` tự động chuyển sang trạng thái `UNAVAILABLE` và từ chối mọi yêu cầu tạo đơn mới.
  * **AC2:** Given slot `S` đang bán hàng thanh lý với hóa đơn `H` ở trạng thái `LIQUIDATED`,  
    When hóa đơn `H` chuyển sang `CLOSED`,  
    Then slot `S` tự động chuyển sang `UNAVAILABLE`.
  * **AC3:** Given slot `S` đã chuyển sang `UNAVAILABLE`,  
    When Kiosk hiển thị giao diện,  
    Then slot `S` không hiển thị là khả dụng để khách lựa chọn.
* **Test:** `test_FR_SLT_11_slot_unavailable_on_contract_end`

---

## FR-SLT-12 — Thương hiệu tự gia hạn bằng mua gói mới
* **Statement:** Hệ thống phải cho phép Brand Admin gia hạn bằng cách mua gói thuê mới cho chính slot mình đang thuê khi hóa đơn hiện tại ở EXPIRING hoặc GRACE, tạo hóa đơn gia hạn liên kết với hóa đơn cũ.
* **Traces:** BR-009, BR-011 · **Priority:** M
* **API:** `POST /slot-rentals/{id}/renew`
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H1` của thương hiệu `B` trên slot `S` đang `EXPIRING` với `ends_at = E`,  
    When Brand Admin của `B` chọn gói thuê `P` và gói bảo quản `G` để gia hạn,  
    Then hệ thống tạo một phiên thanh toán gồm đúng một hóa đơn `H2` ở `DRAFT` với `previous_rental_id = H1.id`, kỳ hạn tạm `[E, E + P.duration_months)`, tổng tiền theo FR-SLT-36; thanh toán như FR-SLT-37 (ADR-0008); `H1` giữ nguyên trạng thái.
  * **AC2 (Nối tiếp khi hết hạn):** Given `H2` đã thanh toán và `H1` vẫn `EXPIRING`,  
    When tới mốc `E`,  
    Then trong **cùng một transaction** `H1` → `RENEWED` và `H2` → `ACTIVE` với `starts_at = E` — slot bán liên tục, không có khoảnh khắc nào không có hóa đơn hiệu lực. `H2` không chờ lắp chai vì chai đã nằm sẵn trong slot.
  * **AC3 (Gia hạn trong ân hạn):** Given `H1` đang `GRACE`,  
    When thanh toán của `H2` được xác nhận lúc `t`,  
    Then trong cùng transaction `H1` → `RENEWED`, `H2` → `ACTIVE` với `starts_at = t`, `ends_at = t + P.duration_months`, và phí ân hạn của `H1` dừng tại `t` (FR-EXP-13).
  * **AC4 (Chưa tới lúc gia hạn):** Given `H1` đang `ACTIVE` (chưa `EXPIRING`), hoặc đã `LIQUIDATED`, `CLOSED`, `TERMINATED`,  
    When Brand Admin gia hạn,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`.
  * **AC5 (Cô lập dữ liệu):** Given `H1` thuộc thương hiệu khác,  
    When Brand Admin gia hạn,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
  * **AC6 (Không thanh toán):** Given phiên của `H2` hết giờ giữ chỗ và `H2` chuyển `CANCELLED` (FR-SLT-39),  
    When kiểm tra `H1`,  
    Then `H1` tiếp tục vòng đời bình thường (`EXPIRING` → `GRACE` → `LIQUIDATED`), và Brand Admin gia hạn lại được.
* **Test:** `test_FR_SLT_12_brand_renews_by_buying_package`

---

## FR-SLT-13 — Chấm dứt hóa đơn trước hạn kèm lý do bắt buộc
* **Statement:** Hệ thống phải cho phép Platform Super Admin chấm dứt hóa đơn trước hạn kèm lý do bắt buộc, không tự động hoàn tiền.
* **Traces:** BR-009 · **Priority:** S
* **Acceptance criteria:**
  * **AC1:** Given người dùng là Platform Super Admin, hóa đơn `H` đang `ACTIVE`,  
    When gửi yêu cầu chấm dứt hóa đơn kèm chuỗi lý do hợp lệ (non-empty string),  
    Then hóa đơn `H` chuyển sang `TERMINATED`, ghi nhận `terminated_at`, `termination_reason`, đưa slot về `UNAVAILABLE`, và ghi AuditLog.
  * **AC2 (Ca biên - Thiếu lý do):** Given yêu cầu chấm dứt không có lý do hoặc lý do chỉ chứa khoảng trắng,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 400.
  * **AC3:** Given người dùng là Brand Admin hoặc vai trò khác,  
    When gửi yêu cầu chấm dứt hóa đơn,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
  * **AC4 (Không hoàn tiền tự động):** Given `H` đã thanh toán tổng tiền `T`,  
    When `H` chuyển `TERMINATED`,  
    Then hệ thống không tạo khoản hoàn tiền nào; hoàn hay không là quyết định ngoài hệ thống.
* **Test:** `test_FR_SLT_13_terminate_contract_early`

---

## FR-SLT-14 — Đóng hóa đơn thanh lý để giải phóng slot
* **Statement:** Hệ thống phải cho phép Platform Super Admin đóng hóa đơn ở trạng thái LIQUIDATED sau khi hàng thanh lý đã bán hết hoặc được tháo khỏi slot, để giải phóng slot cho hóa đơn mới.
* **Traces:** BR-009, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` trên slot `S` đang ở trạng thái `LIQUIDATED`, chai nước hoa trong slot đã `EMPTY` hoặc đã được Inventory Staff tháo về kho (`IN_STOCK`),  
    When Platform Super Admin thực hiện đóng hóa đơn,  
    Then hóa đơn `H` chuyển sang `CLOSED`, giải phóng slot `S`.
  * **AC2 (Ca biên - Còn tồn chưa tháo):** Given hóa đơn `H` đang `LIQUIDATED` nhưng chai nước hoa trong slot vẫn còn dung lượng và chưa tháo khỏi slot,  
    When yêu cầu đóng hóa đơn mà không có cờ xác nhận tháo chai,  
    Then hệ thống từ chối với HTTP 409.
  * **AC3:** Given hóa đơn `H` đã chuyển `CLOSED`,  
    When tạo hóa đơn mới trên slot `S`,  
    Then hệ thống chấp nhận (không còn bị chặn bởi ràng buộc `SLOT_OCCUPIED`).
* **Test:** `test_FR_SLT_14_close_liquidated_rental`

---

## FR-SLT-15 — Lưu lịch sử toàn bộ hóa đơn trên mỗi slot
* **Statement:** Hệ thống phải lưu lịch sử toàn bộ hóa đơn đã từng tồn tại trên mỗi slot.
* **Traces:** BR-008, BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` đã trải qua nhiều hóa đơn (`H1` CLOSED, `H2` TERMINATED, `H3` ACTIVE),  
    When Platform Super Admin truy vấn lịch sử slot `S`,  
    Then hệ thống trả về đầy đủ danh sách các hóa đơn theo thứ tự thời gian kèm thông tin thương hiệu, kỳ hạn và trạng thái.
  * **AC2 (Cô lập dữ liệu BR-012):** Given Brand Admin của thương hiệu `B` truy vấn lịch sử hóa đơn của slot `S`, slot `S` trước đây từng do thương hiệu `C` thuê,  
    When xem danh sách lịch sử,  
    Then hệ thống chỉ trả về các hóa đơn thuộc thương hiệu `B`, tuyệt đối ẩn các bản ghi thuộc thương hiệu `C`.
* **Test:** `test_FR_SLT_15_slot_rental_history_audit`

---

## FR-SLT-16 — Báo cáo tỷ lệ lấp đầy slot
* **Statement:** Hệ thống phải hiển thị cho Platform Super Admin tỷ lệ lấp đầy slot theo máy và theo địa điểm.
* **Traces:** BR-009 · **Priority:** S
* **Acceptance criteria:**
  * **AC1:** Given máy `M` có tổng cộng 4 slot, trong đó 3 slot có hóa đơn ở trạng thái `ACTIVE`, `EXPIRING`, `GRACE` hoặc `LIQUIDATED`, và 1 slot trống,  
    When Platform Super Admin xem báo cáo lấp đầy,  
    Then tỷ lệ lấp đầy của máy `M` hiển thị chính xác là `75.0%` (3/4).
  * **AC2:** Given địa điểm `L` có 2 máy với tổng cộng 8 slot, có 6 slot đang được thuê hiệu lực,  
    When xem báo cáo theo địa điểm `L`,  
    Then tỷ lệ lấp đầy hiển thị chính xác là `75.0%` (6/8).
  * **AC3:** Given Brand Admin cố gắng truy cập báo cáo tỷ lệ lấp đầy toàn hệ thống,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_16_slot_occupancy_rate_report`

---

## FR-SLT-17 — Tạo bảng đối soát doanh thu theo kỳ cho thương hiệu
* **Statement:** Hệ thống phải tạo bảng đối soát doanh thu theo kỳ tháng dương lịch (giờ Việt Nam) cho mỗi thương hiệu, gộp toàn bộ hóa đơn của thương hiệu trong kỳ, có dòng chi tiết theo từng slot (ADR-0013).
* **Traces:** BR-009 · **Priority:** M
* **API:** `GET /settlements`
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` có 2 hóa đơn hiệu lực trong kỳ `K`,  
    When lấy bảng đối soát cho kỳ `K`,  
    Then hệ thống trả đúng 1 bảng đối soát cho thương hiệu `B`, kèm chính xác 2 dòng chi tiết tương ứng với 2 slot.
  * **AC2:** Given thương hiệu `B` không có hóa đơn hiệu lực và không phát sinh doanh thu trong kỳ `K`,  
    When lấy bảng đối soát,  
    Then không có bảng đối soát cho thương hiệu `B`.
  * **AC3 (Phân quyền dữ liệu):** Given Brand Admin của thương hiệu `B` tải bảng đối soát,  
    When thực hiện truy vấn,  
    Then chỉ xem được bảng của thương hiệu `B`, không xem được của các thương hiệu khác.
* **Test:** `test_FR_SLT_17_generate_settlement_statement`

---

## FR-SLT-18 — Tính các khoản trong bảng đối soát
* **Statement:** Hệ thống phải tính trong bảng đối soát: số đơn hàng, doanh thu lượt xịt thuộc thương hiệu và số tiền nền tảng phải chuyển trả, chỉ gồm đơn có chủ sở hữu doanh thu BRAND ở trạng thái DISPENSED hoặc FORFEITED; không trừ phí cổng thanh toán hay khoản đã hoàn cho khách (ADR-0013).
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` của thương hiệu `B` có 400 đơn hàng mang nhãn `BRAND` trong kỳ, tổng `10,000,000 VND`,  
    When tính dòng đối soát cho `H`,  
    Then số đơn = `400`, doanh thu lượt xịt thương hiệu = `10,000,000 VND`, số tiền phải chuyển trả = `10,000,000 VND` — không trừ phí thuê hay ăn chia vì gói đã trả trước (ADR-0006).
  * **AC2 (Đơn thuộc nền tảng):** Given slot của `H` có thêm đơn mang nhãn `PLATFORM` sau khi thanh lý,  
    When tính đối soát,  
    Then các đơn đó không được tính (FR-REV-05).
  * **AC3:** Given thương hiệu `B` đã trả tiền gói thuê và gói bảo quản cho `H`,  
    When xem bảng đối soát,  
    Then các khoản đó không xuất hiện — chúng nằm trên hóa đơn (FR-SLT-40), không phải trên bảng đối soát.
  * **AC4 (Phí ân hạn):** Given hóa đơn có phí ân hạn phát sinh trong khoảng, kể cả hóa đơn không có đơn,  
    When xem bảng đối soát,  
    Then `graceFee` là phí phát sinh trong khoảng và không được miễn; `amountDue` giữ nghĩa trước khi trừ phí (ADR-0037).
* **Test:** `test_FR_SLT_18_settlement_calculation_formula`, `test_FR_SLT_18_settlement_includes_grace_fee`

---

## FR-SLT-19 — Danh sách slot trống kèm giá niêm yết
* **Statement:** Hệ thống phải cho phép Brand Admin xem danh sách slot đang trống đã có giá thuê niêm yết, theo máy và địa điểm, kèm giá niêm yết theo tháng, không kèm thông tin thương hiệu đã từng thuê trước đó, trừ mức quan tâm của slot còn trống theo FR-SLT-62.
* **Traces:** BR-011, BR-012 · **Priority:** M
* **API:** `GET /slots/available`
* **Acceptance criteria:**
  * **AC1:** Given slot `S` không có hóa đơn nào ở `DRAFT`, `ACTIVE`, `EXPIRING`, `GRACE` hoặc `LIQUIDATED`, và đã có `monthly_rent_price`,  
    When Brand Admin truy vấn danh sách slot trống,  
    Then slot `S` xuất hiện trong kết quả kèm máy, mã slot, địa điểm và giá niêm yết theo tháng.
  * **AC2:** Given slot `S` đang có hóa đơn ở một trong bốn trạng thái chiếm dụng, **hoặc** đang có hóa đơn `DRAFT` (đang giữ chỗ hoặc chờ nạp hàng),  
    When Brand Admin truy vấn danh sách slot trống,  
    Then slot `S` không xuất hiện trong kết quả.
  * **AC3 (Chưa mở cho thuê):** Given slot `S` trống nhưng `monthly_rent_price` là NULL,  
    When Brand Admin truy vấn,  
    Then slot `S` không xuất hiện.
  * **AC4 (Cô lập dữ liệu):** Given slot `S` từng được thương hiệu `B2` thuê và hóa đơn đó nay đã `CLOSED`,  
    When Brand Admin của thương hiệu `B1` xem slot `S` trong danh sách slot trống,  
    Then kết quả không chứa bất kỳ trường nào tiết lộ `B2` — không tên thương hiệu, không tên sản phẩm cũ, không lịch sử hóa đơn. Ngoại lệ duy nhất là mức quan tâm (FR-SLT-62).
* **Test:** `test_FR_SLT_19_list_available_slots`

---

## FR-SLT-20 — ~~Gửi yêu cầu thuê slot trống~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải cho phép Brand Admin gửi yêu cầu thuê một hoặc nhiều slot trống, kèm kỳ hạn mong muốn.~~
* **Traces:** BR-011 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** không còn bước xin thuê và duyệt; Brand Admin mua gói trực tiếp (FR-SLT-35).

---

## FR-SLT-21 — ~~Trạng thái yêu cầu thuê~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải quản lý trạng thái yêu cầu thuê theo tập: REQUESTED, APPROVED, REJECTED, CONVERTED, CANCELLED.~~
* **Traces:** BR-011 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** thực thể `SlotRentalRequest` không còn dùng; bảng `slot_rental_requests` giữ lại ở trạng thái `DEPRECATED`.

---

## FR-SLT-22 — ~~Duyệt hoặc từ chối yêu cầu thuê~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải cho phép Platform Super Admin duyệt hoặc từ chối yêu cầu thuê, kèm lý do bắt buộc khi từ chối.~~
* **Traces:** BR-009, BR-011 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** điều khoản không còn đàm phán theo từng lượt thuê; Super Admin cấu hình bảng giá một lần (FR-SLT-30 ÷ 32).

---

## FR-SLT-23 — ~~Tự động tạo hợp đồng DRAFT khi duyệt~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải tự động tạo hợp đồng ở trạng thái DRAFT khi yêu cầu thuê được duyệt.~~
* **Traces:** BR-009 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** hóa đơn `DRAFT` được tạo lúc Brand Admin chọn dịch vụ (FR-SLT-35).

---

## FR-SLT-24 — Kích hoạt hóa đơn khi lắp chai đầu tiên
* **Statement:** Hệ thống phải chuyển hóa đơn đã thanh toán từ DRAFT sang ACTIVE khi Inventory Staff lắp chai đầu tiên vào slot, đặt ngày bắt đầu là thời điểm lắp và ngày kết thúc bằng ngày bắt đầu cộng thời hạn gói thuê.
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` của thương hiệu `B` trên slot `S` ở `DRAFT`, đã thanh toán, gói 6 tháng,  
    When Inventory Staff hoàn tất lắp chai đầu tiên của `B` vào `S` lúc `t` (FR-INV-05, FR-INV-13),  
    Then trong **cùng một transaction** với việc lắp chai, `H` → `ACTIVE`, `starts_at = t`, `ends_at = t + 6 tháng`, và ghi AuditLog.
  * **AC2 (Chưa thanh toán):** Given hóa đơn của `S` còn ở `DRAFT` chưa thanh toán,  
    When Inventory Staff lắp chai vào `S`,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`.
  * **AC3 (Lắp các lần sau):** Given `H` đã `ACTIVE`,  
    When Inventory Staff nạp hoặc thay chai khác,  
    Then `starts_at` và `ends_at` của `H` không đổi.
  * **AC4 (Hóa đơn gia hạn):** Given `H2` là hóa đơn gia hạn (`previous_rental_id` khác NULL),  
    When có thao tác lắp chai,  
    Then việc lắp chai không kích hoạt `H2` — `H2` kích hoạt theo FR-SLT-12 AC2/AC3.
* **Test:** `test_FR_SLT_24_activate_on_first_bottle_install`

---

## FR-SLT-25 — ~~Brand Admin xem trạng thái và lịch sử yêu cầu~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải cho phép Brand Admin xem trạng thái và lịch sử các yêu cầu thuê của thương hiệu mình.~~
* **Traces:** BR-011 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** thay bằng danh sách hóa đơn (FR-SLT-41).

---

## FR-SLT-26 — ~~Chặn yêu cầu trùng trên cùng slot~~ (bãi bỏ)
* **Statement:** ~~Hệ thống phải ngăn Brand Admin gửi yêu cầu thuê mới trên cùng slot khi đã tồn tại yêu cầu chưa xử lý xong.~~
* **Traces:** BR-011 · **Priority:** X (bãi bỏ theo ADR-0006)
* **Lý do:** thay bằng cơ chế giữ chỗ khi tạo hóa đơn `DRAFT` (FR-SLT-35 AC3).

---

## FR-SLT-27 — Gán sản phẩm vào slot
* **Statement:** Hệ thống phải cho phép Brand Admin gán đúng một sản phẩm đang kinh doanh của thương hiệu mình vào slot có hóa đơn đã thanh toán và chưa kết thúc.
* **Traces:** BR-011 · **Priority:** M
* **API:** `PUT /slot-rentals/{id}/product`
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` của thương hiệu `B` đã thanh toán (đang chờ nạp hàng hoặc đã hiệu lực) và sản phẩm `P` thuộc `B` ở trạng thái ACTIVE,  
    When Brand Admin gán `P` vào `H`,  
    Then hệ thống ghi `fragrance_product_id = P` và `product_assigned_at = now()`, đồng thời ghi AuditLog (FR-AUD-04).
  * **AC2 (Sản phẩm của thương hiệu khác):** Given sản phẩm `P2` thuộc thương hiệu `B2`,  
    When Brand Admin của `B1` gán `P2` vào hóa đơn của mình,  
    Then hệ thống từ chối với HTTP 403 `PRODUCT_NOT_OWNED`.
  * **AC3 (Ràng buộc ở tầng CSDL):** Given nỗ lực ghi thẳng vào CSDL một `fragrance_product_id` thuộc thương hiệu khác,  
    When thực hiện UPDATE,  
    Then composite foreign key `fk_rental_product_same_brand` từ chối thao tác (`spec/contracts/schema.sql` §10b).
  * **AC4 (Ca biên - Sản phẩm ngừng kinh doanh):** Given sản phẩm `P` ở trạng thái `DISCONTINUED`,  
    When gán `P` vào slot,  
    Then hệ thống từ chối thao tác.
  * **AC5 (Chưa thanh toán):** Given hóa đơn `H` còn ở `DRAFT` chưa thanh toán,  
    When Brand Admin gán sản phẩm,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`.
* **Test:** `test_FR_SLT_27_assign_product_to_slot`

---

## FR-SLT-28 — Đổi sản phẩm gán cho slot
* **Statement:** Hệ thống phải cho phép Brand Admin đổi sản phẩm gán cho slot khi slot chưa lắp chai và kho chưa có hàng lắp được của sản phẩm đang gán, ghi nhận thời điểm đổi và báo Inventory Staff (ADR-0035).
* **Traces:** BR-011 · **Priority:** M · ADR-0035 · **API:** `PUT /slot-rentals/{id}/product`
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` đang gán sản phẩm `P1`, slot chưa lắp chai và kho không có hàng lắp được của `P1`,  
    When Brand Admin đổi sang sản phẩm `P2` cùng thương hiệu,  
    Then hệ thống cập nhật `fragrance_product_id = P2` và `product_assigned_at` về thời điểm đổi, ghi AuditLog.
  * **AC2 (Đơn đang chờ không bị ảnh hưởng):** Given có đơn hàng của `H` đang ở trạng thái `PENDING_PAYMENT` với sản phẩm `P1` đã chụp,  
    When đổi sản phẩm sang `P2`,  
    Then đơn đang chờ giữ nguyên `fragrance_product_id` và `product_name_snapshot` của `P1` (FR-ORD-06).
  * **AC3 (Đã lắp chai):** Given slot đang có chai của thương hiệu, hoặc đã có phiếu nạp `COMPLETED` trên slot của thương hiệu kể từ lúc thanh toán hóa đơn đầu chuỗi gia hạn của `H`,  
    When Brand Admin đổi sang `P2`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_PRODUCT_LOCKED` và `H.productLockReason = INSTALLED` — khóa tới hết hóa đơn, kể cả khi kho đã hết hàng; hóa đơn gia hạn kế thừa khóa.
  * **AC4 (Kho đã có hàng):** Given kho có chai `IN_STOCK`, `owner = BRAND`, còn hạn của `P1` thuộc lô có giấy tờ khác `REJECTED`,  
    When Brand Admin đổi sang `P2`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_PRODUCT_LOCKED` và `H.productLockReason = STOCK_IN_WAREHOUSE`.
  * **AC5 (Hàng không lắp được thì mở khóa):** Given mọi chai `IN_STOCK` của `P1` đã hết hạn hoặc thuộc lô `REJECTED`,  
    When Brand Admin đổi sang `P2`,  
    Then hệ thống chấp nhận như AC1.
  * **AC6 (Tự kích hoạt chưa lắp chai):** Given `H` đã tự kích hoạt sau `RENTAL_MAX_STOCKING_DAYS` mà chưa lắp chai và kho không có hàng lắp được của `P1`,  
    When Brand Admin đổi sang `P2`,  
    Then hệ thống chấp nhận như AC1.
  * **AC7 (Kho đang nạp):** Given slot có phiếu nạp `STARTED`, hoặc yêu cầu bổ sung `SUBMITTED`, `ACCEPTED`, `SCHEDULED`,  
    When Brand Admin đổi sang `P2`,  
    Then hệ thống từ chối với HTTP 409 lần lượt `REFILL_SESSION_OPEN` hoặc `REFILL_REQUEST_PENDING`, và `H.productLockReason = REFILL_IN_PROGRESS`.
  * **AC8 (Gán lần đầu, lưu lại cùng sản phẩm):** Given `H` chưa gán sản phẩm, hoặc Brand Admin gửi lại đúng `P1`,  
    When lưu,  
    Then các điều kiện khóa ở AC3, AC4, AC7 không áp dụng.
  * **AC9 (Báo kho):** Given Brand Admin đổi thành công từ `P1` sang `P2`,  
    When transaction ghi xong,  
    Then mọi tài khoản nền tảng có quyền `inventory.manage` nhận thông báo trong ứng dụng `SLOT_PRODUCT_CHANGED`; gán lần đầu không gửi.
  * **AC10 (Không dời hạn lắp chai):** Given `H` đổi sản phẩm khi còn chờ lắp chai,  
    When tính hạn `RENTAL_MAX_STOCKING_DAYS`,  
    Then hạn vẫn tính từ `paid_at` của `H`, không từ `product_assigned_at`.
  * **AC11 (Đồng thời với mở phiếu nạp):** Given Brand Admin đổi sản phẩm cùng lúc Inventory Staff mở phiếu nạp cho slot,  
    When hai giao dịch chạy song song,  
    Then cả hai khóa dòng máy rồi dòng slot theo cùng thứ tự; nếu phiếu nạp mở trước thì đổi sản phẩm bị từ chối `REFILL_SESSION_OPEN`.
* **Test:** `test_FR_SLT_28_change_slot_product`, `test_FR_SLT_28_reject_change_after_install`, `test_FR_SLT_28_renewal_inherits_install_lock`, `test_FR_SLT_28_reject_change_with_stock_in_warehouse`, `test_FR_SLT_28_reject_change_while_refilling`, `test_FR_SLT_28_notify_inventory_on_change`

---

## FR-SLT-29 — Từ chối tạo đơn khi slot chưa cấu hình xong
* **Statement:** Hệ thống phải từ chối tạo đơn hàng tại slot chưa được gán sản phẩm hoặc chưa đặt giá lượt xịt.
* **Traces:** BR-002, BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` trên slot `S` có `fragrance_product_id` là NULL,  
    When kiosk yêu cầu tạo đơn trên slot `S`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_UNAVAILABLE`.
  * **AC2:** Given hóa đơn `H` có sản phẩm nhưng `price_per_spray` là NULL,  
    When kiosk yêu cầu tạo đơn trên slot `S`,  
    Then hệ thống từ chối với HTTP 409 `SLOT_UNAVAILABLE`.
  * **AC3:** Given hóa đơn `H` chưa gán sản phẩm hoặc chưa đặt giá,  
    When tính trạng thái khả dụng của slot `S`,  
    Then slot ở trạng thái `UNAVAILABLE` (FR-MCH-16) và không hiển thị sản phẩm trên kiosk.
* **Test:** `test_FR_SLT_29_reject_order_without_product`

> **Vì sao `fragrance_product_id` và `price_per_spray` nullable ở tầng CSDL.** Hai cột để nullable
> *chỉ* nhằm phục vụ cửa sổ giữa lúc thương hiệu thanh toán (FR-SLT-38) và lúc cấu hình slot
> (FR-SLT-08, FR-SLT-27). Ràng buộc "phải có sản phẩm và giá trước khi nhận đơn" nằm ở domain
> service, không ở CSDL — xem `spec/contracts/schema.sql` §13 mục 3.

---

> **FR-SLT-30 ÷ FR-SLT-47 — Mua gói thuê, hóa đơn và bảo hiểm hàng hóa.** Thêm ngày 2026-09-25 theo
> `spec/decisions/0006-mua-goi-thue-slot-tu-phuc-vu-va-hoa-don.md` (**đã duyệt 2026-09-29**). Tên cột,
> endpoint và hằng ngưỡng bên dưới đã có trong contract, migration và `spec/constraints.md`.

## FR-SLT-30 — Danh mục gói thuê
* **Statement:** Hệ thống phải cho phép Platform Super Admin quản lý danh mục gói thuê gồm tên, thời hạn theo tháng, tỷ lệ ưu đãi và trạng thái mở bán.
* **Traces:** BR-009, BR-011 · **Priority:** M
* **API:** `GET/POST/PATCH /rental-packages`
* **Acceptance criteria:**
  * **AC1:** Given người dùng là Platform Super Admin,  
    When tạo gói "12 tháng" với `duration_months = 12`, `discount_percent = 10`,  
    Then gói được lưu ở trạng thái mở bán và ghi AuditLog.
  * **AC2 (Ca biên - Tham số sai):** Given `duration_months <= 0`, hoặc `discount_percent` ngoài `[0, 100]`,  
    When tạo hoặc sửa gói,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC3 (Ngừng mở bán):** Given gói `P` chuyển sang ngừng mở bán,  
    When Brand Admin xem các gói (FR-SLT-34),  
    Then `P` không xuất hiện; các hóa đơn đã mua gói `P` không bị ảnh hưởng.
  * **AC4:** Given người dùng không phải Platform Super Admin,  
    When tạo hoặc sửa gói,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_30_manage_rental_packages`

---

## FR-SLT-31 — Danh mục gói bảo quản (bảo hiểm hàng hóa)
* **Statement:** Hệ thống phải cho phép Platform Super Admin quản lý danh mục gói bảo quản gồm tên, mô tả quyền lợi, giá mỗi tháng, tỷ lệ bồi thường theo giá bán lẻ chai, hạn mức bồi thường và trạng thái mở bán.
* **Traces:** BR-005, BR-009 · **Priority:** M
* **API:** `GET/POST/PATCH /storage-plans`
* **Acceptance criteria:**
  * **AC1:** Given người dùng là Platform Super Admin,  
    When tạo gói "Tiêu chuẩn" với `monthly_price = 200,000 VND`, `coverage_percent = 60`, `coverage_cap = 5,000,000 VND`,  
    Then gói được lưu ở trạng thái mở bán và ghi AuditLog.
  * **AC2 (Ca biên - Tham số sai):** Given `monthly_price < 0`, `coverage_cap < 0`, hoặc `coverage_percent` ngoài `[0, 100]`,  
    When tạo hoặc sửa gói,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC3 (Luôn có gói để chọn):** Given chỉ còn đúng một gói bảo quản đang mở bán,  
    When Super Admin ngừng mở bán gói đó,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR` — gói bảo quản là bắt buộc nên phải luôn còn ít nhất một gói.
  * **AC4:** Given người dùng không phải Platform Super Admin,  
    When tạo hoặc sửa gói,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_31_manage_storage_plans`

---

## FR-SLT-32 — Giá thuê niêm yết của slot
* **Statement:** Hệ thống phải cho phép Platform Super Admin đặt giá thuê niêm yết theo tháng và phí ân hạn mỗi ngày cho từng slot (ADR-0037).
* **Traces:** BR-009 · **Priority:** M
* **API:** `PUT /slots/{id}/rent-price`
* **Acceptance criteria:**
  * **AC1:** Given người dùng là Platform Super Admin,  
    When đặt `monthly_rent_price = 1,500,000 VND` cho slot `S`,  
    Then giá được lưu, ghi AuditLog, và `S` xuất hiện trong danh sách slot trống nếu đang trống (FR-SLT-19).
  * **AC2 (Ca biên - Giá âm):** Given `monthly_rent_price < 0`,  
    When đặt giá,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC3:** Given người dùng không phải Platform Super Admin,  
    When đặt giá,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
  * **AC4 (Phí ân hạn):** Given Super Admin gửi kèm `graceFeePerDay`,  
    When đặt giá,  
    Then mức phí được lưu, áp cho hóa đơn tạo sau đó; không gửi thì giữ nguyên; số âm bị từ chối với HTTP 400 `VALIDATION_ERROR`.
* **Test:** `test_FR_SLT_32_set_slot_rent_price`, `test_FR_SLT_32_set_slot_grace_fee`

---

## FR-SLT-33 — Chụp bảng giá vào hóa đơn
* **Statement:** Hệ thống phải chụp giá niêm yết, tỷ lệ ưu đãi, điều khoản gói bảo quản và phí ân hạn mỗi ngày vào hóa đơn lúc tạo, không thay đổi khi bảng giá thay đổi sau đó.
* **Traces:** BR-008, BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` tạo lúc slot có giá `1,500,000 VND/tháng`, gói ưu đãi `10%`, gói bảo quản bồi thường `60%`,  
    When sau đó Super Admin đổi giá slot thành `2,000,000 VND`, ưu đãi thành `5%`, bồi thường thành `50%`,  
    Then `H` vẫn giữ `1,500,000`, `10%`, `60%` và tổng tiền không đổi — kể cả khi `H` còn ở `DRAFT` chưa thanh toán.
  * **AC2 (Bất biến):** Given `H` đã được tạo,  
    When có bất kỳ thao tác nào cố sửa các cột chụp giá hoặc `total_amount`,  
    Then hệ thống từ chối — các cột này chỉ ghi một lần lúc tạo.
* **Test:** `test_FR_SLT_33_snapshot_pricing_on_invoice`

---

## FR-SLT-34 — Xem các gói và số tiền cho slot đã chọn
* **Statement:** Hệ thống phải hiển thị cho Brand Admin các gói thuê và gói bảo quản đang mở bán cho slot đã chọn, kèm số tiền của từng lựa chọn sau ưu đãi.
* **Traces:** BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` giá `1,000,000 VND/tháng`, các gói thuê 3/6/12 tháng ưu đãi 0%/5%/10%,  
    When Brand Admin chọn `S`,  
    Then hệ thống hiển thị phí thuê lần lượt `3,000,000`, `5,700,000`, `10,800,000 VND`, kèm số tiền tiết kiệm so với không ưu đãi.
  * **AC2:** Given các gói bảo quản đang mở bán,  
    When Brand Admin chọn một gói thuê,  
    Then hệ thống hiển thị từng gói bảo quản kèm quyền lợi, tỷ lệ bồi thường, hạn mức và phí bảo quản cho đúng số tháng đã chọn.
  * **AC3:** Given gói đã ngừng mở bán,  
    When Brand Admin xem,  
    Then gói đó không xuất hiện.
* **Test:** `test_FR_SLT_34_show_package_quotes`

---

## FR-SLT-35 — Chọn dịch vụ và giữ chỗ một hoặc nhiều slot
* **Statement:** Hệ thống phải cho phép Brand Admin chọn một hoặc nhiều slot trống, mỗi slot một gói thuê và đúng một gói bảo quản, để tạo trong một phiên thanh toán một hóa đơn DRAFT cho mỗi slot, giữ chỗ mọi slot trong `RENTAL_CHECKOUT_HOLD_MIN` phút.
* **Traces:** BR-011 · **Priority:** M
* **API:** `POST /rental-checkouts`
* **Acceptance criteria:**
  * **AC1:** Given slot `S` trống, gói thuê `P` và gói bảo quản `G` đang mở bán,  
    When Brand Admin của `B` gửi `{ items: [{ slotId: S, rentalPackageId: P, storagePlanId: G }] }` lúc `t0`,  
    Then hệ thống tạo phiên thanh toán `C` cho `B` với `hold_expires_at = t0 + RENTAL_CHECKOUT_HOLD_MIN`, và trong `C` một hóa đơn `H` ở `DRAFT` với tổng tiền theo FR-SLT-36 và kỳ hạn tạm `[t0, t0 + RENTAL_MAX_STOCKING_DAYS + P.duration_months)`.
  * **AC2 (Nhiều slot một lần):** Given slot `S1`, `S2`, `S3` trống (trên cùng máy hoặc khác máy),  
    When Brand Admin của `B` gửi ba phần tử `items`, mỗi slot một gói thuê và một gói bảo quản (có thể khác nhau),  
    Then trong **cùng một transaction** hệ thống tạo một phiên `C` và ba hóa đơn DRAFT thuộc `C`, mỗi hóa đơn chụp giá và tính tiền riêng (FR-SLT-33, FR-SLT-36), cả ba slot cùng giữ chỗ tới `C.hold_expires_at`.
  * **AC3 (Giữ chỗ — ràng buộc ở tầng CSDL):** Given hai Brand Admin của hai thương hiệu khác nhau cùng chọn slot `S` đồng thời,  
    When cả hai cùng tạo phiên,  
    Then `excl_slot_rental_overlap` bảo đảm chỉ một hóa đơn trên `S` được tạo; bên còn lại nhận HTTP 409 `SLOT_OCCUPIED`.
  * **AC4 (Tất cả hoặc không có gì):** Given giỏ gồm `S1` trống và `S2` đang bị thương hiệu khác giữ chỗ,  
    When Brand Admin gửi yêu cầu,  
    Then hệ thống từ chối cả phiên với HTTP 409 `SLOT_OCCUPIED`, và không có phiên hay hóa đơn nào được tạo — kể cả cho `S1`.
  * **AC5 (Thiếu gói bảo quản):** Given một phần tử `items` không có `storagePlanId`,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR` — gói bảo quản là bắt buộc.
  * **AC6 (Giỏ không hợp lệ):** Given `items` rỗng, hoặc một slot xuất hiện hai lần trong `items`,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC7 (Gói hoặc slot không hợp lệ):** Given một gói trong giỏ đã ngừng mở bán, hoặc một slot chưa có giá niêm yết,  
    When gửi yêu cầu,  
    Then hệ thống từ chối cả phiên với HTTP 400 `VALIDATION_ERROR`.
  * **AC8 (Thương hiệu bị đình chỉ):** Given thương hiệu `B` ở trạng thái `SUSPENDED`,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_35_checkout_holds_slot`

> AC3 và AC4 thuộc nhóm test trọng yếu "unique constraint slot" (`spec/testing.md`) — test phải chạy
> trên CSDL thật, hai phiên giữ chỗ đồng thời. Không giới hạn số slot mỗi phiên (ADR-0008).

---

## FR-SLT-36 — Tính tổng tiền hóa đơn
* **Statement:** Hệ thống phải tính tổng tiền hóa đơn bằng phí thuê (giá niêm yết × số tháng × (1 − tỷ lệ ưu đãi)) cộng phí bảo quản (giá gói bảo quản mỗi tháng × số tháng), kể cả hóa đơn gia hạn, và tổng tiền phiên thanh toán bằng tổng tiền các hóa đơn trong phiên.
* **Traces:** BR-009, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot giá `1,000,000 VND/tháng`, gói 6 tháng ưu đãi `5%`, gói bảo quản `200,000 VND/tháng`,  
    When tạo hóa đơn,  
    Then phí thuê = `1,000,000 × 6 × 0.95 = 5,700,000`, phí bảo quản = `200,000 × 6 = 1,200,000`, tổng = `6,900,000 VND`.
  * **AC2 (Ưu đãi không áp cho bảo quản):** Given cùng dữ liệu AC1,  
    When tính phí bảo quản,  
    Then không trừ ưu đãi `5%` của gói thuê.
  * **AC3 (Hóa đơn gia hạn):** Given hóa đơn gia hạn `H2` của `H1`, `H1` đã phát sinh phí ân hạn (FR-EXP-10),  
    When tính tổng tiền `H2`,  
    Then tổng = phí thuê + phí bảo quản + phí ân hạn còn nợ tại lúc tạo checkout; `grace_fee_amount` là phần chưa được miễn/thu/trừ. Khoản đã thu qua gia hạn không trừ lại vào kỳ chi trả (ADR-0058).
  * **AC4 (Kiểu số):** Given phép nhân với tỷ lệ ưu đãi cho ra phần thập phân,  
    When lưu số tiền,  
    Then lưu bằng `numeric`, không dùng kiểu dấu phẩy động (NFR-DAT-02).
  * **AC5 (Tổng phiên):** Given phiên `C` gồm hóa đơn `H1` tổng `6,900,000 VND` và `H2` tổng `3,300,000 VND`,  
    When tạo phiên,  
    Then `C.total_amount = 10,200,000 VND`; mỗi hóa đơn vẫn chỉ ghi khoản tiền của chính slot đó.
  * **AC6 (Ràng buộc ở tầng CSDL):** Given `C.total_amount` khác tổng `total_amount` các hóa đơn của `C`,  
    When transaction COMMIT,  
    Then CSDL từ chối (`chk_checkout_total_matches_invoices`, ADR-0008).
* **Test:** `test_FR_SLT_36_compute_invoice_total`

---

## FR-SLT-37 — Thanh toán phiên thanh toán thuê slot
* **Statement:** Hệ thống phải cho phép Brand Admin thanh toán một lần toàn bộ các hóa đơn trong một phiên thanh toán qua cổng thanh toán, và bảo đảm mỗi phiên có tối đa một thanh toán đang chờ.
* **Traces:** BR-009, BR-011 · **Priority:** M
* **API:** `POST /rental-checkouts/{id}/payments`, `GET /rental-checkouts/{id}`
* **Acceptance criteria:**
  * **AC1:** Given phiên `C` của thương hiệu `B` gồm các hóa đơn `DRAFT`, chưa thanh toán, chưa hủy, chưa quá `C.hold_expires_at`,  
    When Brand Admin của `B` bấm thanh toán,  
    Then hệ thống tạo một `Payment` `PENDING` với `rental_checkout_id = C.id`, `order_id = NULL`, `amount = C.total_amount`, và trả về thông tin để mở trang thanh toán/QR của cổng.
  * **AC2 (Bấm lại):** Given `C` đã có một `Payment` `PENDING`,  
    When Brand Admin bấm thanh toán lần nữa,  
    Then hệ thống trả lại chính `Payment` đó, không tạo bản ghi mới.
  * **AC3 (Ràng buộc ở tầng CSDL):** Given hai yêu cầu thanh toán cho `C` đến đồng thời,  
    When cả hai cùng ghi vào CSDL,  
    Then partial unique index `uq_checkout_payment_pending` bảo đảm chỉ có một `Payment` `PENDING`.
  * **AC4 (Hết giờ giữ chỗ):** Given `now() > C.hold_expires_at`,  
    When Brand Admin bấm thanh toán,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE` — kể cả khi job hủy (FR-SLT-39) chưa kịp chạy.
  * **AC5 (Sai trạng thái):** Given `C` đã thanh toán hoặc đã hủy,  
    When Brand Admin bấm thanh toán,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`.
  * **AC6 (Quay lại thanh toán):** Given Brand Admin rời trang sau khi tạo `C`,  
    When mở lại `C` (`GET /rental-checkouts/{id}`) trước `C.hold_expires_at`,  
    Then hệ thống trả `C` kèm mọi hóa đơn và tổng tiền để thanh toán tiếp.
  * **AC7 (Sai phạm vi):** Given người gọi là Brand Admin của thương hiệu khác,  
    When xem hoặc bấm thanh toán cho `C`,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_37_initiate_invoice_payment`

---

## FR-SLT-38 — Xác nhận thanh toán và cấp số hóa đơn
* **Statement:** Hệ thống phải xác nhận thanh toán phiên thanh toán thuê slot qua webhook của cổng thanh toán theo đúng quy tắc của FR-ORD-13 đến FR-ORD-15, và khi thành công thì ghi nhận thời điểm thanh toán cho phiên và mọi hóa đơn trong phiên, và cấp cho mỗi hóa đơn một số hóa đơn duy nhất.
* **Traces:** BR-008, BR-009 · **Priority:** M
* **API:** `POST /webhooks/payments/{provider}`
* **Acceptance criteria:**
  * **AC1:** Given `Payment` `P` `PENDING` của phiên `C` gồm hóa đơn `H1`, `H2`, `H3`,  
    When nhận webhook hợp lệ báo `P` thành công, đúng mã tham chiếu, số tiền và loại tiền,  
    Then trong **cùng một transaction**: `P` → `SUCCEEDED`, `C.paid_at = now()`, và với **mỗi** `Hi`: `Hi.paid_at = C.paid_at`, `Hi.invoice_number` được cấp riêng và duy nhất toàn hệ thống; ghi AuditLog (FR-AUD-06). Mỗi `Hi` vẫn ở `DRAFT` (chờ nạp hàng) cho tới khi lắp chai đầu tiên vào slot của nó (FR-SLT-24).
  * **AC2 (Số tiền lệch):** Given webhook báo số tiền khác `C.total_amount`,  
    When xử lý,  
    Then hệ thống trả HTTP 400 `AMOUNT_MISMATCH`, không đổi trạng thái `P`, `C` và các hóa đơn.
  * **AC3 (Chữ ký sai):** Given webhook có chữ ký không hợp lệ,  
    When xử lý,  
    Then hệ thống trả HTTP 401 `INVALID_WEBHOOK_SIGNATURE` và vẫn ghi `payment_events` để rà soát.
  * **AC4 (Webhook trùng):** Given webhook của `P` đã được xử lý,  
    When nhà cung cấp gửi lại,  
    Then hệ thống trả HTTP 200 `WEBHOOK_ALREADY_PROCESSED`, không ghi nhận thanh toán lần hai và không cấp số hóa đơn thứ hai cho hóa đơn nào.
  * **AC5 (Tiền về sau khi đã hủy):** Given `C` đã hủy, các hóa đơn của `C` đã `CANCELLED` và `P` đã `EXPIRED` (FR-SLT-39),  
    When nhận webhook hợp lệ báo `P` thành công,  
    Then `P` → `REFUND_PENDING` (tiền đã về nhưng phải trả lại), `C` và các hóa đơn **không** được khôi phục, và ghi AuditLog.
  * **AC6 (Không ghi nhận nửa phiên — ràng buộc ở tầng CSDL):** Given transaction đặt `C.paid_at` nhưng sót một hóa đơn của `C`,  
    When COMMIT,  
    Then CSDL từ chối (`chk_checkout_invoice_state_sync`, ADR-0008) — không có phiên đã trả tiền mà còn hóa đơn "chờ thanh toán".
* **Test:** `test_FR_SLT_38_confirm_invoice_payment_webhook`

> AC4 thuộc nhóm test trọng yếu "idempotency webhook" (`spec/testing.md`) — nghiệm thu bằng
> `test_FR_SLT_38_duplicate_invoice_webhook_recorded_once` trong
> `tests/integration/test_webhook_idempotency.test.ts`.

---

## FR-SLT-39 — Hủy phiên và hóa đơn hết giờ giữ chỗ
* **Statement:** Hệ thống phải tự động hủy phiên thanh toán chưa thanh toán khi hết thời gian giữ chỗ, chuyển mọi hóa đơn DRAFT của phiên sang CANCELLED, và giải phóng mọi slot của phiên.
* **Traces:** BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given phiên `C` chưa thanh toán gồm hóa đơn `H1`, `H2` ở `DRAFT`, `now() > C.hold_expires_at`,  
    When job chuyển trạng thái chạy,  
    Then trong cùng transaction: `C.cancelled_at = now()`, `H1` và `H2` → `CANCELLED` với `cancelled_at = now()`, `Payment` `PENDING` của `C` (nếu có) → `EXPIRED`, và ghi AuditLog.
  * **AC2 (Giải phóng slot):** Given `C` vừa bị hủy,  
    When bất kỳ thương hiệu nào chọn slot của `H1` hoặc `H2`,  
    Then hệ thống cho tạo hóa đơn mới — `excl_slot_rental_overlap` không còn tính `H1`, `H2`.
  * **AC3 (Bù sau downtime):** Given hệ thống ngừng hoạt động qua mốc `hold_expires_at` của `C`,  
    When job chạy lần đầu sau khi khởi động lại,  
    Then `C` và mọi hóa đơn của nó vẫn được hủy, không bị bỏ sót.
  * **AC4:** Given `C` đã thanh toán,  
    When job chạy sau `hold_expires_at`,  
    Then `C` và các hóa đơn của nó không bị hủy.
  * **AC5 (Không hủy nửa phiên — ràng buộc ở tầng CSDL):** Given transaction hủy `C` nhưng sót một hóa đơn của `C` ở `DRAFT`,  
    When COMMIT,  
    Then CSDL từ chối (`chk_checkout_invoice_state_sync`, ADR-0008).
* **Test:** `test_FR_SLT_39_cancel_unpaid_invoice_after_hold`

> Thuộc nhóm test trọng yếu "job chuyển trạng thái hóa đơn" (`spec/testing.md`).

---

## FR-SLT-40 — Xem và tải hóa đơn
* **Statement:** Hệ thống phải cho phép Brand Admin xem và tải hóa đơn đã thanh toán, gồm số hóa đơn, slot, máy, địa điểm, gói thuê, gói bảo quản, đơn giá, ưu đãi, từng khoản tiền, tổng tiền, thời điểm thanh toán và thời hạn hiệu lực.
* **Traces:** BR-008, BR-011 · **Priority:** M
* **API:** `GET /slot-rentals/{id}/invoice`
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` của thương hiệu `B` đã thanh toán và đã hiệu lực,  
    When Brand Admin của `B` mở hóa đơn,  
    Then nội dung gồm đủ các trường trong Statement, đúng với giá đã chụp (FR-SLT-33).
  * **AC2 (Chờ nạp hàng):** Given `H` đã thanh toán nhưng chưa lắp chai,  
    When mở hóa đơn,  
    Then thời hạn hiệu lực hiện "bắt đầu khi lắp chai đầu tiên" thay vì ngày cụ thể.
  * **AC3 (Chưa thanh toán):** Given `H` còn ở `DRAFT` chưa thanh toán,  
    When mở hóa đơn,  
    Then hệ thống trả bảng tính tiền của riêng `H` kèm `hold_expires_at` và mã phiên thanh toán chứa `H` (ADR-0008), nhưng chưa có số hóa đơn.
  * **AC3b (Thanh toán chung phiên):** Given `H1`, `H2` đã thanh toán trong cùng một phiên,  
    When mở `H1`,  
    Then hóa đơn chỉ ghi các khoản tiền và số hóa đơn của `H1`, kèm mã phiên để đối chiếu với giao dịch đã trả.
  * **AC4 (Cô lập dữ liệu):** Given `H` thuộc thương hiệu `B2`,  
    When Brand Admin của `B1` mở `H`,  
    Then hệ thống trả HTTP 403 `FORBIDDEN_SCOPE` (FR-AUTH-08).
* **Test:** `test_FR_SLT_40_view_invoice`

---

## FR-SLT-41 — Danh sách hóa đơn của thương hiệu
* **Statement:** Hệ thống phải cho phép Brand Admin xem danh sách hóa đơn của thương hiệu mình kèm trạng thái: chờ thanh toán, chờ nạp hàng, đang hiệu lực, sắp hết hạn, ân hạn, đã thanh lý, đã kết thúc hoặc đã hủy.
* **Traces:** BR-011 · **Priority:** M
* **API:** `GET /slot-rentals`
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` có hóa đơn ở nhiều trạng thái,  
    When Brand Admin của `B` xem danh sách,  
    Then mỗi hóa đơn hiện đúng một nhãn: `DRAFT` chưa thanh toán → chờ thanh toán; `DRAFT` đã thanh toán → chờ nạp hàng; `ACTIVE` → đang hiệu lực; `EXPIRING` → sắp hết hạn; `GRACE` → ân hạn; `LIQUIDATED` → đã thanh lý; `RENEWED`, `CLOSED`, `TERMINATED` → đã kết thúc; `CANCELLED` → đã hủy.
  * **AC2 (Cô lập dữ liệu):** Given thương hiệu `B2` cũng có hóa đơn,  
    When Brand Admin của `B1` xem danh sách,  
    Then kết quả không chứa hóa đơn nào của `B2`.
* **Test:** `test_FR_SLT_41_list_brand_invoices`

---

## FR-SLT-42 — Tự kích hoạt khi chờ nạp hàng quá lâu
* **Statement:** Hệ thống phải tự động kích hoạt hóa đơn đã thanh toán khi quá `RENTAL_MAX_STOCKING_DAYS` ngày kể từ lúc thanh toán mà chưa lắp chai, với ngày bắt đầu là thời điểm kích hoạt.
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` gói 3 tháng, thanh toán lúc `tp`, chưa lắp chai, `now() > tp + RENTAL_MAX_STOCKING_DAYS`,  
    When job chuyển trạng thái chạy lúc `t`,  
    Then `H` → `ACTIVE`, `starts_at = t`, `ends_at = t + 3 tháng`, và ghi AuditLog. Slot vẫn `UNAVAILABLE` vì chưa có chai (FR-MCH-16).
  * **AC2 (Bù sau downtime):** Given hệ thống ngừng hoạt động qua mốc kích hoạt của `H`,  
    When job chạy lần đầu sau khi khởi động lại,  
    Then `H` vẫn được kích hoạt, không bị bỏ sót.
  * **AC3:** Given chai đầu tiên đã được lắp trước mốc,  
    When job chạy,  
    Then không làm gì với `H` (đã kích hoạt theo FR-SLT-24).
* **Test:** `test_FR_SLT_42_auto_activate_after_stocking_window`

> Thuộc nhóm test trọng yếu "job chuyển trạng thái hóa đơn" (`spec/testing.md`).

---

## FR-SLT-43 — Thông báo thanh toán thành công và bắt đầu hiệu lực
* **Statement:** Hệ thống phải thông báo cho Brand Admin khi hóa đơn được thanh toán thành công và khi hóa đơn bắt đầu hiệu lực, kèm ngày kết thúc.
* **Traces:** BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given phiên `C` của thương hiệu `B` vừa được xác nhận thanh toán (FR-SLT-38),  
    When transaction hoàn tất,  
    Then mọi Brand Admin của `B` nhận **một** thông báo trong hệ thống liệt kê số hóa đơn của mọi hóa đơn trong `C`, kèm lời nhắc gửi hàng, cấu hình slot — không phải một thông báo cho mỗi hóa đơn (ADR-0008).
  * **AC2:** Given `H` chuyển `ACTIVE` (FR-SLT-24, FR-SLT-42 hoặc gia hạn FR-SLT-12),  
    When transaction hoàn tất,  
    Then mọi Brand Admin của `B` nhận thông báo kèm `starts_at` và `ends_at`.
  * **AC3 (Cô lập dữ liệu):** Given thương hiệu `B2` khác `B`,  
    When `H` được thanh toán hoặc kích hoạt,  
    Then không Brand Admin nào của `B2` nhận thông báo.
* **Test:** `test_FR_SLT_43_notify_paid_and_active_invoice`

---

## FR-SLT-44 — Tính bồi thường hàng hóa hư hỏng
* **Statement:** Hệ thống phải tính số tiền bồi thường khi chai của thương hiệu chuyển sang DAMAGED trong lúc nền tảng đang giữ, kể cả lúc chờ thương hiệu nhận hàng trả về, bằng tỷ lệ bồi thường của gói bảo quản áp dụng nhân giá trị chai đã được chứng minh, không vượt hạn mức còn lại (ADR-0013, ADR-0014).
* **Traces:** BR-005, BR-008 · **Priority:** M
* **API:** `POST /bottles/{id}/mark-damaged` (ADR-0018), `GET /storage-compensations`
* **Acceptance criteria:**
  * **AC1 (Chai đang lắp):** Given chai `X` của thương hiệu `B` đang lắp trong slot `S`, hóa đơn của `S` chụp gói bồi thường `60%`, hạn mức `5,000,000 VND` chưa dùng, giá bán lẻ chai `2,000,000 VND` (FR-PRD-05),  
    When Inventory Staff chuyển `X` sang `DAMAGED`,  
    Then hệ thống tạo khoản bồi thường `1,200,000 VND` trạng thái `PENDING`, gắn với `X` và hóa đơn đó, và ghi AuditLog.
  * **AC2 (Chai trong kho):** Given chai `Y` của `B` đang `IN_STOCK`, `B` có hai hóa đơn hiệu lực với gói bồi thường `30%` và `60%`,  
    When `Y` chuyển `DAMAGED`,  
    Then hệ thống áp gói `60%` (gói có tỷ lệ cao nhất trong các hóa đơn hiệu lực của `B`).
  * **AC3 (Chạm hạn mức):** Given hạn mức còn lại của hóa đơn là `500,000 VND`,  
    When tính ra `1,200,000 VND`,  
    Then khoản bồi thường là `500,000 VND`.
  * **AC4 (Không bồi thường):** Given chai hết hạn (`EXPIRED`), đã `LIQUIDATED`, hoặc `B` không có hóa đơn hiệu lực nào,  
    When chai chuyển `DAMAGED`,  
    Then hệ thống không tạo khoản bồi thường.
  * **AC5 (Theo ml, ADR-0038 mục 5.5):** Given chai `Z` còn `current_estimated_ml` lúc hỏng, sản phẩm có giá bán lẻ `P` cho dung tích `V`,  
    When `Z` chuyển `DAMAGED`,  
    Then giá trị chai đã được chứng minh là `P × current_estimated_ml / V`, làm tròn nửa lên tới đồng (chai gốc còn nguyên bằng đúng `P`). Chai gốc đã chiết (`DECANTED`) không ghi hỏng được.
* **Test:** `test_FR_SLT_44_compute_storage_compensation`, `test_FR_SLT_44_value_by_ml`

---

## FR-SLT-45 — Ghi nhận chi trả bồi thường
* **Statement:** Hệ thống phải cho phép Platform Super Admin ghi nhận đã chi trả bồi thường kèm mã giao dịch, sau khi xác thực lại mật khẩu.
* **Traces:** BR-008 · **Priority:** M
* **API:** `POST /storage-compensations/{id}/payout`
* **Acceptance criteria:**
  * **AC1:** Given khoản bồi thường `C` `PENDING` `1,200,000 VND`, Super Admin đã xác thực lại,  
    When ghi nhận chi trả kèm `reference`,  
    Then `C` → `PAID`, lưu `payout_reference`, `paid_by`, `paid_at`, và ghi AuditLog (FR-AUD-06).
  * **AC2 (Chưa xác thực lại):** Given Super Admin chưa xác thực lại trong `REAUTH_TOKEN_TTL_SEC`,  
    When ghi nhận chi trả,  
    Then hệ thống từ chối với HTTP 403 `REAUTH_REQUIRED`.
  * **AC3 (Đã chi trả):** Given `C` đã `PAID`,  
    When ghi nhận lần nữa,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC4:** Given người gọi không phải Platform Super Admin,  
    When ghi nhận chi trả,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_45_record_compensation_payout`

---

## FR-SLT-46 — Brand Admin xem khoản bồi thường
* **Statement:** Hệ thống phải cho phép Brand Admin xem các khoản bồi thường của thương hiệu mình và trạng thái chi trả.
* **Traces:** BR-005, BR-012 · **Priority:** M
* **API:** `GET /storage-compensations`
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` có khoản bồi thường `PENDING` và `PAID`,  
    When Brand Admin của `B` xem danh sách,  
    Then mỗi khoản hiện chai, sản phẩm, số tiền, gói áp dụng, trạng thái và mã giao dịch nếu đã chi trả.
  * **AC2 (Cô lập dữ liệu):** Given thương hiệu `B2` cũng có khoản bồi thường,  
    When Brand Admin của `B1` xem,  
    Then kết quả không chứa khoản nào của `B2`.
* **Test:** `test_FR_SLT_46_list_brand_compensations`

---

## FR-SLT-47 — Báo cáo doanh thu bán gói
* **Statement:** Hệ thống phải cho phép Platform Super Admin xem doanh thu bán gói thuê và gói bảo quản theo khoảng thời gian, gói, máy và địa điểm.
* **Traces:** BR-009 · **Priority:** M
* **API:** `GET /reports/rental-sales`
* **Acceptance criteria:**
  * **AC1:** Given trong tháng `K` có 3 hóa đơn đã thanh toán tổng `20,700,000 VND` (phí thuê `17,100,000`, phí bảo quản `3,600,000`),  
    When Super Admin xem báo cáo tháng `K`,  
    Then báo cáo hiện tổng `20,700,000 VND`, tách phí thuê, phí bảo quản và phí ân hạn, lọc được theo gói, máy và địa điểm.
  * **AC2:** Given hóa đơn chưa thanh toán hoặc đã `CANCELLED`,  
    When tính báo cáo,  
    Then không tính vào doanh thu.
  * **AC3:** Given người gọi là Brand Admin,  
    When truy cập báo cáo,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE` (FR-RPT-15).
  * **AC4 (Phí ân hạn):** Given phí ân hạn đã phát sinh nhưng mới trừ một phần vào kỳ chi trả,  
    When tính báo cáo,  
    Then chỉ cộng phần đã trừ, theo lúc chốt kỳ (`confirmed_at`) (ADR-0037).
* **Test:** `test_FR_SLT_47_rental_sales_report`, `test_FR_SLT_47_counts_only_deducted_grace_fee`

---

## FR-SLT-48 — Quản lý phiên bản hợp đồng khung
* **Statement:** Hệ thống phải cho phép Platform Super Admin quản lý các phiên bản hợp đồng khung, mỗi thời điểm có đúng một phiên bản hiện hành (ADR-0013).
* **Traces:** BR-008, BR-013, ADR-0013 · **Priority:** M
* **API:** `GET /agreements`, `POST /agreements`, `POST /agreements/{version}/publish`
* **Acceptance criteria:**
  * **AC1 (Tạo bản nháp):** Given Platform Super Admin,  
    When tạo phiên bản hợp đồng khung mới kèm `version`, `title`, `content`,  
    Then hệ thống tự động tính `content_hash` = SHA-256 hex của `content`, lưu bản nháp (`is_current = false`, `published_at` NULL) và ghi AuditLog.
  * **AC2 (Công bố bản hiện hành duy nhất):** Given bản nháp phiên bản `V`, Super Admin đã xác thực lại mật khẩu,  
    When công bố `POST /agreements/{version}/publish`,  
    Then trong một transaction hệ thống đặt `is_current = false` cho bản cũ trước rồi đặt `is_current = true` và `published_at = now()` cho bản mới, đảm bảo duy nhất một bản hiện hành (`uq_agreement_version_current`).
  * **AC3 (Bất biến sau công bố):** Given phiên bản hợp đồng khung đã công bố,  
    When có bất kỳ thao tác UPDATE nào lên nội dung hoặc phiên bản,  
    Then trigger CSDL chặn lại (nội dung hợp đồng là bất biến).
  * **AC4 (Trùng phiên bản):** Given `version` đã tồn tại,  
    When tạo mới với cùng `version`,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC5 (Xác thực lại):** Given Super Admin chưa xác thực lại mật khẩu trong `REAUTH_TOKEN_TTL_SEC`,  
    When công bố hợp đồng,  
    Then hệ thống từ chối với HTTP 403 `REAUTH_REQUIRED`.
  * **AC6 (Nhập từ file Word):** Given Super Admin đang soạn bản nháp,  
    When chọn một file `.docx`,  
    Then trình duyệt đọc file và điền phần chữ vào ô nội dung, giữ số điều và khoản do Word tự đánh; ô đang có nội dung thì hỏi trước khi thay. Bảng, hình, chú thích, thay đổi chưa duyệt và số không đọc được đều hiện cảnh báo. File không gửi lên máy chủ; bản nháp chỉ được lưu khi Super Admin bấm lưu.
* **Test:** `test_FR_SLT_48_single_current_version`, `test_FR_SLT_48_published_content_immutable`, `test_FR_SLT_48_docx_import_keeps_automatic_numbers`, `test_FR_SLT_48_import_docx_fills_draft`

---

## FR-SLT-49 — Đồng ý hợp đồng khung và lưu vết
* **Statement:** Hệ thống phải từ chối tạo phiên thanh toán thuê slot khi thương hiệu chưa đồng ý phiên bản hợp đồng khung hiện hành, và lưu phiên bản, người đồng ý, thời điểm, địa chỉ IP và mã băm nội dung cho mỗi lần đồng ý (ADR-0013).
* **Traces:** BR-008, BR-013, ADR-0013 · **Priority:** M
* **API:** `GET /agreements/current`, `POST /agreements/{version}/accept`
* **Acceptance criteria:**
  * **AC1 (Đồng ý bản hiện hành):** Given Brand Admin của thương hiệu `B`, phiên bản hiện hành là `V` có mã băm `H`,  
    When gửi `POST /agreements/{version}/accept` kèm `contentHash = H`,  
    Then hệ thống ghi nhận vào `agreement_acceptances` một dòng `kind = FRAMEWORK` gồm `brand_id`, `agreement_version_id`, `accepted_by`, `accepted_at`, `ip_address`, `user_agent`, `content_hash` và trả về `201` kèm `AgreementAcceptance` (không trả IP).
  * **AC2 (Lệch mã băm nội dung):** Given gửi `contentHash` không khớp với `content_hash` của bản hiện hành,  
    When gọi đồng ý,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC3 (Chỉ đồng ý bản hiện hành):** Given gọi accept cho một phiên bản không phải là bản hiện hành (`is_current = false`),  
    When gọi đồng ý,  
    Then hệ thống từ chối với HTTP 400 `VALIDATION_ERROR`.
  * **AC4 (Idempotent đồng ý lại):** Given thương hiệu `B` đã đồng ý bản `V`,  
    When Brand Admin gửi lại yêu cầu đồng ý cho bản `V`,  
    Then hệ thống trả về `200` kèm bản ghi đã lưu trước đó mà không tạo thêm dòng mới (`uq_acceptance_framework`; bảng chỉ cho thêm mới).
  * **AC5 (Chặn tạo phiên thanh toán):** Given thương hiệu `B` chưa đồng ý bản hiện hành (hoặc hệ thống chưa có bản nào được công bố),  
    When Brand Admin gọi `POST /rental-checkouts`,  
    Then hệ thống từ chối với HTTP 403 `AGREEMENT_NOT_ACCEPTED`.
  * **AC6 (Công bố bản mới buộc đồng ý lại):** Given hệ thống công bố phiên bản hợp đồng mới,  
    When thương hiệu `B` tạo phiên thanh toán tiếp theo mà chưa đồng ý bản mới,  
    Then hệ thống từ chối với HTTP 403 `AGREEMENT_NOT_ACCEPTED`.
  * **AC7 (Phân quyền):** Given tài khoản mức nền tảng gọi `POST /agreements/{version}/accept`,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
  * **AC8 (Xem lại trên web):** Given Brand Admin đã đăng nhập,  
    When mở mục "Hợp đồng khung" (`/my-agreement`),  
    Then trang hiện toàn văn bản hiện hành, thời điểm công bố và thời điểm thương hiệu đã đồng ý; chưa đồng ý bản hiện hành thì hiện nút mở hộp thoại đồng ý.
* **Test:** `tests/unit/slt.test.ts` — `test_FR_SLT_49_accept_agreement_idempotent`, `test_FR_SLT_49_accept_rejects_non_current_version_or_changed_content`, `test_FR_SLT_49_checkout_rejected_*`; `tests/integration/test_slt_checkout_payment.test.ts` — `test_FR_SLT_49_new_version_requires_reaccept`; `apps/admin-web/src/routes/my-agreement/MyAgreementPage.test.tsx` — `test_FR_SLT_49_brand_reviews_accepted_agreement`, `test_FR_SLT_49_brand_accepts_pending_agreement_from_page`

---

## FR-SLT-50 — Phụ lục điều khoản cho từng phiên thanh toán
* **Statement:** Hệ thống phải sinh phụ lục cho mỗi phiên thanh toán từ ảnh chụp giá của các hóa đơn (slot, gói thuê, gói bảo quản, mức bảo vệ tối đa, phí ân hạn mỗi ngày) và yêu cầu Brand Admin đồng ý phụ lục trước khi thanh toán, lưu vết như FR-SLT-49 (ADR-0013).
* **Traces:** BR-008, BR-013, ADR-0013 · **Priority:** M
* **API:** `GET /rental-checkouts/{id}/annex`, `POST /rental-checkouts/{id}/annex/accept`
* **Acceptance criteria:**
  * **AC1 (Sinh phụ lục xác định):** Given phiên thanh toán `C` gồm các hóa đơn slot đã chụp giá, gói thuê, gói bảo quản và hạn mức,  
    When lấy phụ lục,  
    Then hệ thống sinh nội dung chuẩn hóa có mã băm `contentHash` xác định (cùng dữ liệu luôn cho cùng mã băm).
  * **AC2 (Đồng ý phụ lục trước khi thanh toán):** Given phiên thanh toán `C` chưa được đồng ý phụ lục,  
    When gọi khởi tạo thanh toán `POST /rental-checkouts/{id}/payments`,  
    Then hệ thống từ chối với HTTP 403 `AGREEMENT_NOT_ACCEPTED`.
  * **AC3 (Phiên cũ không có phụ lục):** Given phiên thanh toán tạo trước ADR-0013,  
    When gọi lấy phụ lục,  
    Then hệ thống trả về HTTP 404 `NOT_FOUND`.
* **Test:** `test_FR_SLT_50_generate_checkout_annex`, `test_FR_SLT_50_payment_requires_annex_acceptance`

---

## FR-SLT-51 — Xác nhận OTP khi đồng ý (mức S)
* **Statement:** Hệ thống phải xác nhận việc đồng ý hợp đồng khung và phụ lục bằng mã OTP gửi qua email (ADR-0013).
* **Traces:** BR-008, ADR-0013 · **Priority:** S
* **Ghi chú:** Không làm trong lịch 12 tuần (hoãn sau MVP).

---

## FR-SLT-52 — Quản lý kỳ chi trả doanh thu hàng tháng
* **Statement:** Hệ thống phải quản lý kỳ chi trả doanh thu hằng tháng cho mỗi thương hiệu theo các trạng thái DRAFT (đang cộng dồn), CONFIRMED (khóa số liệu sau khi hết tháng), PAID (đã chuyển khoản) (ADR-0013).
* **Traces:** BR-009, ADR-0013 · **Priority:** M
* **API:** `GET /brand-payouts`
* **Acceptance criteria:**
  * **AC1 (Kỳ tháng giờ Việt Nam):** Given các đơn hàng phát sinh,  
    When gom vào kỳ chi trả,  
    Then kỳ được tính theo tháng dương lịch theo múi giờ Việt Nam (UTC+7, từ 00:00:00 ngày 1 đến 23:59:59 ngày cuối tháng); một đơn thuộc kỳ của tháng chứa `paid_at` quy về `Asia/Ho_Chi_Minh` (cùng mốc với báo cáo RPT). Ví dụ đơn có `paid_at` = 16:30 UTC ngày cuối tháng (23:30 giờ Việt Nam) thuộc tháng đó, 17:00 UTC thuộc tháng sau.
  * **AC2 (Đơn được tính):** Given kỳ chi trả `K`,  
    When tính số liệu,  
    Then chỉ gồm các đơn có `revenue_owner = 'BRAND'` ở trạng thái `DISPENSED` hoặc `FORFEITED` (ADR-0013 §3), không trừ phí cổng hay khoản đã hoàn cho khách.
  * **AC3 (Cộng dồn khi DRAFT):** Given tháng hiện tại chưa kết thúc,  
    When job định kỳ chạy,  
    Then kỳ `DRAFT` của mỗi thương hiệu có đơn được tạo nếu chưa có (một kỳ mỗi thương hiệu mỗi tháng — `uq_brand_payout_period`) và `order_count`, `amount` được tính lại từ đầu theo AC2; chạy lại nhiều lần cho cùng kết quả.
  * **AC4 (Chuyển CONFIRMED khi hết tháng):** Given kỳ `DRAFT` của một tháng đã kết thúc (giờ Việt Nam),  
    When job định kỳ chạy — kể cả lần chạy đầu tiên sau một khoảng dịch vụ tắt,  
    Then hệ thống tính số liệu lần cuối trừ phí ân hạn (FR-REV-08) rồi chuyển kỳ sang `CONFIRMED`, đặt `confirmed_at`, trong cùng một transaction; từ đó `order_count`, `amount`, `grace_fee_amount` không đổi nữa. Nhiều tháng bị lỡ thì chốt lần lượt từ tháng cũ.
  * **AC5 (Cô lập):** Given Brand Admin của thương hiệu `A`,  
    When gọi `GET /brand-payouts` hoặc `GET /brand-payouts/{id}` với kỳ của thương hiệu `B`,  
    Then danh sách chỉ có kỳ của `A`, còn đọc trực tiếp kỳ của `B` bị từ chối `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_SLT_52_monthly_payout_lifecycle`

---

## FR-SLT-53 — Ghi nhận chuyển khoản chi trả doanh thu
* **Statement:** Hệ thống phải cho phép Platform Super Admin chuyển kỳ chi trả sang PAID kèm mã giao dịch chuyển khoản, sau khi xác thực lại, và chỉ khi thương hiệu đã được xác minh pháp nhân và có tài khoản nhận doanh thu; kỳ có số thực nhận bằng 0 chỉ cần xác nhận (ADR-0013, ADR-0037).
* **Traces:** BR-008, BR-009, ADR-0013, ADR-0037 · **Priority:** M
* **API:** `POST /brand-payouts/{id}/pay`
* **Acceptance criteria:**
  * **AC1 (Điều kiện chi trả hợp lệ):** Given kỳ chi trả ở trạng thái `CONFIRMED`, thương hiệu đã được xác minh pháp nhân (`legal_verified_at` không NULL) và có tài khoản nhận tiền, Super Admin đã xác thực lại,  
    When thực hiện chi trả kèm `transferReference`,  
    Then kỳ chi trả chuyển sang `PAID`, lưu `paid_at = now()`, `paid_by`, `transfer_reference` và ghi AuditLog.
  * **AC2 (Chưa xác minh pháp nhân):** Given thương hiệu chưa xác minh pháp nhân (`legal_verified_at` NULL) hoặc chưa có tài khoản nhận doanh thu (`payout_account_ciphertext` NULL),  
    When gọi ghi nhận chi trả,  
    Then hệ thống từ chối với HTTP 409 `BRAND_NOT_VERIFIED`.
  * **AC3 (Chưa xác thực lại):** Given Super Admin chưa xác thực lại,  
    When gọi chi trả,  
    Then hệ thống từ chối với HTTP 403 `REAUTH_REQUIRED`.
  * **AC4 (Kỳ không ở CONFIRMED):** Given kỳ chi trả ở `DRAFT` hoặc đã `PAID`,  
    When gọi ghi nhận chi trả,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE` (mã dùng chung cho "trạng thái không cho phép thao tác", theo `openapi.yaml`).
  * **AC5 (Thực nhận 0 đồng):** Given kỳ `CONFIRMED` có `amount = grace_fee_amount`,  
    When Super Admin xác nhận (không cần mã giao dịch, tài khoản hay xác minh pháp nhân),  
    Then kỳ chuyển `PAID` với `transfer_reference = 'NET_ZERO'`. Kỳ lớn hơn 0 mà thiếu `transferReference` bị từ chối với HTTP 400 `VALIDATION_ERROR`.
* **Test:** `test_FR_SLT_53_payout_requires_legal_verification_and_reauth`, `test_FR_SLT_53_net_zero_needs_no_account`, `test_FR_SLT_53_positive_net_keeps_conditions`

---

## FR-SLT-54 — Khiếu nại số liệu kỳ chi trả
* **Statement:** Hệ thống phải cho phép Brand Admin gửi khiếu nại số liệu trên kỳ chi trả CONFIRMED, và từ chối chuyển kỳ sang PAID khi khiếu nại chưa được Platform Super Admin trả lời (ADR-0013).
* **Traces:** BR-008, BR-009, ADR-0013 · **Priority:** M
* **API:** `POST /brand-payouts/{id}/dispute`, `POST /brand-payouts/{id}/dispute-response`
* **Acceptance criteria:**
  * **AC1 (Gửi khiếu nại):** Given kỳ chi trả `CONFIRMED` của thương hiệu mình, chưa có khiếu nại,  
    When Brand Admin gửi khiếu nại kèm nội dung (`note`),  
    Then hệ thống ghi `dispute_note`, `disputed_at`, `disputed_by` và thông báo cho Super Admin. Mỗi kỳ chỉ một khiếu nại; kỳ `DRAFT`/`PAID` hoặc đã có khiếu nại → HTTP 409 `RENTAL_NOT_ACTIVE`; kỳ của thương hiệu khác → `FORBIDDEN_SCOPE`.
  * **AC2 (Khóa chi trả khi có khiếu nại mở):** Given kỳ chi trả có khiếu nại chưa được trả lời (`disputed_at` có, `dispute_resolved_at` NULL),  
    When Platform Super Admin gọi `POST /brand-payouts/{id}/pay`,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`; CSDL cũng chặn bằng `chk_payout_paid_dispute_resolved`.
  * **AC3 (Trả lời khiếu nại):** Given kỳ có khiếu nại chưa trả lời,  
    When Super Admin gọi `POST /brand-payouts/{id}/dispute-response` kèm `response`,  
    Then hệ thống ghi `dispute_response`, `dispute_resolved_at`, `dispute_resolved_by`, và kỳ được phép chuyển sang `PAID`. Số liệu kỳ không đổi — điều chỉnh (nếu có) xử lý ngoài hệ thống ở mức M. Kỳ không có khiếu nại hoặc đã trả lời → `RENTAL_NOT_ACTIVE`.
* **Test:** `test_FR_SLT_54_dispute_blocks_payout`

---

## FR-SLT-55 — Đổi slot trong cùng máy sau khi mua gói
* **Statement:** Hệ thống phải cho phép Brand Admin đổi hóa đơn đã thanh toán sang một slot trống khác có cùng giá thuê niêm yết, trong `SLOT_SWAP_WINDOW_HOURS` giờ kể từ lúc thanh toán và khi chưa lắp chai đầu tiên, tối đa một lần mỗi hóa đơn, không hoàn tiền và giữ nguyên số hóa đơn, gói thuê, gói bảo quản (ADR-0014).
* **Traces:** BR-011, ADR-0014 · **Priority:** M
* **API:** `POST /slot-rentals/{id}/swap`
* **Acceptance criteria:**
  * **AC1 (Đổi slot hợp lệ):** Given hóa đơn `H` đã thanh toán của thương hiệu `B` trên slot `S1` của máy `M`, trong vòng `SLOT_SWAP_WINDOW_HOURS` giờ kể từ `paid_at`, chưa từng đổi slot (`swap_count = 0`), chưa lắp chai đầu tiên,  
    When Brand Admin chọn đổi sang slot trống `S2` trên cùng máy `M` có cùng giá niêm yết tháng,  
    Then hệ thống chuyển `H` sang `S2`, giải phóng `S1` để cho thuê lại (không đổi trạng thái vận hành `machine_slots.status`, FR-MCH-16), tăng `swap_count = 1`, giữ nguyên số hóa đơn, gói thuê, gói bảo quản và ghi AuditLog.
  * **AC2 (Khác giá thuê hoặc quá thời hạn):** Given slot `S2` có giá thuê khác `S1`, hoặc đã quá `SLOT_SWAP_WINDOW_HOURS` giờ, hoặc đã lắp chai đầu tiên,  
    When gửi yêu cầu đổi slot,  
    Then hệ thống từ chối với HTTP 400 `SLOT_SWAP_NOT_ALLOWED`.
  * **AC3 (Slot đích đã bị giữ):** Given `S2` đã bị phiên thanh toán khác giữ hoặc có hóa đơn,  
    When thực hiện đổi slot đồng thời,  
    Then hệ thống từ chối với HTTP 409 `SLOT_OCCUPIED`.
* **Test:** `test_FR_SLT_55_swap_slot_within_window`

---

## FR-SLT-56 — Giới hạn tổng số slot được giữ chỗ cùng thời điểm
* **Statement:** Hệ thống phải từ chối tạo phiên thanh toán khi tổng số slot chưa thanh toán mà thương hiệu đang giữ chỗ, cộng dồn trên mọi phiên đang mở, vượt `BRAND_MAX_HELD_SLOTS` (ADR-0014).
* **Traces:** BR-011, ADR-0014 · **Priority:** M
* **Acceptance criteria:**
  * **AC1 (Từ chối khi vượt ngưỡng giữ chỗ):** Given thương hiệu `B` đang có các phiên mở với tổng cộng `K` slot chưa thanh toán,  
    When tạo phiên thanh toán mới với `N` slot mà `K + N > BRAND_MAX_HELD_SLOTS`,  
    Then hệ thống từ chối với HTTP 409 `HOLD_LIMIT_REACHED`.
  * **AC2 (Phiên hết hạn hoặc bị hủy được giải phóng):** Given một phiên thanh toán hết hạn giữ chỗ hoặc bị hủy,  
    When tính lại tổng số slot đang giữ của thương hiệu `B`,  
    Then số slot đó được trừ ra, cho phép tạo phiên mới nếu tổng không vượt ngưỡng.
* **Test:** `test_FR_SLT_56_brand_max_held_slots_limit`

---

## FR-SLT-57 — Ghi lần máy ngừng bán
* **Statement:** Hệ thống phải tự ghi mỗi lần máy ngừng bán liên tục dài hơn `OUTAGE_COMPENSATION_MIN_HOURS` giờ, gộp các nguyên nhân nối tiếp hoặc chồng nhau và không tính lúc làm phiếu kiểm tra định kỳ (ADR-0037).
* **Traces:** BR-009, ADR-0037 · **Priority:** M
* **API:** `GET /machine-outages`
* **Acceptance criteria:**
  * **AC1 (Ngừng bán):** Given máy có kết nối khác `ONLINE` hoặc chế độ khác `NORMAL`,
    When job dựng lại từ lịch sử trạng thái,
    Then đó là ngừng bán, cùng luật với kiosk. Phiếu nạp đang mở và thương hiệu bị đình chỉ không tính. Máy có bán lại ở giữa, dù ngắn, là hai lần.
  * **AC2 (Ngưỡng):** Given lần ngừng đúng 24 giờ,
    When job chạy,
    Then không ghi; dài hơn 24 giờ thì ghi `PENDING`, kể cả khi máy còn ngừng (`ended_at` NULL). Máy bán lại thì ghi `ended_at` vào chính bản ghi đó. Chạy lại hoặc chạy song song không tạo trùng.
  * **AC3 (Kiểm tra định kỳ):** Given máy ở `MAINTENANCE` trong lúc làm phiếu `PERIODIC_INSPECTION` (từ `started_at` tới lúc đạt `PASS`; kết quả `FAIL` chưa phải là xong),
    When dựng lần ngừng,
    Then tách đoạn đó ra, kể cả khi máy mất kết nối đúng lúc đó; phần trước và phần sau là hai lần riêng.
  * **AC4 (Mốc bắt đầu tính):** Given lần ngừng bắt đầu trước `machines.outage_tracked_since` (lúc triển khai, hoặc lúc tạo máy),
    When job chạy,
    Then không tính lần đó.
* **Test:** `test_FR_SLT_57_*` trong `tests/unit/outage-timeline.test.ts` và `tests/integration/test_slt_outages.test.ts`

---

## FR-SLT-58 — Duyệt và cộng ngày bù
* **Statement:** Hệ thống phải cho phép Platform Super Admin đồng ý hoặc từ chối bù ngày thuê cho mỗi lần ngừng bán, một lần duy nhất; đồng ý thì cộng số ngày làm tròn lên vào từng hóa đơn bị ảnh hưởng và miễn phí ân hạn của phần được bù (ADR-0037).
* **Traces:** BR-008, BR-009, ADR-0037 · **Priority:** M
* **API:** `GET /machine-outages/{id}`, `POST /machine-outages/{id}/approve`, `POST /machine-outages/{id}/reject`
* **Acceptance criteria:**
  * **AC1 (Hóa đơn được xét):** Given lần ngừng đã kết thúc,
    When xem trước hoặc đồng ý,
    Then chỉ tính hóa đơn `ACTIVE`, `EXPIRING`, `GRACE` có phần giao với `[starts_at, ends_at)` dài hơn ngưỡng; số ngày = làm tròn lên (phần giao / 24 giờ). Phần giao của các hóa đơn `RENEWED` nối trước được cộng vào hóa đơn còn hiệu lực rồi mới so ngưỡng và làm tròn, nên lần ngừng vắt qua lúc gia hạn không bị bù trùng. `DRAFT`, đã kết thúc và đã thanh lý không được bù.
  * **AC2 (Cộng ngày):** Given hóa đơn được bù `d` ngày,
    When đồng ý,
    Then khóa máy rồi hóa đơn theo thứ tự UUID; hóa đơn gia hạn `DRAFT` bị chồng được dời trước và giữ nguyên độ dài; `ends_at` cộng `d × 24 giờ`; trạng thái tính lại theo `RENTAL_EXPIRING_DAYS`.
  * **AC3 (Đang ân hạn):** Given hóa đơn `GRACE`,
    When hạn mới chưa tới, Then về `ACTIVE` hoặc `EXPIRING` và xóa `grace_ends_at`;
    When hạn mới vẫn đã qua, Then giữ `GRACE` và `grace_ends_at` dời `d` ngày. Cả hai trường hợp: khoản phí có `period_start` trước hạn mới được miễn với lý do `COMPENSATED`.
  * **AC4 (Phí đã trừ):** Given một phần phí được miễn đã trừ vào kỳ đã chốt,
    When xem chi tiết,
    Then kỳ đã chốt không đổi và màn hình nêu rõ số đã trừ để Super Admin hoàn ngoài hệ thống.
  * **AC5 (Quyết định một lần):** Given hai người quyết định cùng lúc,
    When cả hai xử lý xong,
    Then một người thành công, người kia nhận 409 `OUTAGE_ALREADY_DECIDED`. Máy còn ngừng thì trả 409 `RENTAL_NOT_ACTIVE`. Đồng ý cần xác thực lại; từ chối bắt buộc có lý do. Ghi AuditLog và báo từng thương hiệu được bù.
  * **AC6 (Quyền):** Given người gọi không phải Platform Super Admin,
    When gọi API,
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`. Brand Admin chỉ thấy ngày bù trên hóa đơn của mình.
* **Test:** `test_FR_SLT_58_*` trong `tests/integration/test_slt_outages.test.ts`

---

## FR-SLT-59 — Báo gỡ máy
* **Statement:** Hệ thống phải cho phép Platform Super Admin báo gỡ máy giữa kỳ thuê, ngừng bán máy vĩnh viễn, chụp số ngày và số tiền còn lại của từng hóa đơn bị ảnh hưởng và báo thương hiệu; trong lúc chờ chọn, hóa đơn không đổi trạng thái theo thời gian và không phát sinh phí (ADR-0037).
* **Traces:** BR-008, BR-009, BR-011, ADR-0037 · **Priority:** M
* **API:** `POST /machines/{id}/decommission`, `GET /rental-relocations`
* **Acceptance criteria:**
  * **AC1 (Ngừng bán vĩnh viễn):** Given Super Admin đã xác thực lại, báo gỡ kèm lý do và ghi chú,
    When thành công,
    Then máy `NORMAL` qua `DRAINING` rồi `MAINTENANCE`, không bao giờ về `NORMAL` và không hủy được. Cho thuê, gia hạn, đổi slot, mở phiếu nạp, gửi yêu cầu bổ sung hay báo gỡ lần nữa trả 409 `MACHINE_DECOMMISSIONED`; vẫn tháo chai được. Máy không còn kiểm tra định kỳ.
  * **AC2 (Máy còn việc dở):** Given máy còn phiên thuê chưa thanh toán, phiếu nạp mở, hoặc lần ngừng bán đã kết thúc mà chưa duyệt,
    When báo gỡ, kể cả khi phiên thuê đang được tạo cùng lúc,
    Then hệ thống từ chối với 409 `MACHINE_BUSY`.
  * **AC3 (Lần ngừng bán đang dở):** Given máy có lần ngừng bán chưa kết thúc,
    When báo gỡ,
    Then bắt buộc gửi `approveOngoingOutage`. Lần ngừng được chốt bằng lúc báo gỡ rồi duyệt hoặc từ chối (lấy ghi chú làm lý do); nếu duyệt thì cộng ngày **trước** khi chụp số ngày còn lại. Không có lần ngừng đang dở mà gửi trường này thì trả 400. Từ lúc báo gỡ không tính ngừng bán nữa.
  * **AC4 (Bản ghi):** Given hóa đơn `DRAFT` đã thanh toán, `ACTIVE`, `EXPIRING` hoặc `GRACE` trên máy, kể cả đã báo không gia hạn,
    When báo gỡ,
    Then mỗi hóa đơn có một bản ghi `PENDING`. Hóa đơn gia hạn `DRAFT` đi cùng hóa đơn trước nó; `LIQUIDATED` theo luồng đóng hiện có.
  * **AC5 (Số ngày và số tiền):** Given hóa đơn đã trả `P = rent_amount + storage_amount`,
    When chụp,
    Then số ngày còn lại làm tròn lên (chưa bắt đầu: cả gói; `GRACE` hoặc quá hạn: 0; chuyển lần trước chưa chạy tiếp: dùng lại số đã chụp) và số tiền = `P × min(số ngày, tổng ngày) / tổng ngày`, làm tròn nửa lên tới đồng, không vượt `P`, với tổng ngày = số ngày lịch của gói + số ngày đã bù. Cộng toàn bộ hóa đơn gia hạn `DRAFT` đã trả. Không hoàn và không bù trừ phí ân hạn.
  * **AC6 (Chờ chọn):** Given bản ghi `PENDING`,
    When thời gian trôi qua mọi mốc,
    Then hóa đơn không đổi trạng thái, không nhắc hạn, không bị thanh lý (kể cả thanh lý tay), không đóng qua phiếu trả hàng; phí ân hạn chỉ gồm khoảng bắt đầu trước lúc báo gỡ.
* **Test:** `test_FR_SLT_59_*` trong `tests/unit/relocation-value.test.ts` và `tests/integration/test_slt_relocations.test.ts`

---

## FR-SLT-60 — Thương hiệu chọn chuyển slot hoặc hoàn tiền
* **Statement:** Hệ thống phải cho phép Brand Admin chọn chuyển sang slot trống cùng giá thuê ở máy khác, hoặc nhận hoàn tiền, trong `RELOCATION_RESPONSE_DAYS` ngày; quá hạn thì tự chọn hoàn tiền và trả hàng tại kho; kỳ thuê đã bắt đầu chạy tiếp khi lắp chai đầu tiên ở slot mới hoặc sau `RENTAL_MAX_STOCKING_DAYS` ngày (ADR-0037).
* **Traces:** BR-009, BR-011, BR-012, ADR-0037 · **Priority:** M
* **API:** `GET /rental-relocations/{id}`, `POST /rental-relocations/{id}/choose`
* **Acceptance criteria:**
  * **AC1 (Slot chọn được):** Given hóa đơn chưa vào `GRACE` và còn ngày thuê,
    When xem chi tiết,
    Then chỉ hiện slot trống ở máy khác đang hoạt động, giá niêm yết bằng giá đã chụp, không kèm thông tin thương hiệu từng thuê. Không còn slot thì chỉ hoàn tiền được.
  * **AC2 (Chuyển slot):** Given chọn slot hợp lệ,
    When gửi,
    Then khóa hai máy rồi hai slot theo UUID, kiểm lại, chuyển hóa đơn và hóa đơn gia hạn sang slot mới; không tính là lượt đổi slot (FR-SLT-55). Hai bên chọn cùng slot thì một bên nhận `SLOT_OCCUPIED`. Đơn cũ giữ nguyên slot cũ; phụ lục vẫn hiện slot lúc ký.
  * **AC3 (Đã bắt đầu):** Given hóa đơn đã bắt đầu và đã chuyển slot,
    When lắp chai đầu tiên, hoặc quá `RENTAL_MAX_STOCKING_DAYS` từ lúc chọn,
    Then `ends_at = resumed_at + remaining_days`, trạng thái tính lại, hóa đơn gia hạn dời theo và giữ độ dài. Trước đó chưa tính thời hạn, chưa nhắc hạn, chưa tính bù ngày.
  * **AC4 (Chưa bắt đầu):** Given hóa đơn `DRAFT`,
    When chuyển slot,
    Then giữ `DRAFT`; hạn chờ lắp chai (FR-SLT-42, FR-INV-33) tính lại từ lúc chọn.
  * **AC5 (Hoàn tiền):** Given chọn hoàn tiền kèm cách nhận hàng (gửi hàng phải có địa chỉ, nền tảng chịu phí),
    When gửi,
    Then hóa đơn và hóa đơn gia hạn chuyển `TERMINATED` kèm lý do, bản ghi `REFUND_PENDING`; giá trị 0 thì `REFUNDED` với mã `NET_ZERO`, người thực hiện là người báo gỡ. Kho lập phiếu trả hàng theo lựa chọn này và hóa đơn giữ `TERMINATED` (FR-EXP-26).
  * **AC6 (Quá hạn):** Given quá `respond_by` và thương hiệu không bị giữ,
    When job chạy,
    Then tự chọn hoàn tiền, nhận tại kho, `decided_by` NULL. Chọn sau khi đã quyết hoặc quá hạn trả 409 `RELOCATION_ALREADY_DECIDED`; chọn đúng lúc job chạy thì chỉ một bên thắng.
  * **AC7 (Gỡ lần hai):** Given máy mới cũng bị gỡ trước khi kỳ thuê chạy tiếp,
    When báo gỡ,
    Then lần chuyển trước được đánh dấu đã thay thế và bản ghi mới dùng lại số ngày đã chụp.
  * **AC8 (Cô lập):** Given người dùng thương hiệu khác hoặc tài khoản nền tảng,
    When xem hoặc chọn thay,
    Then hệ thống từ chối với 403 `FORBIDDEN_SCOPE` (Super Admin chỉ xem). Dữ liệu máy của slot mới chỉ mở từ lúc chuyển; dữ liệu slot cũ chỉ tới lúc chuyển.
* **Test:** `test_FR_SLT_60_*`, `test_FR_EXP_26_return_after_refund` trong `tests/integration/test_slt_relocations.test.ts`

---

## FR-SLT-61 — Ghi nhận hoàn tiền thuê
* **Statement:** Hệ thống phải cho phép Platform Super Admin ghi nhận đã hoàn tiền thuê kèm mã giao dịch, sau khi xác thực lại và cùng điều kiện với chi trả doanh thu, mỗi hóa đơn một lần (ADR-0037).
* **Traces:** BR-008, BR-009, ADR-0037 · **Priority:** M
* **API:** `POST /rental-relocations/{id}/refund`
* **Acceptance criteria:**
  * **AC1:** Given bản ghi `REFUND_PENDING`, thương hiệu đã xác minh pháp nhân và có tài khoản nhận tiền,
    When Super Admin ghi mã giao dịch,
    Then bản ghi chuyển `REFUNDED`, ghi AuditLog và báo Brand Admin.
  * **AC2:** Given chưa xác minh hoặc chưa có tài khoản, Then 409 `BRAND_NOT_VERIFIED`; thương hiệu bị giữ, Then 409 `BRAND_SUSPENDED`; chưa chọn hoàn tiền, Then 409 `RENTAL_NOT_ACTIVE`; ghi lần hai hoặc hai người ghi cùng lúc, Then người sau nhận 409 `RELOCATION_ALREADY_DECIDED`.
* **Test:** `test_FR_SLT_61_refund_conditions`

---

## FR-SLT-62 — Bản đồ và mức quan tâm của slot trống
* **Statement:** Hệ thống phải hiển thị cho Brand Admin các địa điểm còn slot trống trên bản đồ và mức quan tâm của từng slot trống theo ba mức LOW, MEDIUM, HIGH, tính từ số đơn từ trước tới nay của slot so với các slot khác, không hiện số đơn, hạng, sản phẩm hay thương hiệu; chưa đủ dữ liệu hoặc hợp đồng khung hiện hành chưa phải v2.0 thì không hiện mức (ADR-0037).
* **Traces:** BR-011, BR-012, ADR-0037 · **Priority:** M
* **API:** `GET /slots/available` (`locationId`, `latitude`, `longitude`, `interestLevel`)
* **Acceptance criteria:**
  * **AC1 (Số đơn):** Given một slot,
    When tính số đơn,
    Then tính mọi đơn `DISPENSED` và `FORFEITED` đã trả tiền của slot từ trước tới nay, gồm cả đơn của hàng đã thanh lý; không tính đơn hoàn tiền, lỗi hay hết hạn.
  * **AC2 (Chia mức):** Given `N` slot có giá niêm yết, khác `DISABLED`, không thuộc máy đã gỡ và có ít nhất một đơn, gồm cả slot đang thuê, xếp tăng dần theo số đơn,
    When chia mức,
    Then số đơn không quá giá trị ở vị trí `⌈N/3⌉` là `LOW`, không quá giá trị ở vị trí `⌈2N/3⌉` là `MEDIUM`, còn lại là `HIGH`; các slot bằng số đơn luôn cùng mức.
  * **AC3 (Chưa có dữ liệu):** Given slot chưa có đơn, hoặc `N < INTEREST_MIN_RANKED_SLOTS`, hoặc hợp đồng khung hiện hành có số phiên bản chính nhỏ hơn 2,
    When xem slot trống,
    Then `interestLevel` là NULL và màn hình hiện "Chưa có dữ liệu".
  * **AC4 (Cô lập):** Given máy có slot đang thuê của thương hiệu khác,
    When xem danh sách slot trống,
    Then chỉ slot còn trống có mức. Phản hồi không có số đơn, hạng, mốc chia, sản phẩm hay thương hiệu, và không lọc hay sắp xếp được theo mức.
  * **AC5 (Bản đồ):** Given địa điểm có tọa độ (FR-MCH-03),
    When xem trang thuê slot,
    Then bản đồ OpenStreetMap có ghi nguồn hiện địa điểm kèm số slot trống; bấm vào thì mở các máy ở đó. Bản đồ lỗi hoặc địa điểm chưa có tọa độ thì hiện ghi chú, danh sách slot vẫn dùng được.
* **Test:** `test_FR_SLT_62_*` trong `tests/integration/test_slt_interest_level.test.ts`, `tests/unit/interest-level.test.ts`, `SlotMap.test.tsx` và `Rentals.test.tsx` của admin-web

> **Còn phải làm khi chạy với dữ liệu thật:** chỉ tính đơn phát sinh sau khi thương hiệu đồng ý hợp đồng v2.0, hoặc phiên bản mới hơn vẫn giữ điều khoản này. Bản hiện tại tính mọi đơn, chỉ dùng với dữ liệu demo.

## FR-SLT-63 — Lịch sử sản phẩm theo slot
* **Statement:** Hệ thống phải ghi lại từng giai đoạn mỗi hóa đơn bán một sản phẩm trên một slot, gồm sản phẩm, slot, thời điểm bắt đầu và kết thúc, khép giai đoạn khi đổi sản phẩm, đổi slot hoặc hóa đơn kết thúc, và hiển thị từng giai đoạn kèm số lượt xịt và doanh thu của đúng sản phẩm đó (ADR-0062).
* **Traces:** BR-008, BR-009, ADR-0062 · **Priority:** M
* **API:** `GET /slot-rentals/{id}/product-periods` (`listSlotProductPeriods`)
* **Acceptance criteria:**
  * **AC1 (Mở giai đoạn):** Given hóa đơn đã thanh toán của lần thuê đầu, hoặc hóa đơn ở `ACTIVE`, `EXPIRING`, `GRACE`, `LIQUIDATED`,
    When hóa đơn có sản phẩm,
    Then có đúng một dòng `slot_product_periods` đang mở cho hóa đơn đó, ghi sản phẩm, slot và lúc bắt đầu; `uq_slot_product_period_open` chặn dòng mở thứ hai.
  * **AC2 (Đổi sản phẩm):** Given giai đoạn đang mở,
    When Brand Admin gán sản phẩm khác (FR-SLT-28),
    Then trong cùng transaction giai đoạn cũ đóng và giai đoạn mới mở đúng thời điểm đó. Gán lại đúng sản phẩm đang bán thì không đổi gì.
  * **AC3 (Đổi slot):** Given giai đoạn đang mở,
    When hóa đơn chuyển sang slot khác (đổi slot FR-SLT-55, chuyển slot khi gỡ máy FR-SLT-60),
    Then giai đoạn ở slot cũ đóng và giai đoạn mới mở ở slot mới với cùng sản phẩm.
  * **AC4 (Kết thúc và gia hạn):** Given giai đoạn đang mở,
    When hóa đơn chuyển `RENEWED`, `CLOSED` hoặc `TERMINATED`,
    Then giai đoạn đóng. Hóa đơn gia hạn còn `DRAFT` chưa có giai đoạn; nó mở giai đoạn khi chuyển `ACTIVE`, cùng transaction hóa đơn cũ chuyển `RENEWED`.
  * **AC5 (Số liệu):** Given một giai đoạn,
    When xem lịch sử,
    Then số lượt xịt là số đơn `DISPENSED`, doanh thu là tổng tiền đơn `DISPENSED` và `FORFEITED`, chỉ tính đơn của đúng hóa đơn, slot và sản phẩm, tạo trong giai đoạn; các giai đoạn xếp cũ nhất trước.
  * **AC6 (Phạm vi):** Given Brand Admin,
    When xem lịch sử,
    Then chỉ xem được hóa đơn của thương hiệu mình (khác thì `FORBIDDEN_SCOPE`), và chỉ tính đơn có doanh thu thuộc thương hiệu, nên đơn sau thanh lý không vào số liệu (FR-REV-06). Platform Super Admin thấy mọi đơn.
  * **AC7 (Dữ liệu cũ):** Given hóa đơn có trước migration,
    When chạy migration,
    Then các giai đoạn được dựng lại từ nhật ký `slt.slot_rental.product_assigned`; sản phẩm có trước lần ghi nhật ký đầu tiên tính từ `starts_at`.
* **Test:** `test_FR_SLT_63_*` trong `tests/integration/test_slt_product_periods.test.ts` và `Rentals.test.tsx` của admin-web
