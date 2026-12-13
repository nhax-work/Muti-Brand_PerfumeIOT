# FR-EXP — Ân hạn, gia hạn và thanh lý

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A7 · 28 FR  
> Trạng thái AC: **hoàn thành** (bổ sung FR-EXP-23 ÷ 28 theo ADR-0014)  
> Phụ trách: TV3
> Cập nhật: 2026-10-17

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`

---

## FR-EXP-01 — Thông báo hết hạn trước 7 ngày
* **Statement:** Hệ thống phải thông báo cho Brand Admin khi hóa đơn còn 7 ngày là hết hạn, kèm lời mời gia hạn.
* **Traces:** BR-009, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` có `end_date = CurrentDate + 7 ngày` (`RENTAL_EXPIRING_DAYS = 7`) và đang ở trạng thái `ACTIVE`,  
    When job kiểm tra hóa đơn hết hạn hằng ngày thực thi,  
    Then hệ thống gửi thông báo trong ứng dụng và email cho Brand Admin kèm liên kết gia hạn.
  * **AC2 (Ca biên - Ngày không khớp):** Given hóa đơn còn 8 ngày hoặc 6 ngày mới hết hạn,  
    When job hằng ngày thực thi,  
    Then hệ thống không kích hoạt thông báo mốc 7 ngày cho hóa đơn đó.
* **Test:** `test_FR_EXP_01_notify_expiring_7_days`

---

## FR-EXP-02 — Thông báo lần hai trước 3 ngày
* **Statement:** Hệ thống phải thông báo lần hai cho Brand Admin khi hóa đơn còn 3 ngày là hết hạn.
* **Traces:** BR-009, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` có `end_date = CurrentDate + 3 ngày` (`RENTAL_NOTICE_DAYS = 3`) và chưa được gia hạn,  
    When job hằng ngày thực thi,  
    Then hệ thống gửi thông báo nhắc nhở lần 2 cảnh báo về nguy cơ bước vào thời gian ân hạn có tính phí và thanh lý hàng tồn.
  * **AC2:** Given hóa đơn đã được gia hạn (trạng thái `RENEWED`),  
    When đến mốc 3 ngày trước khi hóa đơn cũ kết thúc,  
    Then hệ thống không gửi thông báo cảnh báo này.
* **Test:** `test_FR_EXP_02_notify_expiring_3_days`

---

## FR-EXP-03 — Gộp thông báo các hóa đơn hết hạn cùng ngày
* **Statement:** Hệ thống phải gộp các hóa đơn của cùng một thương hiệu hết hạn trong cùng ngày thành một thông báo duy nhất liệt kê đầy đủ các slot.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` có 3 hóa đơn trên 3 slot khác nhau cùng hết hạn vào ngày `D`,  
    When job gửi thông báo mốc 7 ngày hoặc 3 ngày chạy,  
    Then Brand Admin của thương hiệu `B` chỉ nhận đúng 1 thông báo tổng hợp liệt kê rõ ràng danh sách cả 3 slot.
  * **AC2:** Given thương hiệu `B1` và `B2` đều có hóa đơn hết hạn vào ngày `D`,  
    When job chạy,  
    Then hệ thống sinh 2 thông báo tách biệt gửi riêng cho từng thương hiệu, không để lộ thông tin của nhau.
* **Test:** `test_FR_EXP_03_consolidate_expiring_notifications`

---

## FR-EXP-04 — Ghi AuditLog khi gửi thông báo hết hạn
* **Statement:** Hệ thống phải ghi nhật ký kiểm toán cho mỗi lần gửi thông báo hết hạn, kèm thời điểm và người nhận.
* **Traces:** BR-008, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given thông báo hết hạn được gửi thành công cho Brand Admin `U`,  
    When tiến trình gửi hoàn tất,  
    Then một bản ghi AuditLog được tạo với hành động `EXPIRY_NOTICE_SENT`, lưu `recipient_id = U.id`, `rental_id`, timestamp chính xác.
  * **AC2 (Gửi lỗi):** Given việc gửi thông báo gặp lỗi ngoại lệ,  
    When xảy ra lỗi,  
    Then hệ thống ghi AuditLog với trạng thái `FAILED` kèm nội dung lỗi để phục vụ theo dõi vận hành.
* **Test:** `test_FR_EXP_04_audit_expiry_notification`

---

## FR-EXP-05 — Chuyển trạng thái EXPIRING ở mốc 7 ngày
* **Statement:** Hệ thống phải chuyển hóa đơn sang trạng thái EXPIRING khi còn 7 ngày là hết hạn.
* **Traces:** BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` đang ở trạng thái `ACTIVE` có `end_date <= CurrentDate + 7 ngày`,  
    When job kiểm tra trạng thái quét định kỳ,  
    Then trạng thái hóa đơn `H` tự động chuyển sang `EXPIRING`.
  * **AC2:** Given hóa đơn ở trạng thái `EXPIRING`,  
    When khách hàng trải nghiệm mua xịt trên slot của hóa đơn `H`,  
    Then slot vẫn cho phép tạo đơn và bán hàng bình thường (`revenue_owner = 'BRAND'`).
* **Test:** `test_FR_EXP_05_transition_to_expiring`

---

## FR-EXP-06 — Chuyển sang GRACE khi đến ngày hết hạn mà chưa gia hạn
* **Statement:** Hệ thống phải chuyển hóa đơn sang trạng thái GRACE khi đến ngày hết hạn mà chưa có hóa đơn gia hạn và thương hiệu chưa báo không gia hạn (FR-EXP-23).
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` ở trạng thái `EXPIRING` có `end_date < CurrentDate` và chưa có hóa đơn gia hạn nối tiếp,  
    When job chạy lúc 00:00:00 ngày tiếp theo,  
    Then trạng thái hóa đơn `H` chuyển sang `GRACE`.
  * **AC2:** Given hóa đơn `H` đã được gia hạn trước đó (trạng thái `RENEWED`),  
    When đến ngày hết hạn của `H`,  
    Then `H` không chuyển sang `GRACE` mà kích hoạt hóa đơn mới sang `ACTIVE`.
* **Test:** `test_FR_EXP_06_transition_to_grace`

---

## FR-EXP-07 — Cấu hình ngày kết thúc ân hạn cho từng hóa đơn
* **Statement:** Hệ thống phải đặt ngày kết thúc ân hạn mặc định bằng ngày hết hạn cộng `GRACE_PERIOD_DEFAULT_DAYS` ngày khi hóa đơn vào GRACE, và cho phép Platform Super Admin sửa ngày đó cho từng hóa đơn (ADR-0014).
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given người dùng là Platform Super Admin, hóa đơn `H` đang ở trạng thái `GRACE`,  
    When cập nhật ngày `grace_period_end_date` với giá trị hợp lệ (`grace_period_end_date >= CurrentDate`),  
    Then hệ thống lưu ngày kết thúc ân hạn mới và ghi AuditLog.
  * **AC2 (Ca biên - Ngày trong quá khứ):** Given đặt `grace_period_end_date < CurrentDate`,  
    When gửi yêu cầu cập nhật,  
    Then hệ thống từ chối với HTTP 400.
  * **AC3:** Given người dùng là Brand Admin,  
    When gửi yêu cầu thay đổi `grace_period_end_date`,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_EXP_07_set_grace_period_end_date`

---

## FR-EXP-08 — Tiếp tục nhận đơn hàng trong thời gian ân hạn
* **Statement:** Hệ thống phải cho phép slot tiếp tục tiếp nhận đơn hàng trong thời gian ân hạn.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` có hóa đơn ở trạng thái `GRACE`, máy `ONLINE`, slot `AVAILABLE`,  
    When khách hàng chọn slot `S` trên kiosk và bấm thanh toán,  
    Then hệ thống cho phép tạo đơn hàng thành công.
  * **AC2:** Given slot `S` có hóa đơn ở trạng thái `GRACE`,  
    When Kiosk tải danh mục sản phẩm,  
    Then sản phẩm của slot `S` vẫn hiển thị ở trạng thái sẵn sàng phục vụ.
* **Test:** `test_FR_EXP_08_slot_accepts_orders_during_grace`

---

## FR-EXP-09 — Doanh thu trong thời gian ân hạn thuộc về thương hiệu
* **Statement:** Hệ thống phải ghi nhận doanh thu phát sinh trong thời gian ân hạn thuộc về thương hiệu.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` có hóa đơn `H` ở trạng thái `GRACE` của thương hiệu `B`,  
    When đơn hàng `O` được tạo trên slot `S` trong thời gian ân hạn này,  
    Then thuộc tính `revenue_owner` của đơn hàng được gán chính xác là `'BRAND'`, và `brand_id = B.id`.
  * **AC2:** When đơn hàng `O` hoàn tất thanh toán thành công,  
    Then doanh thu từ đơn hàng `O` được tính vào tổng doanh thu bán hàng của thương hiệu `B`.
* **Test:** `test_FR_EXP_09_grace_revenue_belongs_to_brand`

---

## FR-EXP-10 — Ghi phí lưu kho trong thời gian ân hạn
* **Statement:** Hệ thống phải ghi một khoản phí lưu kho cố định cho mỗi 24 giờ ân hạn của hóa đơn, theo mức đã chụp trên hóa đơn và không phụ thuộc số chai (ADR-0037).
* **Traces:** BR-013, ADR-0037 · **Priority:** S
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `GRACE` có `grace_fee_per_day = 20,000 VND`, `ends_at = E`,
    When job chạy lúc `E + 49 giờ`,
    Then có đúng ba khoản `20,000 VND` với `period_start` là `E`, `E + 24 giờ`, `E + 48 giờ`; chạy lại hoặc chạy song song không thêm khoản nào.
  * **AC2 (Đủ 7 khoản):** Given ân hạn 7 ngày và job bị lỡ cả kỳ,
    When hóa đơn chuyển `LIQUIDATED` (job hoặc thanh lý tay) hay `RENEWED`,
    Then các khoảng đã bắt đầu được ghi bù **trước** khi đổi trạng thái; chỉ ghi khoảng có `period_start < grace_ends_at`, nên thanh lý sau đủ 7 ngày có đúng 7 khoản.
  * **AC3 (Không phụ thuộc chai):** Given slot không còn chai,
    When khoảng mới bắt đầu,
    Then phí vẫn được ghi. Mức `0 VND` cũng ghi một dòng.
  * **AC4 (Không phát sinh):** Given hóa đơn có `grace_fee_per_day` NULL (trước ADR-0037) hoặc đã báo không gia hạn,
    When job chạy,
    Then không ghi phí.
  * **AC5 (Đang bị giữ):** Given thương hiệu bị giữ từ `T` (FR-BND-11),
    When ghi khoảng có `period_start ≥ T`, kể cả ghi bù lúc gỡ đình chỉ,
    Then khoản đó được miễn ngay với lý do `SUSPENDED`.
* **Test:** `test_FR_EXP_10_*` trong `tests/integration/test_exp_grace_fees.test.ts`

---

## FR-EXP-11 — Hiển thị phí ân hạn cho Brand Admin
* **Statement:** Hệ thống phải hiển thị cho Brand Admin số phí ân hạn đã phát sinh, đã trừ, còn phải trừ và ngày kết thúc ân hạn.
* **Traces:** BR-013 · **Priority:** S
* **API:** `GET /slot-rentals/{id}/invoice`
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn có ba khoản `20,000 VND`, đã trừ `30,000 VND`, và một khoản được miễn chưa trừ lần nào,
    When Brand Admin của hóa đơn xem chi tiết,
    Then thấy mức phí mỗi ngày, 3 ngày, đã phát sinh `60,000`, đã trừ `30,000`, còn phải trừ `30,000` và `grace_ends_at`.
  * **AC2 (Cô lập dữ liệu BR-012):** Given hóa đơn của thương hiệu khác,
    When Brand Admin đọc,
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_EXP_11_display_grace_fee_to_brand_admin`

---

## FR-EXP-12 — Thu phí ân hạn khi gia hạn
* **Statement:** Hệ thống phải cộng phí ân hạn còn nợ vào hóa đơn gia hạn và không trừ lại khoản đã thu vào kỳ chi trả doanh thu (ADR-0058).
* **Traces:** BR-009, BR-013, ADR-0037 · **Priority:** S
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` đang `GRACE` đã phát sinh phí,
    When Brand Admin tạo hóa đơn gia hạn `H2`,
    Then `H2.grace_fee_amount` là phần chưa miễn, chưa thu, chưa trừ tại lúc tạo checkout; tổng gồm thuê + bảo quản + phí còn nợ. `grace_fee_per_day` là mức hiện hành của slot; số tiền hóa đơn H không đổi.
  * **AC2:** Given `H2` được thanh toán lúc `t`,
    When `H` chuyển `RENEWED`,
    Then các khoảng bắt đầu tới `t` được ghi, sau đó không phát sinh thêm; phần đã thu qua gia hạn không trừ lại. Phí phát sinh sau lúc chốt QR vẫn ghi riêng và có thể trừ qua chi trả (FR-REV-08).
  * **AC3:** Given QR gia hạn còn hạn giữ một phần phí, When job chốt chi trả, Then không phân bổ phần đang giữ. QR hủy/hết hạn giải phóng phần giữ. Webhook kiểm lại và không nhận QR cũ nếu phần phí đã được thu/miễn ở nơi khác.
* **Test:** `test_FR_EXP_12_renewal_includes_grace_fee`, `test_FR_EXP_13_*` và các ca ADR-0058 trong `test_exp_grace_expiry.test.ts`.

---

## FR-EXP-13 — Chuyển sang RENEWED và dừng tính phí khi gia hạn thành công
* **Statement:** Hệ thống phải chuyển hóa đơn sang trạng thái RENEWED và dừng tính phí ân hạn khi thương hiệu gia hạn thành công, tức là khi hóa đơn gia hạn đã thanh toán bắt đầu hiệu lực.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` đang ở trạng thái `GRACE` (đang tích lũy phí ân hạn) và Brand Admin đã tạo hóa đơn gia hạn `H2`,  
    When thanh toán của `H2` được xác nhận (FR-SLT-38),  
    Then trong cùng transaction `H2` → `ACTIVE`, `H` → `RENEWED`, việc tính phí ân hạn dừng lại ngay tại thời điểm đó (FR-SLT-12 AC3).
  * **AC1b (Gia hạn trước khi hết hạn):** Given `H` đang `EXPIRING` và `H2` đã thanh toán,  
    When tới `H.ends_at`,  
    Then `H` → `RENEWED` và `H2` → `ACTIVE` trong cùng transaction; `H` không bao giờ vào `GRACE` (FR-SLT-12 AC2).
  * **AC1c (Chưa thanh toán gia hạn):** Given `H2` đã được tạo nhưng chưa thanh toán,  
    When tiến trình tính phí lưu kho chạy,  
    Then `H` vẫn ở `GRACE` và vẫn tích lũy phí ân hạn.
  * **AC2:** Given hóa đơn `H` đã chuyển `RENEWED`,  
    When tiến trình tính phí lưu kho chạy vào các ngày kế tiếp,  
    Then không cộng thêm bất kỳ khoản phí ân hạn nào cho hóa đơn `H`.
* **Test:** `test_FR_EXP_13_transition_to_renewed_stops_grace_fee`

---

## FR-EXP-14 — Chuyển sang LIQUIDATED khi hết hạn ân hạn
* **Statement:** Hệ thống phải chuyển hóa đơn sang trạng thái LIQUIDATED khi hết thời gian ân hạn mà chưa gia hạn.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` đang ở `GRACE` có `CurrentDate > grace_period_end_date` và chưa có hóa đơn gia hạn,  
    When job quét hằng ngày thực thi,  
    Then hóa đơn `H` tự động chuyển sang trạng thái `LIQUIDATED`.
  * **AC2:** Given hóa đơn `H` đã chuyển sang `RENEWED` trước khi hết ân hạn,  
    When đến sau ngày `grace_period_end_date`,  
    Then hóa đơn `H` giữ nguyên `RENEWED`, không chuyển sang `LIQUIDATED`.
  * **AC3 (Chờ duyệt bù ngày):** Given `H` quá hạn ân hạn nhưng còn lần ngừng bán `PENDING` có thể cộng ngày cho nó, kể cả qua hóa đơn `RENEWED` nối trước (FR-SLT-58),  
    When job chạy,  
    Then bỏ qua `H`; phí vẫn ghi tới `grace_ends_at`. Lần ngừng bị từ chối thì job xử lý tiếp như thường (ADR-0037).
* **Test:** `test_FR_EXP_14_transition_to_liquidated_on_grace_expiry`, `test_FR_EXP_14_waits_for_outage_decision`, `test_FR_EXP_14_unrelated_outage_does_not_block`, `test_FR_EXP_14_waits_for_previous_rental_outage`

---

## FR-EXP-15 — Chuyển quyền sở hữu chai tồn sang nền tảng
* **Statement:** Hệ thống phải chuyển quyền sở hữu toàn bộ chai còn tồn của thương hiệu tại slot đó sang nền tảng khi hóa đơn chuyển sang LIQUIDATED.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` trên slot `S` chuyển sang `LIQUIDATED`, các chai nước hoa đang lắp trên slot `S` và chai dự phòng tại slot `S` có `owner = 'BRAND'`,  
    When sự kiện LIQUIDATED hoàn tất cập nhật,  
    Then toàn bộ các chai này được đổi thuộc tính `owner = 'PLATFORM'`, trạng thái chai chuyển thành `LIQUIDATED`.
  * **AC2 (Bảo vệ tài sản các slot khác):** Given các chai nước hoa khác của thương hiệu đang nằm ở các slot khác hoặc trong kho tổng chưa gán cho slot `S`,  
    When slot `S` bị thanh lý,  
    Then quyền sở hữu các chai đó vẫn giữ nguyên `'BRAND'`, không bị ảnh hưởng.
  * **AC3 (Chai đã chiết, ADR-0038 mục 5.5):** Given chai gốc của hóa đơn đã chiết sang chai nền tảng (`DECANTED`, 0 ml),  
    When hóa đơn chuyển `LIQUIDATED`,  
    Then chai đó giữ nguyên; thanh lý áp cho cả chai gốc chưa chiết và chai nền tảng.
* **Test:** `test_FR_EXP_15_transfer_bottle_ownership_to_platform`, `test_FR_EXP_15_skips_decanted_bottle`

---

## FR-EXP-16 — Lưu lịch sử thanh lý cho từng chai nước hoa
* **Statement:** Hệ thống phải ghi nhận thời điểm thanh lý và hóa đơn nguồn cho mỗi chai bị thanh lý.
* **Traces:** BR-008, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given chai `B` bị thanh lý khi hóa đơn `H` chuyển sang `LIQUIDATED`,  
    When thực hiện chuyển đổi quyền sở hữu,  
    Then bản ghi chai `B` lưu `liquidated_at = CurrentTimestamp` và `source_rental_id = H.id`.
  * **AC2:** Given truy vấn kiểm toán chai `B`,  
    When xem chi tiết lịch sử chai,  
    Then hệ thống thể hiện rõ nguồn gốc thương hiệu ban đầu, hóa đơn chuyển giao và ngày thanh lý.
* **Test:** `test_FR_EXP_16_record_liquidation_audit_trail`

---

## FR-EXP-17 — Slot tiếp tục bán hàng tồn sau khi thanh lý
* **Statement:** Hệ thống phải cho phép slot tiếp tục tiếp nhận đơn hàng sau khi thanh lý, bán hàng tồn thuộc sở hữu nền tảng.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` có hóa đơn ở trạng thái `LIQUIDATED`, chai nước hoa trong slot còn dung lượng (> 0), máy ONLINE, slot AVAILABLE,  
    When khách hàng tạo đơn và thanh toán trên slot `S`,  
    Then đơn hàng được chấp nhận xử lý, hệ thống kích hoạt lệnh xịt như bình thường.
  * **AC2 (Ca biên - Chai đã cạn):** Given slot `S` có hóa đơn `LIQUIDATED` nhưng chai nước hoa đã `EMPTY`,  
    When khách hàng chọn slot `S`,  
    Then hệ thống báo slot không khả dụng (`SLOT_UNAVAILABLE`).
* **Test:** `test_FR_EXP_17_slot_operates_during_liquidation`

---

## FR-EXP-18 — Đặt giá lượt xịt cho slot đang bán hàng thanh lý
* **Statement:** Hệ thống phải cho phép Platform Super Admin đặt giá lượt xịt cho slot đang bán hàng thanh lý.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn trên slot `S` đang ở trạng thái `LIQUIDATED`, Platform Super Admin đặt giá mới `P_liq > 0` cho slot `S`,  
    When gửi yêu cầu cập nhật,  
    Then hệ thống cập nhật giá mới cho slot `S` và ghi AuditLog.
  * **AC2:** Given Brand Admin của thương hiệu cũ cố gắng đổi giá trên slot `S` đang `LIQUIDATED`,  
    When gửi yêu cầu,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_EXP_18_platform_admin_sets_liquidation_price`

---

## FR-EXP-19 — Thông báo thanh lý cho Brand Admin
* **Statement:** Hệ thống phải thông báo cho Brand Admin khi hàng tồn của họ bị thanh lý, kèm danh sách chai và lượng còn lại ước tính (ml, ADR-0019).
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn `H` chuyển sang trạng thái `LIQUIDATED`,  
    When tiến trình thanh lý hoàn tất,  
    Then hệ thống tự động gửi thông báo đến Brand Admin sở hữu hóa đơn, kèm danh sách chi tiết các mã chai, tên sản phẩm và lượng còn lại ước tính `current_estimated_ml` tại thời điểm thanh lý.
  * **AC2:** Given thông báo được gửi,  
    When kiểm tra AuditLog,  
    Then ghi nhận hành động `LIQUIDATION_NOTICE_SENT` kèm danh sách chai chi tiết.
* **Test:** `test_FR_EXP_19_notify_brand_admin_on_liquidation`

---

## FR-EXP-20 — Chấm dứt quyền truy cập dữ liệu sau thanh lý
* **Statement:** Hệ thống phải chấm dứt quyền truy cập của thương hiệu tới dữ liệu giao dịch phát sinh sau thời điểm thanh lý trên slot đó.
* **Traces:** BR-012, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given slot `S` bị thanh lý lúc `T_liq`, đơn hàng `O1` phát sinh trước `T_liq`, đơn hàng `O2` phát sinh sau `T_liq`,  
    When Brand Admin của thương hiệu cũ truy vấn danh sách đơn hàng hoặc báo cáo của slot `S`,  
    Then kết quả chỉ trả về `O1`, hoàn toàn không xuất hiện `O2`.
  * **AC2:** Given Brand Admin gọi trực tiếp API chi tiết đơn hàng `O2` bằng ID,  
    When gửi request,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_EXP_20_revoke_brand_access_to_post_liquidation_orders`

---

## FR-EXP-21 — Ghi AuditLog cho toàn bộ vòng đời ân hạn và thanh lý
* **Statement:** Hệ thống phải ghi nhật ký kiểm toán cho mọi sự kiện chuyển sang ân hạn, gia hạn, thanh lý và đóng hóa đơn.
* **Traces:** BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given hóa đơn chuyển trạng thái sang `GRACE`, `RENEWED`, `LIQUIDATED` hoặc `CLOSED` (bằng scheduler tự động hoặc qua API của Admin),  
    When sự kiện chuyển trạng thái diễn ra,  
    Then hệ thống tự động tạo bản ghi mới vào bảng `AuditLog` ghi nhận `actor_id`, `action`, `entity_type = 'SlotRental'`, `entity_id`, `before_state`, `after_state` và timestamp.
  * **AC2:** Given bảng `AuditLog`,  
    When có thao tác UPDATE hoặc DELETE bất kỳ,  
    Then CSDL chặn lại (nguyên tắc append-only).
* **Test:** `test_FR_EXP_21_audit_all_expiry_lifecycle_events`

---

## FR-EXP-22 — Xử lý độc lập giữa các hóa đơn của cùng thương hiệu
* **Statement:** Hệ thống phải áp dụng quy trình ân hạn và thanh lý độc lập cho từng hóa đơn, kể cả khi cùng thương hiệu có nhiều slot trên cùng máy.
* **Traces:** BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given thương hiệu `B` thuê slot 1 (hóa đơn `H1` hết hạn hôm nay) và slot 2 (hóa đơn `H2` còn hạn 30 ngày) trên cùng máy `M`,  
    When `H1` chuyển sang `GRACE` hoặc `LIQUIDATED`,  
    Then `H2` vẫn duy trì trạng thái `ACTIVE` bình thường, không bị áp dụng ân hạn hay thanh lý.
  * **AC2:** Given `H1` bị thanh lý chuyển quyền sở hữu chai ở slot 1 sang PLATFORM,  
    When kiểm tra tài sản ở slot 2,  
    Then chai ở slot 2 vẫn giữ nguyên quyền sở hữu của thương hiệu `B`.
* **Test:** `test_FR_EXP_22_independent_contract_expiry_lifecycle`

---

## FR-EXP-23 — Báo không gia hạn trước ngày hết hạn
* **Statement:** Hệ thống phải cho phép Brand Admin báo không gia hạn hóa đơn bất cứ lúc nào trước ngày hết hạn, kèm cách nhận hàng trả về: tự đến kho lấy, hoặc nền tảng gửi về địa chỉ thương hiệu và thương hiệu chịu phí vận chuyển (ADR-0014).
* **Traces:** BR-013, ADR-0014 · **Priority:** M
* **API:** `POST /slot-rentals/{id}/non-renewal`
* **Acceptance criteria:**
  * **AC1 (Báo không gia hạn trước hạn):** Given Brand Admin của thương hiệu sở hữu hóa đơn `H` đang ở trạng thái `ACTIVE` hoặc `EXPIRING`,  
    When gửi yêu cầu báo không gia hạn kèm hình thức nhận hàng `returnMethod` (`WAREHOUSE_PICKUP` hoặc `SHIP_TO_BRAND`),  
    Then hệ thống ghi nhận `non_renewal_requested_at = now()`, hình thức nhận hàng và ghi AuditLog.
  * **AC2 (Hóa đơn đã hết hạn hoặc đang ân hạn):** Given hóa đơn `H` đã chuyển sang `GRACE`, `LIQUIDATED` hoặc `CLOSED` hoặc đã quá hạn `ends_at`,  
    When gọi báo không gia hạn,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE` (chỉ được báo trước mốc `ends_at`).
  * **AC3 (Phân quyền):** Given người gọi không phải Brand Admin của thương hiệu sở hữu hóa đơn,  
    When gọi báo không gia hạn,  
    Then hệ thống từ chối với HTTP 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_EXP_23_request_non_renewal`

---

## FR-EXP-24 — Rút lại việc báo không gia hạn trước ngày hết hạn
* **Statement:** Hệ thống phải cho phép Brand Admin rút lại việc báo không gia hạn trước ngày hết hạn (ADR-0014).
* **Traces:** BR-013, ADR-0014 · **Priority:** M
* **API:** `DELETE /slot-rentals/{id}/non-renewal`
* **Acceptance criteria:**
  * **AC1 (Rút lại hợp lệ):** Given hóa đơn `H` đã báo không gia hạn nhưng chưa đến ngày hết hạn `ends_at`,  
    When Brand Admin gửi yêu cầu rút lại việc báo không gia hạn,  
    Then hệ thống xóa thông tin báo không gia hạn (`non_renewal_requested_at = null`), cho phép gia hạn bình thường và ghi AuditLog.
  * **AC2 (Đã quá hạn hết hạn):** Given hóa đơn `H` đã qua mốc `ends_at`,  
    When gửi yêu cầu rút lại việc báo không gia hạn,  
    Then hệ thống từ chối với HTTP 409 `RENTAL_NOT_ACTIVE`.
* **Test:** `test_FR_EXP_24_cancel_non_renewal_request`

---

## FR-EXP-25 — Không vào GRACE và không tính phí ân hạn khi đã báo không gia hạn
* **Statement:** Hệ thống phải giữ hóa đơn đã báo không gia hạn ở ACTIVE hoặc EXPIRING tại ngày hết hạn, không chuyển sang GRACE và không tính phí ân hạn; slot tiếp tục bán tới khi Inventory Staff tháo chai, doanh thu tới lúc đó thuộc thương hiệu (ADR-0014).
* **Traces:** BR-009, BR-013, ADR-0014 · **Priority:** M
* **Acceptance criteria:**
  * **AC1 (Không chuyển sang GRACE):** Given hóa đơn `H` đã báo không gia hạn,  
    When đến ngày hết hạn `ends_at`,  
    Then job quét hết hạn không chuyển `H` sang `GRACE`, không tính phí ân hạn và không tạo khoản phí lưu kho.
  * **AC2 (Tiếp tục bán và quy kết doanh thu):** Given slot của hóa đơn `H` vẫn còn chai nước hoa và hoạt động bình thường,  
    When khách mua lượt xịt tại máy sau ngày `ends_at`,  
    Then đơn hàng vẫn thành công và doanh thu thuộc về thương hiệu (`revenue_owner = 'BRAND'`) cho tới khi Inventory Staff thực hiện tháo chai.
* **Test:** `test_FR_EXP_25_no_grace_transition_for_non_renewal`

---

## FR-EXP-26 — Lập phiếu trả hàng khi tháo chai
* **Statement:** Hệ thống phải lập phiếu trả hàng khi Inventory Staff tháo chai của hóa đơn đã báo không gia hạn, ghi lượng còn lại ước tính của từng chai, chuyển chai sang RETURNED_TO_BRAND, chuyển hóa đơn sang CLOSED và thông báo cho Brand Admin kèm danh sách chai (ADR-0014, ADR-0019).
* **Traces:** BR-005, BR-013, ADR-0014 · **Priority:** M
* **Acceptance criteria:**
  * **AC1 (Tháo chai và lập phiếu trả hàng):** Given hóa đơn `H` đã báo không gia hạn,  
    When Inventory Staff thực hiện tháo chai tại máy hoặc kho,  
    Then hệ thống tự động tạo bản ghi `bottle_returns` ghi nhận danh sách chai, lượng còn lại ước tính `current_estimated_ml` của từng chai (không nhập tay, không cân — ADR-0019), chuyển trạng thái các chai liên quan sang `RETURNED_TO_BRAND`, chuyển hóa đơn `H` sang `CLOSED`.
  * **AC2 (Thông báo cho thương hiệu):** Given phiếu trả hàng vừa được lập,  
    When hoàn tất giao dịch trong CSDL,  
    Then hệ thống gửi thông báo cho Brand Admin kèm danh sách chai, lượng còn lại ước tính và địa điểm kho hàng sẵn sàng để nhận.
  * **AC3 (Gỡ máy):** Given hóa đơn `TERMINATED` có bản ghi gỡ máy `REFUND_PENDING` hoặc `REFUNDED` (FR-SLT-60),  
    When Inventory Staff lập phiếu,  
    Then phiếu dùng cách nhận và địa chỉ thương hiệu đã chọn, hóa đơn giữ `TERMINATED`. Bản ghi gỡ máy còn `PENDING` thì chưa lập phiếu được (409 `RENTAL_NOT_ACTIVE`). Gửi hàng thì nền tảng chịu phí (ADR-0037).
  * **AC4 (Hai loại chai, ADR-0038 mục 5.5):** Given hàng còn của thương hiệu gồm chai gốc chưa chiết và chai nền tảng,  
    When lập phiếu,  
    Then phiếu nhận cả hai loại (chai nền tảng giao kèm hàng, không tính tiền vỏ); chai gốc đã chiết (`DECANTED`) không còn hàng nên bị từ chối với `VALIDATION_ERROR`.
* **Test:** `test_FR_EXP_26_create_bottle_return_record`, `test_FR_EXP_26_return_after_refund`, `test_FR_EXP_26_return_waits_for_choice`, `test_FR_EXP_26_rejects_decanted_bottle`

---

## FR-EXP-27 — Ghi nhận bàn giao hàng trả về
* **Statement:** Hệ thống phải cho phép Inventory Staff ghi nhận bàn giao hàng trả về gồm người nhận, thời điểm và mã vận đơn nếu gửi (ADR-0014).
* **Traces:** BR-008, BR-013, ADR-0014 · **Priority:** M
* **API:** `POST /bottle-returns/{id}/handover`
* **Acceptance criteria:**
  * **AC1 (Bàn giao trực tiếp tại kho):** Given phiếu trả hàng `R` đang ở trạng thái `READY_FOR_PICKUP`,  
    When Inventory Staff ghi nhận bàn giao cho người đại diện thương hiệu đến lấy trực tiếp kèm tên người nhận và ảnh/chứng từ bàn giao,  
    Then hệ thống chuyển trạng thái phiếu sang `COMPLETED`, lưu `handed_over_at = now()`, `handed_over_by` và ghi AuditLog.
  * **AC2 (Gửi qua đơn vị vận chuyển):** Given phiếu trả hàng `R` theo hình thức gửi hàng,  
    When Inventory Staff nhập mã vận đơn (`tracking_code`) và đơn vị vận chuyển,  
    Then hệ thống cập nhật mã vận đơn, thời điểm gửi và thông báo mã vận đơn cho Brand Admin.
* **Test:** `test_FR_EXP_27_record_return_handover`

---

## FR-EXP-28 — Chuyển quyền sở hữu khi quá hạn nhận hàng trả về
* **Statement:** Hệ thống phải chuyển quyền sở hữu hàng trả về sang nền tảng như thanh lý (FR-EXP-15, 16) khi quá `RETURN_PICKUP_MAX_DAYS` ngày kể từ lúc hàng sẵn sàng mà thương hiệu chưa nhận, và thông báo cho Brand Admin 3 ngày trước hạn đó (ADR-0014).
* **Traces:** BR-013, ADR-0014 · **Priority:** M
* **Acceptance criteria:**
  * **AC1 (Cảnh báo trước 3 ngày):** Given phiếu trả hàng `R` sẵn sàng từ ngày `T`,  
    When đến mốc `T + RETURN_PICKUP_MAX_DAYS - 3 ngày`,  
    Then hệ thống tự động gửi thông báo khẩn cấp và email nhắc Brand Admin nhận hàng trước thời hạn thanh lý.
  * **AC2 (Chuyển quyền sở hữu sang nền tảng):** Given quá `RETURN_PICKUP_MAX_DAYS` ngày kể từ lúc hàng sẵn sàng mà thương hiệu không đến nhận hoặc không xác nhận nhận hàng,  
    When job quét hết hạn thực thi,  
    Then quyền sở hữu các chai trong phiếu trả hàng chuyển sang nền tảng (`owner = 'PLATFORM'`), phiếu chuyển sang `LIQUIDATED` và ghi AuditLog.
* **Test:** `test_FR_EXP_28_forfeit_unclaimed_returns`

---

## FR-EXP-29 — Ảnh đóng gói hàng trả
* **Statement:** Hệ thống phải yêu cầu ít nhất một ảnh đóng gói trước khi bàn giao phiếu trả hàng gửi qua vận chuyển, và không cho sửa ảnh sau khi bàn giao (ADR-0037).
* **Traces:** BR-008, BR-013, ADR-0037 · **Priority:** M
* **API:** `POST /bottle-returns/{id}/packing-photos`
* **Acceptance criteria:**
  * **AC1:** Given phiếu `SHIP_TO_BRAND` chưa có ảnh, When bàn giao, Then 409 `RETURN_PACKING_PHOTO_REQUIRED`. Phiếu nhận tại kho không cần ảnh và không nhận ảnh.
  * **AC2:** Given tệp ảnh, When tải lên, Then kiểm, nén và giới hạn như ảnh gửi hàng (`SHIPMENT_PHOTO_*`); ảnh trùng không lưu lần hai; tải song song không vượt số ảnh tối đa. Phiếu đã bàn giao trả `RENTAL_NOT_ACTIVE`.
  * **AC3:** Given thương hiệu khác, When xem phiếu hay ảnh, Then 403 `FORBIDDEN_SCOPE`.
* **Test:** `test_FR_EXP_29_*` trong `tests/integration/test_exp_return_damage.test.ts`

---

## FR-EXP-30 — Xác nhận đã nhận hàng gửi trả
* **Statement:** Hệ thống phải cho phép Brand Admin xác nhận đã nhận hàng gửi trả, và tự ghi đã nhận đúng `RETURN_AUTO_RECEIVE_DAYS` ngày sau khi bàn giao nếu chưa xác nhận (ADR-0037).
* **Traces:** BR-008, BR-013, ADR-0037 · **Priority:** M
* **API:** `POST /bottle-returns/{id}/receive`
* **Acceptance criteria:**
  * **AC1:** Given phiếu đã gửi hàng, When Brand Admin của phiếu xác nhận, Then ghi `received_at`, `received_by`; xác nhận lần hai trả `RENTAL_NOT_ACTIVE`. Tài khoản khác bị từ chối.
  * **AC2:** Given chưa xác nhận sau `RETURN_AUTO_RECEIVE_DAYS` ngày, When job chạy, kể cả chạy trễ, Then `received_at` bằng đúng mốc đó, `received_by` NULL, và báo Brand Admin hạn báo hỏng. Thời điểm bàn giao không được ở tương lai.
  * **AC3:** Given phiếu bàn giao trước khi triển khai (không có ảnh đóng gói), Then không áp dụng xác nhận hay báo hỏng. Thất lạc khi vận chuyển xử lý ngoài luồng này.
* **Test:** `test_FR_EXP_30_*` trong `tests/integration/test_exp_return_damage.test.ts`

---

## FR-EXP-31 — Báo và duyệt chai hỏng khi vận chuyển
* **Statement:** Hệ thống phải cho phép Brand Admin báo chai hỏng khi vận chuyển trong `RETURN_DAMAGE_REPORT_HOURS` giờ kể từ lúc nhận hàng, mỗi chai một lần; Platform Super Admin không phải người bàn giao duyệt hoặc từ chối, và duyệt thì tính bồi thường theo gói của hóa đơn trên phiếu (ADR-0037).
* **Traces:** BR-008, BR-013, ADR-0037 · **Priority:** M
* **API:** `GET`, `POST /bottle-returns/{id}/damage-reports`, `POST /bottle-return-damage-reports/{id}/approve`, `/reject`
* **Acceptance criteria:**
  * **AC1 (Thời hạn):** Given chưa nhận hàng, When báo, Then `RENTAL_NOT_ACTIVE`; quá hạn, Then `RETURN_DAMAGE_WINDOW_CLOSED`; đúng mốc cuối vẫn nhận.
  * **AC2 (Dữ liệu):** Given link không phải `https`, dài quá 2048 ký tự sau khi chuẩn hóa, hoặc chứa thông tin đăng nhập, Then 400. Máy chủ không tải link; web mở bằng `rel="noopener noreferrer"`. Chai không thuộc phiếu bị từ chối theo FR-AUTH-08. Báo trùng một chai trả 400, kể cả khi gửi cùng lúc.
  * **AC3 (Duyệt):** Given Super Admin đã xác thực lại và không phải người bàn giao, When duyệt, Then trong một transaction chai chuyển `DAMAGED` và khoản bồi thường được tạo theo gói của hóa đơn trên phiếu và hạn mức còn lại, đúng một khoản. Hạn dùng của chai xét ở lúc thương hiệu báo. Ghi chai hỏng theo cách thường vẫn từ chối chai đã bàn giao.
  * **AC4 (Không được đền):** Given chai đã hết hạn lúc báo, hóa đơn không có gói bảo quản, sản phẩm chưa có giá bán lẻ hoặc hết hạn mức, When duyệt, Then báo cáo vẫn `APPROVED` và hiện lý do.
  * **AC5 (Từ chối):** When từ chối, Then bắt buộc có lý do và chai không đổi. Quyết định lần hai, kể cả hai người cùng lúc, trả `RETURN_DAMAGE_ALREADY_DECIDED`.
  * **AC6 (Đang bị giữ):** Given thương hiệu bị giữ, Then vẫn duyệt được, nhưng chi khoản bồi thường trả `BRAND_SUSPENDED`.
* **Test:** `test_FR_EXP_31_*`, `test_FR_BND_11_approve_allowed_payout_blocked` trong `tests/integration/test_exp_return_damage.test.ts`, `tests/unit/return-evidence-url.test.ts`
