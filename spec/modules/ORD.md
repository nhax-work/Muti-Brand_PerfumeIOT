# FR-ORD — Đơn hàng và thanh toán

> Nguồn: `docs/FR_NFR_SCENTSTATION.md` mục A11 · 43 FR  
> Trạng thái AC: **hoàn thành** (FR-ORD-10, 17, 19 sửa và FR-ORD-24÷27 thêm ngày 2026-09-29 theo ADR-0007; FR-ORD-20 viết lại, FR-ORD-28÷32 thêm ngày 2026-10-13 theo ADR-0012; FR-ORD-19 soát lại, FR-ORD-33÷35 thêm ngày 2026-10-17 theo ADR-0015 — dừng bán an toàn; FR-ORD-29 sửa, FR-ORD-36÷37 thêm ngày 2026-11-17 theo ADR-0031 — khách theo dõi phiếu khiếu nại; FR-ORD-38÷39 thêm cùng ngày theo ADR-0032 — bằng chứng camera; FR-ORD-43 thêm ngày 2026-12-18 theo ADR-0062 mục 4 — khách xác nhận sẵn sàng)  
> Phụ trách: TV1 / Tài  

Đọc kèm: `spec/glossary.md`, `spec/errors.md`, `spec/constraints.md`

---

## FR-ORD-01 — Hiển thị sản phẩm khả dụng trên Kiosk
* **Statement:** Hệ thống phải hiển thị trên kiosk sản phẩm của tất cả slot đang khả dụng trên máy, kèm tên thương hiệu tương ứng.
* **Traces:** BR-001, BR-011 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given máy `M` đang ONLINE, có 4 slot: slot 1 (Thương hiệu A, Nước hoa X, AVAILABLE), slot 2 (Thương hiệu B, Nước hoa Y, AVAILABLE), slot 3 (UNAVAILABLE), slot 4 (chưa gắn chai),  
    When màn hình Kiosk tải danh mục sản phẩm,  
    Then Kiosk chỉ hiển thị sản phẩm của slot 1 và slot 2 kèm logo/tên thương hiệu A và B tương ứng.
  * **AC2:** Given slot 3 đang `UNAVAILABLE` (hết nước hoa hoặc bảo trì),  
    When khách xem Kiosk,  
    Then slot 3 không thể được bấm chọn để thanh toán (hiển thị mờ hoặc có nhãn "Tạm hết").
  * **AC3 (Slot đang thuê bị tạm ngừng, ADR-0065 mục 9):** Given slot có hóa đơn thuê gắn sản phẩm chưa xóa nhưng không bán được (rút chai, bảo trì, chưa hiệu chuẩn, chưa lắp chai),  
    When kiosk tải danh mục,  
    Then mục của slot có `available = false` nhưng vẫn kèm thương hiệu, sản phẩm và giá; kiosk hiện thẻ mờ nhãn "Tạm ngừng", không bấm được, và tạo đơn trên slot đó trả `SLOT_UNAVAILABLE`. Slot không có thương hiệu thuê thì không kèm thương hiệu hay sản phẩm.
* **Test:** `test_FR_ORD_01_kiosk_display_available_products`, `test_FR_ORD_01_suspended_rented_slot_keeps_info_and_is_disabled`

---

## FR-ORD-02 — Hiển thị thông tin chi tiết sản phẩm khi chọn slot
* **Statement:** Hệ thống phải hiển thị tên, mô tả, hình ảnh, tầng hương và giá của sản phẩm khi khách chọn một slot.
* **Traces:** BR-001 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given khách hàng chạm chọn một slot khả dụng trên Kiosk,  
    When màn hình chi tiết mở ra,  
    Then hiển thị đầy đủ: tên nước hoa, hình ảnh chất lượng cao, mô tả mùi hương, các nốt hương (hương đầu, hương giữa, hương cuối), và giá tiền một lượt xịt (VND).
  * **AC2 (Hiệu năng):** Given khách thao tác chạm trên Kiosk,  
    When đo thời gian phản hồi,  
    Then màn hình chi tiết hiển thị trong vòng `<= 500ms` (`KIOSK_SELECT_RESPONSE_MAX_MS = 500`).
* **Test:** `test_FR_ORD_02_kiosk_display_product_details`

---

## FR-ORD-03 — Lọc danh mục Kiosk theo thương hiệu
* **Statement:** Hệ thống phải cho phép khách lọc danh mục trên kiosk theo thương hiệu.
* **Traces:** BR-001 · **Priority:** S
* **Acceptance criteria:**
  * **AC1:** Given máy `M` có các slot của nhiều thương hiệu khác nhau,  
    When khách hàng chạm vào tên/logo của Thương hiệu A trong thanh lọc,  
    Then màn hình Kiosk chỉ lọc và hiển thị các slot thuộc Thương hiệu A.
  * **AC2:** When khách chọn lại "Tất cả",  
    Then Kiosk hiển thị lại đầy đủ sản phẩm của toàn bộ các thương hiệu trên máy.
* **Test:** `test_FR_ORD_03_kiosk_filter_by_brand`

---

## FR-ORD-04 — Điều kiện tiên quyết để tạo đơn hàng
* **Statement:** Hệ thống phải chỉ cho phép tạo đơn khi máy ở trạng thái ONLINE và slot được chọn ở trạng thái AVAILABLE.
* **Traces:** BR-001, BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given máy `M` đang ở trạng thái kết nối `ONLINE`, chế độ `NORMAL`, và slot `S` ở trạng thái `AVAILABLE`,  
    When khách hàng bấm xác nhận tạo đơn trải nghiệm,  
    Then hệ thống tạo đơn hàng thành công và chuyển sang `PENDING_PAYMENT`.
  * **AC2 (Máy mất kết nối):** Given máy `M` đang ở trạng thái `OFFLINE` hoặc `UNSTABLE`,  
    When gửi yêu cầu tạo đơn,  
    Then hệ thống từ chối với HTTP 409 `MACHINE_OFFLINE`.
  * **AC3 (Máy bảo trì):** Given máy `M` đang ở chế độ `MAINTENANCE` hoặc `DISABLED`,  
    When gửi yêu cầu tạo đơn,  
    Then hệ thống từ chối với HTTP 409 `MACHINE_IN_MAINTENANCE`.
  * **AC4 (Slot không sẵn sàng):** Given slot `S` đang ở trạng thái `UNAVAILABLE`,  
    When gửi yêu cầu tạo đơn,  
    Then hệ thống từ chối với HTTP 409 `SLOT_UNAVAILABLE`.
* **Test:** `test_FR_ORD_04_validate_machine_and_slot_prerequisites`

---

## FR-ORD-05 — Chụp nhanh (Snapshot) dữ liệu vào đơn hàng
* **Statement:** Hệ thống phải lưu định danh máy, slot, hóa đơn thuê, thương hiệu, sản phẩm, giá, loại tiền và chủ sở hữu doanh thu vào đơn hàng tại thời điểm tạo đơn.
* **Traces:** BR-002, BR-008, BR-013 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given yêu cầu tạo đơn hàng hợp lệ,  
    When bản ghi `Order` được tạo,  
    Then hệ thống snapshot lưu trữ cố định: `machine_id`, `slot_id`, `slot_rental_id`, `brand_id`, `product_id`, `price`, `currency` (mặc định `'VND'`), và `revenue_owner` (`'BRAND'` hoặc `'PLATFORM'`).
  * **AC2:** Given thiếu bất kỳ trường nào trong danh sách trên,  
    When thực thi INSERT,  
    Then CSDL từ chối do vi phạm ràng buộc toàn vẹn dữ liệu.
* **Test:** `test_FR_ORD_05_snapshot_order_metadata`

---

## FR-ORD-06 — Bất biến giá của đơn hàng
* **Statement:** Hệ thống phải giữ nguyên giá đã lưu trong đơn hàng kể cả khi giá slot thay đổi sau đó.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng `O` đã tạo với giá `25,000 VND` trên slot `S`,  
    When Brand Admin cập nhật giá của slot `S` lên `30,000 VND`,  
    Then số tiền cần thanh toán trong đơn hàng `O` vẫn giữ nguyên là `25,000 VND`.
  * **AC2:** When đơn hàng `O` được thanh toán,  
    Then hệ thống đối soát theo đúng giá trị `25,000 VND` đã snapshot.
* **Test:** `test_FR_ORD_06_order_price_immutability`

---

## FR-ORD-07 — Sinh mã tham chiếu đơn hàng duy nhất
* **Statement:** Hệ thống phải sinh cho mỗi đơn hàng một mã tham chiếu duy nhất trên toàn hệ thống.
* **Traces:** BR-002, BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** When tạo đơn hàng mới,  
    Then hệ thống tự động sinh thuộc tính `order_code` duy nhất trên toàn hệ thống (định dạng `ORD-YYYYMMDD-XXXXXX`).
  * **AC2 (Đồng thời - Concurrency):** Given nhiều yêu cầu tạo đơn đến đồng thời trong cùng một thời điểm,  
    Then các mã `order_code` được sinh ra là duy nhất và không bị xung đột nhờ ràng buộc UNIQUE trong CSDL.
* **Test:** `test_FR_ORD_07_generate_unique_order_code`

---

## FR-ORD-08 — Sinh mã QR thanh toán
* **Statement:** Hệ thống phải sinh mã QR thanh toán tương ứng với mã tham chiếu của đơn hàng.
* **Traces:** BR-001 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng `O` có mã tham chiếu `order_code` và số tiền `price`,  
    When đơn hàng chuyển sang `PENDING_PAYMENT`,  
    Then hệ thống gọi API cổng thanh toán tạo payload mã QR thanh toán động chứa chính xác mã tham chiếu và số tiền của `O`.
  * **AC2:** When Kiosk nhận được payload,  
    Then Kiosk hiển thị mã QR rõ nét kèm số tiền và đồng hồ đếm ngược thời gian thanh toán.
* **Test:** `test_FR_ORD_08_generate_payment_qr`

---

## FR-ORD-09 — Thời hạn thanh toán của đơn hàng (TTL)
* **Statement:** Hệ thống phải gán cho mỗi đơn hàng một thời hạn thanh toán mặc định 5 phút, có thể cấu hình.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given cấu hình `ORDER_PAYMENT_TTL_SEC = 300` (5 phút),  
    When đơn hàng `O` được tạo tại thời điểm `t0`,  
    Then thời hạn hết hạn thanh toán của đơn hàng được gán là `expires_at = t0 + 300 giây`.
  * **AC2:** Given giá trị `ORDER_PAYMENT_TTL_SEC` được điều chỉnh trong file cấu hình thành `180` giây,  
    When tạo đơn hàng mới tiếp theo,  
    Then đơn hàng mới nhận thời hạn thanh toán là `t0 + 180 giây`.
* **Test:** `test_FR_ORD_09_order_payment_ttl`

---

## FR-ORD-10 — Quản lý vòng đời trạng thái đơn hàng
* **Statement:** Hệ thống phải quản lý trạng thái đơn hàng theo tập: CREATED, PENDING_PAYMENT, PAID, DISPENSE_REQUESTED, DISPENSED, FAILED, EXPIRED, REFUND_PENDING, REFUNDED, FORFEITED.
* **Traces:** BR-002, BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng ở `PENDING_PAYMENT`, khi thanh toán thành công, chuyển sang `PAID`.
  * **AC2:** Given đơn hàng ở `PAID` và máy không còn lệnh xịt khách hàng nào đang hiệu lực, khi gửi lệnh xịt qua MQTT đến thiết bị, chuyển sang `DISPENSE_REQUESTED`. Nếu máy đang bận, đơn giữ `PAID` cho tới khi lệnh trước kết thúc (FR-DSP-26).
  * **AC3:** Given đơn hàng ở `DISPENSE_REQUESTED`, khi thiết bị trả kết quả xịt thành công, chuyển sang `DISPENSED`.
  * **AC4:** Given đơn hàng ở `DISPENSE_REQUESTED`, khi thiết bị báo lỗi hoặc timeout không phản hồi, chuyển sang `FAILED` và cắm cờ kiểm tra thủ công / chuyển `REFUND_PENDING`.
  * **AC5 (Khách không bấm nút):** Given đơn hàng ở `DISPENSE_REQUESTED`, khi thiết bị từ chối với mã `PRESS_TIMEOUT` và đủ căn cứ MQTT ổn định theo ADR-0068, chuyển sang `FORFEITED` (FR-ORD-27) — không cắm cờ kiểm tra thủ công.
* **Test:** `test_FR_ORD_10_order_status_lifecycle`

---

## FR-ORD-11 — Cập nhật trạng thái thanh toán lên Kiosk trong vòng 3 giây
* **Statement:** Hệ thống phải hiển thị trạng thái thanh toán trên kiosk và cập nhật trong vòng 3 giây kể từ khi trạng thái thay đổi.
* **Traces:** BR-001 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng đang hiển thị mã QR trên Kiosk,  
    When backend tiếp nhận thanh toán thành công và chuyển trạng thái đơn hàng sang `PAID` tại thời điểm `t`,  
    Then màn hình Kiosk cập nhật giao diện sang trạng thái "Đã thanh toán thành công" trước thời điểm `t + 3 giây` (`ORDER_STATUS_POLL_MAX_SEC = 3`).
  * **AC2:** Given kết nối thời gian thực (WebSocket hoặc Polling 1s),  
    When backend phát sự kiện thay đổi trạng thái,  
    Then màn hình Kiosk chuyển tiếp mượt mà sang bước hướng dẫn đặt tay/que thử để chuẩn bị nhận lượt xịt.
* **Test:** `test_FR_ORD_11_kiosk_payment_status_latency`

---

## FR-ORD-12 — Tiếp nhận webhook thanh toán từ nhà cung cấp
* **Statement:** Hệ thống phải tiếp nhận thông báo kết quả thanh toán từ nhà cung cấp qua webhook.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given cổng thanh toán gửi HTTP POST request đến endpoint webhook `POST /api/v1/webhooks/payments/{provider}` (`openapi.yaml`, `handlePaymentWebhook`),  
    When request có payload JSON hợp lệ,  
    Then hệ thống tiếp nhận payload, kích hoạt quy trình xử lý và phản hồi HTTP 200/204 cho cổng thanh toán.
  * **AC2:** Given request gửi đến endpoint webhook bị lỗi định dạng hoặc không thể phân giải JSON,  
    When tiếp nhận,  
    Then hệ thống phản hồi HTTP 400 và ghi log cảnh báo.
* **Test:** `test_FR_ORD_12_receive_payment_webhook`

---

## FR-ORD-13 — Xác minh chữ ký số của webhook
* **Statement:** Hệ thống phải xác minh chữ ký của mỗi webhook trước khi xử lý và từ chối webhook có chữ ký không hợp lệ.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given webhook gửi kèm chữ ký số HMAC-SHA256 trong header/body khớp với chữ ký backend tính toán từ webhook secret key,  
    When backend kiểm tra chữ ký,  
    Then chữ ký được xác nhận hợp lệ và tiếp tục tiến trình xử lý đơn hàng.
  * **AC2 (Chữ ký giả mạo/không hợp lệ):** Given webhook có chữ ký bị sai lệch, thiếu chữ ký hoặc giả mạo,  
    When backend kiểm tra chữ ký,  
    Then hệ thống từ chối ngay lập tức với HTTP 401 `INVALID_WEBHOOK_SIGNATURE`, hủy xử lý và ghi AuditLog cảnh báo bảo mật.
* **Test:** `test_FR_ORD_13_verify_webhook_signature`

---

## FR-ORD-14 — Xác minh khớp mã tham chiếu, số tiền và loại tiền
* **Statement:** Hệ thống phải xác minh mã tham chiếu, số tiền và loại tiền trong webhook khớp với đơn hàng tương ứng.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given webhook có `order_code = "ORD-001"`, `amount = 25000`, `currency = "VND"`, khớp hoàn toàn với đơn hàng trong CSDL,  
    When đối soát thông tin,  
    Then hệ thống xác nhận dữ liệu chính xác và cho phép chuyển đơn hàng sang `PAID`.
  * **AC2 (Sai lệch số tiền):** Given webhook có `amount = 20000` nhưng đơn hàng yêu cầu `25000`,  
    When đối soát thông tin,  
    Then hệ thống từ chối cập nhật `PAID`, trả về HTTP 400 `AMOUNT_MISMATCH`, và đánh dấu đơn hàng cần kiểm tra thủ công.
  * **AC3 (Không tìm thấy đơn hàng — sửa theo ADR-0016):** Given webhook có chữ ký hợp lệ nhưng mã tham chiếu không khớp payment nào (ví dụ giao dịch mẫu PayOS gửi lúc xác nhận URL webhook),  
    When xử lý,  
    Then hệ thống trả HTTP 200 với `result = UNKNOWN_REFERENCE`, không thay đổi dữ liệu nghiệp vụ, và vẫn ghi `payment_events` để đối soát (FR-ORD-23).
* **Test:** `test_FR_ORD_14_verify_webhook_amount_and_reference`

---

## FR-ORD-15 — Xử lý Webhook Idempotent (Chống xử lý lặp)
* **Statement:** Hệ thống phải bảo đảm mỗi webhook chỉ được xử lý đúng một lần, kể cả khi nhà cung cấp gửi lại nhiều lần.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng `O` đang ở trạng thái `PENDING_PAYMENT`,  
    When webhook thanh toán hợp lệ đến lần đầu tiên,  
    Then đơn hàng chuyển sang `PAID` và kích hoạt tạo lệnh xịt.
  * **AC2 (Gửi lặp - Idempotent):** Given cổng thanh toán gửi lại đúng webhook đó lần thứ 2 (cùng transaction_id hoặc order_code),  
    When backend tiếp nhận,  
    Then hệ thống nhận diện giao dịch đã được xử lý trước đó, không thực hiện trừ kho hay tạo thêm lệnh xịt lần thứ hai, và trả về HTTP 200 với mã `WEBHOOK_ALREADY_PROCESSED`.
  * **AC3 (Đồng thời - Race Condition):** Given hai webhook trùng lặp gửi đến hệ thống cùng một thời điểm,  
    Then nhờ cơ chế khóa hoặc unique transaction constraint, đúng một luồng xử lý chuyển trạng thái đơn hàng, luồng còn lại nhận kết quả `WEBHOOK_ALREADY_PROCESSED`.
* **Test:** `test_FR_ORD_15_webhook_idempotent`

---

## FR-ORD-16 — Hết hạn đơn hàng khi quá thời hạn thanh toán
* **Statement:** Hệ thống phải chuyển đơn hàng sang trạng thái EXPIRED khi quá thời hạn thanh toán mà chưa nhận được xác nhận.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng `O` đang `PENDING_PAYMENT` có `expires_at < CurrentTimestamp` và chưa có xác nhận thanh toán,  
    When job quét quá hạn chạy hoặc khi Kiosk kiểm tra trạng thái đơn,  
    Then đơn hàng `O` chuyển sang trạng thái `EXPIRED`.
  * **AC2:** Given đơn hàng đã chuyển `EXPIRED`,  
    When Kiosk hiển thị,  
    Then Kiosk đóng mã QR và hiển thị thông báo "Đơn hàng đã hết hạn thanh toán, vui lòng thực hiện lại".
  * **AC3 (Ca biên - Webhook đến muộn sau khi EXPIRED):** Given đơn hàng đã chuyển sang `EXPIRED` nhưng sau đó webhook thanh toán thành công mới đến,  
    When webhook được tiếp nhận,  
    Then hệ thống không kích hoạt xịt tự động mà chuyển đơn hàng sang `REFUND_PENDING` / cắm cờ kiểm tra thủ công để hoàn tiền cho khách.
* **Test:** `test_FR_ORD_16_order_expiration_timeout`

---

## FR-ORD-17 — Từ chối tạo lệnh xịt từ đơn hàng không hợp lệ
* **Statement:** Hệ thống phải từ chối tạo lệnh xịt từ đơn hàng ở trạng thái FAILED, EXPIRED, REFUNDED hoặc FORFEITED.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng `O` đang ở trạng thái `FAILED`, `EXPIRED`, `REFUNDED` hoặc `FORFEITED`,  
    When có bất kỳ yêu cầu nào cố gắng tạo lệnh xịt cho đơn hàng `O`,  
    Then hệ thống từ chối ngay lập tức và không phát sinh bất kỳ lệnh xịt nào trên MQTT.
  * **AC2 (Chống xịt trùng):** Given đơn hàng `O` đã ở trạng thái `DISPENSED` (đã xịt thành công),  
    When nhận yêu cầu tạo lệnh xịt lần nữa,  
    Then hệ thống từ chối tuyệt đối (bảo đảm BR-002: 0 trường hợp xịt trùng).
* **Test:** `test_FR_ORD_17_reject_dispense_for_invalid_order_status`

---

## FR-ORD-18 — Lưu vết toàn bộ lịch sử chuyển trạng thái đơn hàng
* **Statement:** Hệ thống phải lưu toàn bộ lịch sử chuyển trạng thái của đơn hàng kèm thời điểm và nguyên nhân.
* **Traces:** BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng `O` trải qua các trạng thái từ `CREATED -> PENDING_PAYMENT -> PAID -> DISPENSE_REQUESTED -> DISPENSED`,  
    When truy vấn bảng `OrderStatusHistory`,  
    Then tồn tại chính xác 5 bản ghi lưu vết tương ứng, mỗi bản ghi ghi nhận: `order_id`, `from_status`, `to_status`, `reason`, và `created_at`.
  * **AC2:** Given đơn hàng chuyển sang `FAILED` do lỗi thiết bị hoặc timeout,  
    When ghi vết lịch sử,  
    Then cột `reason` bắt buộc phải lưu mã lỗi cụ thể (ví dụ: `ACTUATOR_FAULT`, `HARD_TIMEOUT`, `DOOR_OPEN`).
* **Test:** `test_FR_ORD_18_order_status_history_trail`

---

## FR-ORD-19 — Đánh dấu đơn hàng cần kiểm tra thủ công khi xịt thất bại
* **Statement:** Hệ thống phải đánh dấu đơn hàng cần kiểm tra thủ công khi thanh toán thành công nhưng lượt xịt thất bại, không xác định, bị thiết bị từ chối (kể cả trước khi đèn sáng) hoặc chờ lượt quá hạn (FR-ORD-34); trừ trường hợp khách không bấm nút trong thời gian chờ và trường hợp thiết bị từ chối một bản sao lệnh (`CMD_DUPLICATE`) (ADR-0011, ADR-0015).
* **Traces:** BR-002, BR-006 · **Priority:** M
* **Acceptance criteria:**
  * **AC1 (Lỗi thiết bị hoặc timeout phản hồi):** Given đơn hàng `O` đã thanh toán (`PAID`), lệnh xịt được gửi đi nhưng thiết bị báo lỗi (`FAILED`) hoặc quá `DISPENSE_ACK_TIMEOUT_SEC` không có ACK hoặc quá cửa sổ bấm cộng `DISPENSE_RESULT_TIMEOUT_SEC` không có kết quả (`UNKNOWN`),
    When hệ thống xử lý kết quả,  
    Then đơn hàng `O` chuyển sang trạng thái `FAILED`, được đánh dấu cờ `needs_manual_review = TRUE` (hoặc chuyển `REFUND_PENDING`), và sinh cảnh báo Alert gửi đến Operations Staff.
  * **AC2 (Tuyệt đối không tự xịt lại):** Given đơn hàng rơi vào trạng thái xịt thất bại hoặc không xác định,  
    When hệ thống xử lý,  
    Then tuyệt đối không tự động sinh lệnh xịt thứ hai (bảo đảm an toàn theo BR-002).
  * **AC3 (Khách không bấm nút):** Given thiết bị từ chối lệnh với mã `PRESS_TIMEOUT`,  
    When hệ thống xử lý kết quả,  
    Then chỉ khi đủ căn cứ MQTT ổn định theo ADR-0068, đơn chuyển `FORFEITED` và **không** được đánh dấu `needs_manual_review`; có gián đoạn hoặc lệnh UNKNOWN thì giữ kiểm tra thủ công.
  * **AC4 (Từ chối lúc bấm vì lý do an toàn):** Given đèn đã sáng, khách bấm nút nhưng cửa đang mở (`DOOR_OPEN`) hoặc lỗi phần cứng phát sinh,  
    When thiết bị từ chối,  
    Then đơn chuyển `FAILED` và được đánh dấu `needs_manual_review = TRUE` — khách không có lỗi.
  * **AC5 (Từ chối trước ACK / trước khi đèn sáng - ADR-0015):** Given lệnh xịt gửi xuống nhưng thiết bị từ chối ngay trước khi sáng đèn (do cửa mở, máy vào `DRAINING`, lỗi cảm biến hoặc kẹt cơ cấu),  
    When thiết bị gửi phản hồi từ chối lệnh,  
    Then đơn hàng chuyển ngay sang `FAILED`, đánh dấu `needs_manual_review = TRUE` và tạo Alert để nhân viên vận hành xử lý.
  * **AC6 (Bỏ qua từ chối bản sao lệnh CMD_DUPLICATE - ADR-0011):** Given thiết bị từ chối một bản tin lệnh với mã lỗi `CMD_DUPLICATE` (do gửi lại bản tin MQTT trùng lặp),  
    When hệ thống nhận phản hồi,  
    Then hệ thống bỏ qua bản tin này, **không** khép lệnh xịt gốc, **không** thay đổi trạng thái đơn hàng sang thất bại và **không** đánh dấu `needs_manual_review`.
  * **AC7 (Chờ lượt quá hạn - FR-ORD-34):** Given đơn hàng `PAID` nhưng chờ lượt quá `PAID_QUEUE_MAX_SEC` mà chưa thể tạo lệnh xịt,  
    When job timeout quét xử lý,  
    Then đơn hàng chuyển `FAILED` với mã `QUEUE_TIMEOUT` và được đánh dấu `needs_manual_review = TRUE`.
* **Test:** `test_FR_ORD_19_flag_order_for_manual_review_on_dispense_failure`

---

## FR-ORD-20 — Ghi nhận hoàn tiền thủ công qua phiếu khiếu nại
* **Statement:** Hệ thống phải cho phép Operations Staff được phân công cho phiếu khiếu nại ghi nhận đã hoàn tiền thủ công kèm mã giao dịch chuyển khoản, hoặc từ chối phiếu kèm lý do (ADR-0012).
* **Traces:** BR-002, BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given phiếu `C` đang `OPEN`, được phân công cho Operations Staff `U`, `U` đã xác thực lại,
    When `U` gửi `POST /refund-claims/{id}/refund` kèm `payoutReference`,
    Then phiếu chuyển `REFUNDED`, tài khoản nhận hoàn tiền bị xóa trong cùng transaction; nếu `refundOrder` thì đơn chuyển `REFUNDED` (qua `REFUND_PENDING` nếu cần) và gỡ `needs_manual_review`; ghi AuditLog (FR-AUD-06).
  * **AC2 (Không được phân công):** Given người gọi không phải người được phân công cho phiếu,
    When ghi nhận hoàn tiền hoặc từ chối,
    Then trả HTTP 403 `CLAIM_NOT_ASSIGNED`.
  * **AC3 (Từ chối):** Given người được phân công,
    When gửi `POST /refund-claims/{id}/reject` với lý do rỗng,
    Then trả HTTP 400; có lý do thì phiếu chuyển `REJECTED`, tài khoản bị xóa, đơn rời danh sách kiểm tra thủ công.
  * **AC4 (Phiếu đã đóng):** Given phiếu không còn `OPEN`,
    When ghi nhận hoàn tiền lần nữa,
    Then trả HTTP 400 `VALIDATION_ERROR`.
  * **AC5 (Phân công, ADR-0066):** Given máy của phiếu có người vận hành phụ trách (FR-MCH-22),
    When phiếu được tạo,
    Then phiếu giao ngay cho người đó và người đó nhận `REFUND_CLAIM_ASSIGNED`; phiếu chưa có người thì Operations Staff tự nhận, không ai giao cho người khác (403 `FORBIDDEN_SCOPE`), nhận phiếu đã có người khác trả 409 `ALREADY_ASSIGNED`.
* **Test:** `test_FR_ORD_20_record_manual_refund_closes_claim_and_order`, `test_FR_ORD_20_reject_claim_requires_assignee_and_reason`

---

## FR-ORD-21 — Hiển thị hướng dẫn xử lý sự cố trên Kiosk
* **Statement:** Hệ thống phải hiển thị hướng dẫn xử lý cho khách trên kiosk khi đã thanh toán nhưng lượt xịt thất bại, kèm mã tham chiếu sự cố.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn hàng đã trừ tiền thành công nhưng lượt xịt gặp sự cố,  
    When backend phát sự kiện lỗi về Kiosk,  
    Then Kiosk hiển thị màn hình thông báo xin lỗi khách hàng, hiển thị rõ ràng:
    * Mã tham chiếu đơn hàng / sự cố (ví dụ: `REF-ORD-00123`)
    * Số điện thoại tổng đài hỗ trợ và mã QR liên hệ Zalo CSKH
    * Thông báo cam kết hoàn tiền tự động hoặc kiểm tra xử lý trong vòng 24 giờ.
  * **AC2:** Given màn hình thông báo sự cố đang mở,  
    When khách chưa tương tác,  
    Then màn hình giữ nguyên không tự động biến mất quá nhanh (chỉ đóng khi khách chạm "Hoàn tất" hoặc sau thời gian idle timeout an toàn).
  * **AC3 (Kiosk mất kết nối):** Given khách đang có đơn chưa kết thúc,  
    When kiosk không hỏi được trạng thái đơn,  
    Then kiosk giữ nguyên màn đang hiện, báo mất kết nối kèm mã đơn, tự hỏi lại và tự bỏ thông báo khi có mạng.
* **Test:** `test_FR_ORD_21_kiosk_error_guidance_display`, `test_FR_IOT_13_connection_lost_banner_during_order`

---

## FR-ORD-22 — Tìm kiếm và lọc giao dịch đa tiêu chí
* **Statement:** Hệ thống phải cho phép tìm kiếm giao dịch theo khoảng thời gian, máy, slot, địa điểm, sản phẩm, mã tham chiếu và trạng thái.
* **Traces:** BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given Platform Super Admin thực hiện tìm kiếm đơn hàng với bộ lọc đa tiêu chí: `from_date`, `to_date`, `machine_id`, `status = PAID`,  
    When gửi truy vấn,  
    Then hệ thống trả về chính xác danh sách các đơn hàng khớp toàn bộ tiêu chí.
  * **AC2 (Tìm theo mã đơn):** Given tìm kiếm bằng `order_code` chính xác,  
    When gửi truy vấn,  
    Then hệ thống trả về đúng đơn hàng duy nhất đó với thời gian đáp ứng `< 1 giây`.
  * **AC3 (Cô lập dữ liệu BR-012):** Given Brand Admin của thương hiệu `B` tìm kiếm đơn hàng,  
    When API thực thi,  
    Then hệ thống tự động gắn điều kiện lọc `brand_id = B.id`, tuyệt đối không hiển thị giao dịch của các thương hiệu khác.
* **Test:** `test_FR_ORD_22_search_and_filter_orders`

---

## FR-ORD-23 — Đối soát giao dịch nội bộ với nhà cung cấp thanh toán
* **Statement:** Hệ thống phải cho phép đối soát giao dịch nội bộ với dữ liệu từ nhà cung cấp thanh toán và liệt kê các mục lệch.
* **Traces:** BR-008, BR-009 · **Priority:** S
* **Acceptance criteria:**
  * **AC1:** Given Operations Staff tải file sao kê đối soát từ cổng thanh toán cho ngày `D`,  
    When hệ thống chạy tiến trình đối soát tự động,  
    Then hệ thống so khớp từng giao dịch theo `transaction_id`, `order_code`, số tiền và trạng thái giữa dữ liệu đối tác và dữ liệu bảng `Order` nội bộ.
  * **AC2:** Given phát hiện trường hợp lệch (tiền đã trừ bên cổng thanh toán nhưng đơn hàng nội bộ là `EXPIRED`, hoặc số tiền không khớp),  
    When tiến trình đối soát kết thúc,  
    Then hệ thống lập danh sách chênh lệch (discrepancy report) và gửi cảnh báo để bộ phận vận hành xử lý hoàn tiền hoặc đối soát thủ công.
* **Test:** `test_FR_ORD_23_payment_reconciliation_audit`

---

> **FR-ORD-24 ÷ FR-ORD-27 — Nút bấm vật lý.** Thêm ngày 2026-09-29 theo
> `spec/decisions/0007-nut-bam-vat-ly-kich-hoat-luot-xit.md` (TV1 đã duyệt).

## FR-ORD-24 — Từ chối đơn mới khi máy đang chờ bấm nút
* **Statement:** Hệ thống phải từ chối tạo đơn hàng mới trên máy đang có lệnh xịt khách hàng chờ bấm nút.
* **Traces:** BR-002 · **Priority:** M
* **API:** `POST /kiosk/orders`
* **Acceptance criteria:**
  * **AC1:** Given máy `M` có một lệnh xịt `CUSTOMER` ở trạng thái `CREATED`, `SENT` hoặc `ACKNOWLEDGED`,  
    When kiosk của `M` gửi yêu cầu tạo đơn trên bất kỳ slot nào,  
    Then hệ thống từ chối với HTTP 409 `MACHINE_BUSY` và không tạo đơn.
  * **AC2:** Given lệnh đó vừa kết thúc (`SUCCEEDED`, `FAILED`, `REJECTED` hoặc `UNKNOWN`),  
    When kiosk gửi yêu cầu tạo đơn,  
    Then hệ thống tạo đơn bình thường.
  * **AC3:** Given máy `M` chỉ có lệnh `DIAGNOSTIC` đang chạy,  
    When kiosk gửi yêu cầu tạo đơn,  
    Then điều kiện này không chặn (máy ở `MAINTENANCE` đã bị chặn riêng bởi FR-MNT-06).
* **Test:** `test_FR_ORD_24_reject_order_while_machine_awaits_press`

---

## FR-ORD-25 — Điều khoản bấm nút trước khi thanh toán
* **Statement:** Hệ thống phải hiển thị trên kiosk, trước khi khách thanh toán, điều khoản: khách phải bấm nút sáng đèn trong `DISPENSE_PRESS_WINDOW_SEC`, quá thời gian thì mất lượt và không hoàn tiền.
* **Traces:** BR-001, BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given khách đã chọn sản phẩm,  
    When kiosk hiện trang chi tiết rồi màn mã QR,  
    Then trang chi tiết hiện số nút sẽ sáng, và màn mã QR hiện điều khoản kèm số nút cùng số giây lấy từ `DISPENSE_PRESS_WINDOW_SEC`, bằng ngôn ngữ thông thường (NFR-USA-03), ngay cạnh mã QR — khách đọc được trước khi quét và vẫn hủy được đơn (FR-ORD-33).
  * **Ghi chú (2026-11-26):** điều khoản chuyển từ trang chi tiết sang màn mã QR để trang chi tiết tối giản; căn cứ không hoàn tiền vẫn giữ vì khách đọc điều khoản trước khi trả tiền.
  * **AC2:** Given `DISPENSE_PRESS_WINDOW_SEC` được đổi trong cấu hình,  
    When kiosk hiện điều khoản,  
    Then số giây hiển thị là giá trị mới — không viết cứng trong chuỗi i18n.
* **Test:** `test_FR_ORD_25_show_press_terms_before_payment`

---

## FR-ORD-26 — Nhắc bấm nút kèm đếm ngược
* **Statement:** Hệ thống phải hiển thị trên kiosk, khi đèn nút đã sáng, lời nhắc bấm nút kèm số slot và đồng hồ đếm ngược thời gian chờ.
* **Traces:** BR-001 · **Priority:** M
* **API:** `GET /kiosk/orders/{id}/status`
* **Acceptance criteria:**
  * **AC1:** Given lệnh xịt của đơn `O` vừa chuyển `ACKNOWLEDGED` lúc `t`,  
    When kiosk hỏi trạng thái đơn,  
    Then phản hồi có `slotNumber` và `pressDeadline = t + DISPENSE_PRESS_WINDOW_SEC`, và kiosk hiện "Mời bấm nút số N" cùng đồng hồ đếm ngược trong vòng `ORDER_STATUS_POLL_MAX_SEC` (FR-ORD-11).
  * **AC2 (Đang chờ lượt):** Given đơn `O` đã `PAID` nhưng máy còn lệnh khác đang chờ bấm (FR-DSP-26),  
    When kiosk hỏi trạng thái,  
    Then `pressDeadline` là null và kiosk hiện "Đang chờ lượt".
  * **AC3:** Given đơn chuyển `DISPENSED` hoặc `FORFEITED`,  
    When kiosk hỏi trạng thái,  
    Then kiosk hiện kết quả tương ứng rồi về màn hình chờ theo `KIOSK_IDLE_TIMEOUT_SEC`.
* **Test:** `test_FR_ORD_26_prompt_press_with_countdown`

---

## FR-ORD-27 — Đơn bỏ lượt khi khách không bấm nút
* **Statement:** Hệ thống phải chuyển đơn hàng sang FORFEITED khi thiết bị báo khách không bấm nút trong thời gian chờ và đủ căn cứ MQTT ổn định (ADR-0068), không hoàn tiền và vẫn ghi nhận doanh thu theo chủ sở hữu doanh thu của đơn.
* **Traces:** BR-002, BR-009 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn `O` ở `DISPENSE_REQUESTED`,  
    When nhận `command/result` với `stage = REJECT`, `failure_code = PRESS_TIMEOUT`,  
    Then lệnh → `REJECTED`, đơn → `FORFEITED` với lịch sử ghi lý do `PRESS_TIMEOUT` (FR-ORD-18), `needs_manual_review` giữ `FALSE`.
  * **AC2 (Không hoàn tiền):** Given đơn `O` ở `FORFEITED`,  
    When Operations Staff cố khởi tạo hoàn tiền,  
    Then hệ thống từ chối với HTTP 409 `ORDER_NOT_REFUNDABLE`.
  * **AC3 (Doanh thu):** Given đơn `O` `FORFEITED` có `revenue_owner = BRAND`,  
    When tính bảng đối soát kỳ (FR-SLT-18),  
    Then số tiền của `O` được tính vào doanh thu thương hiệu như đơn đã xịt; báo cáo lượt xịt (FR-RPT-04) đếm `O` là khách bỏ lượt, không phải thất bại.
  * **AC4 (Không phải lỗi của khách thì không FORFEITED):** Given thiết bị từ chối với mã khác `PRESS_TIMEOUT` hoặc lệnh thành `UNKNOWN`,  
    When hệ thống xử lý,  
    Then đơn **không** chuyển `FORFEITED` mà đi theo FR-ORD-19.
* **Test:** `test_FR_ORD_27_forfeit_order_on_press_timeout`

---

## FR-ORD-28 — QR sự cố trên kiosk
* **Statement:** Hệ thống phải hiển thị trên kiosk một mã QR sự cố cho đơn khách đã trả tiền mà không nhận được lượt xịt hoặc đã chuyển khoản thừa, dẫn tới trang khiếu nại công khai kèm mã khiếu nại dùng một lần.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given đơn đã thanh toán và `FAILED`, `REFUND_PENDING`, hoặc `DISPENSE_REQUESTED` có `needs_manual_review`, hoặc có lần chuyển khoản thừa,
    When kiosk gọi `GET /kiosk/orders/{id}/status`,
    Then phản hồi có `claimToken` = HMAC(bí mật, mã đơn).
  * **AC2:** Given đơn `DISPENSED` hoặc `FORFEITED` không có chuyển khoản thừa,
    When kiosk hỏi trạng thái,
    Then `claimToken` là `null`.
  * **AC3 (Dùng một lần):** Given đơn đã có phiếu khiếu nại,
    When kiosk hỏi trạng thái,
    Then `claimToken` là `null`.
  * **AC4 (Máy không phản hồi):** Given khách đã trả tiền và lệnh xịt thành `UNKNOWN` (FR-DSP-18),
    When kiosk hỏi trạng thái,
    Then kiosk chuyển ngay sang màn sự cố có mã QR và mã đơn, không chờ thêm; kết quả về muộn thì kiosk hiện màn theo kết quả đó.
* **Test:** `test_FR_ORD_28_kiosk_shows_claim_qr_only_for_unserved_paid_orders`, `test_FR_ORD_28_unknown_result_shows_claim_qr`

---

## FR-ORD-29 — Khách gửi phiếu khiếu nại hoàn tiền
* **Statement:** Hệ thống phải cho phép khách gửi phiếu khiếu nại hoàn tiền qua trang công khai bằng mã khiếu nại, kèm email, tài khoản nhận hoàn tiền và đồng ý xử lý dữ liệu cá nhân; mỗi đơn có tối đa một phiếu; sau khi gửi hiển thị mã khiếu nại cho khách.
* **Traces:** BR-002, BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given mã khiếu nại đúng và đơn đủ điều kiện,
    When khách gửi `POST /public/refund-claims` với `consent = true`,
    Then trả 201 với số tiền phải hoàn, không chứa dữ liệu cá nhân; tài khoản và liên hệ lưu dạng mã hóa.
  * **AC2:** Given mã khiếu nại sai hoặc không khớp đơn, When gửi, Then trả 404 `NOT_FOUND` (không lộ đơn nào tồn tại).
  * **AC3:** Given đơn đã có phiếu, When gửi lại, Then trả 409 `CLAIM_ALREADY_OPEN`. Given đơn không có gì để hoàn, Then trả 409 `ORDER_NOT_CLAIMABLE`. Thiếu đồng ý thì 400.
  * **AC4 (Chỉ hoàn phần thừa):** Given khách đã nhận lượt xịt nhưng chuyển khoản hai lần, When gửi khiếu nại, Then số tiền bằng phần chuyển thừa và `refundOrder = false`.
  * **AC5 (Giới hạn tần suất):** Given một địa chỉ IP đã gửi `REFUND_CLAIM_RATE_LIMIT_PER_MIN` lần trong một phút, When gửi thêm, Then trả 429 `RATE_LIMITED`.
  * **AC6 (Email và mã khiếu nại — ADR-0031):** Given `contact` không phải email, When gửi, Then trả 400. Given gửi hợp lệ, Then phản hồi có `code` dạng `KN-XXXXX-XXXXX` sinh ngẫu nhiên, và trang khiếu nại hiện mã này kèm đường tới trang tra cứu.
* **Test:** `test_FR_ORD_29_customer_submits_refund_claim`, `test_FR_ORD_29_reject_invalid_token_unclaimable_order_and_missing_consent`, `test_FR_ORD_29_extra_transfer_claim_refunds_only_the_extra_amount`, `test_FR_ORD_29_rate_limit_per_ip`, `test_FR_ORD_29_requires_email_and_returns_claim_code`

---

## FR-ORD-30 — Chỉ người được phân công xem tài khoản nhận hoàn tiền
* **Statement:** Hệ thống phải chỉ cho Operations Staff đang được phân công xem tài khoản nhận hoàn tiền của phiếu, sau khi xác thực lại, và ghi nhật ký mỗi lần xem không kèm dữ liệu tài khoản.
* **Traces:** BR-002, BR-008 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given phiếu chưa phân công cho người gọi (kể cả Super Admin), When gọi `GET /refund-claims/{id}/refund-account`, Then trả 403 `CLAIM_NOT_ASSIGNED`.
  * **AC2:** Given người được phân công chưa xác thực lại, When gọi, Then trả 403 `REAUTH_REQUIRED`.
  * **AC3:** Given người được phân công đã xác thực lại, When gọi, Then trả tài khoản và liên hệ đã giải mã, và ghi AuditLog `ord.refund_claim.account_viewed` không chứa dữ liệu tài khoản.
  * **AC4:** Danh sách và chi tiết phiếu không bao giờ chứa tài khoản hay liên hệ.
* **Test:** `test_FR_ORD_30_only_assigned_staff_views_refund_account`

---

## FR-ORD-31 — Xóa dữ liệu cá nhân khi đóng phiếu
* **Statement:** Hệ thống phải xóa tài khoản nhận hoàn tiền ngay khi phiếu đóng, và xóa thông tin liên hệ sau `REFUND_CLAIM_CONTACT_RETENTION_DAYS` ngày kể từ khi phiếu đóng.
* **Traces:** BR-002 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given phiếu chuyển `REFUNDED`, `REJECTED` hoặc `EXPIRED`, Then `account_ciphertext` là NULL trong cùng transaction; CSDL từ chối mọi UPDATE đóng phiếu mà còn dữ liệu tài khoản (`chk_refund_claim_account_purged_on_close`).
  * **AC2:** Given phiếu đã đóng quá `REFUND_CLAIM_CONTACT_RETENTION_DAYS` ngày (kể cả khi dịch vụ tắt qua mốc rồi bật lại), When job chạy, Then `contact_ciphertext` là NULL.
  * **AC3:** Sau cả vòng khiếu nại → hoàn tiền, `audit_logs`, `payment_events`, `payments`, `notifications`, `alerts` không chứa số tài khoản hay liên hệ của khách.
* **Test:** `test_FR_ORD_31_account_purged_on_close_and_enforced_by_database`, `test_FR_ORD_31_contact_purged_after_retention_with_catch_up`

---

## FR-ORD-32 — Phiếu quá hạn và cảnh báo quá SLA
* **Statement:** Hệ thống phải tự chuyển phiếu còn mở quá `REFUND_CLAIM_MAX_OPEN_DAYS` ngày sang EXPIRED, và sinh cảnh báo cho phiếu quá `REFUND_CLAIM_SLA_HOURS` giờ chưa xử lý.
* **Traces:** BR-002, BR-006 · **Priority:** M
* **Acceptance criteria:**
  * **AC1:** Given phiếu `OPEN` tạo quá `REFUND_CLAIM_MAX_OPEN_DAYS` ngày, When job chạy, Then phiếu `EXPIRED`, tài khoản bị xóa, ghi AuditLog.
  * **AC2:** Given phiếu `OPEN` quá `REFUND_CLAIM_SLA_HOURS` giờ, When job chạy, Then sinh một cảnh báo `REFUND_CLAIM_SLA_BREACHED` mức HIGH gắn máy của đơn; chạy lại không sinh cảnh báo trùng (FR-ALR-07).
* **Test:** `test_FR_ORD_32_expire_stale_claims_and_alert_sla_breach`

---

## FR-ORD-33 — Khách hủy đơn đang chờ thanh toán trên kiosk
* **Statement:** Hệ thống phải cho kiosk hủy đơn đang chờ thanh toán khi khách xác nhận rời màn mã QR: hủy link thanh toán ở cổng để khách không trả được nữa, và chuyển đơn sang EXPIRED với lý do `CUSTOMER_CANCELLED`; nếu cổng đã hoặc đang nhận tiền thì không hủy.
* **Traces:** BR-001, BR-002 · **Priority:** M · ADR-0015 mục 3
* **API:** `POST /kiosk/orders/{id}/cancel`
* **Acceptance criteria:**
  * **AC1:** Given đơn `O` ở `PENDING_PAYMENT` của máy `M`, When kiosk của `M` gọi hủy, Then hệ thống gọi cổng hủy link, đơn `EXPIRED` với lý do `CUSTOMER_CANCELLED`, payment `CANCELLED`; gọi lại lần nữa trả cùng kết quả.
  * **AC2:** Given cổng báo link đã thanh toán hoặc đang xử lý chuyển khoản, When kiosk gọi hủy, Then trả `ORDER_NOT_CANCELLABLE`, đơn và payment giữ nguyên, kiosk tiếp tục chờ kết quả thanh toán.
  * **AC3:** Given đơn đã bị hủy, When webhook thanh toán thành công có chữ ký hợp lệ tới, Then đơn `REFUND_PENDING` với lý do `PAID_AFTER_CANCEL`, đặt cờ kiểm tra thủ công, không tạo lệnh xịt.
  * **AC4:** Given không liên lạc được cổng, When kiosk gọi hủy, Then hệ thống vẫn hủy đơn phía mình (AC3 bảo vệ tiền nếu khách vẫn trả).
  * **AC5:** Given đơn không thuộc máy gửi yêu cầu, When kiosk gọi hủy, Then trả `NOT_FOUND` và đơn giữ nguyên.
* **Test:** `test_FR_ORD_33_kiosk_cancel_pending_order`

---

## FR-ORD-34 — Hết hạn hàng đợi đơn đã thanh toán quá hạn tạo lệnh xịt
* **Statement:** Hệ thống phải chuyển đơn đã thanh toán sang FAILED với mã `QUEUE_TIMEOUT` và đánh dấu kiểm tra thủ công khi quá `PAID_QUEUE_MAX_SEC` giây kể từ lúc khách sẵn sàng (hoặc hết `READY_CONFIRM_MAX_SEC`, lấy mốc sớm hơn) mà chưa tạo được lệnh xịt (ADR-0067).
* **Traces:** BR-002 · **Priority:** M · ADR-0015 mục 2
* **Acceptance criteria:**
  * **AC1 (Hết hạn hàng đợi chờ xịt):** Given đơn hàng `O` ở trạng thái `PAID` trên máy `M` nhưng chưa được tạo lệnh xịt (chưa chuyển `DISPENSE_REQUESTED`),  
    When thời gian kể từ mốc sẵn sàng chạm `PAID_QUEUE_MAX_SEC` (20 giây),
    Then job định kỳ phát hiện và chuyển đơn `O` sang `FAILED`, lưu mã thất bại `failure_reason = 'QUEUE_TIMEOUT'`, đánh dấu `needs_manual_review = TRUE` để nhân viên rà soát hoàn tiền.
  * **AC2 (Bù sau downtime):** Given hệ thống hoặc background job bị gián đoạn hoạt động,  
    When dịch vụ khởi động lại,  
    Then job tự động quét các đơn `PAID` bị tồn đọng quá `PAID_QUEUE_MAX_SEC` và xử lý chuyển `FAILED` kèm `QUEUE_TIMEOUT` đầy đủ (catch-up).
  * **AC3 (Hiển thị hỗ trợ tại Kiosk):** Given đơn hàng bị chuyển `FAILED` với mã `QUEUE_TIMEOUT`,  
    When Kiosk của máy `M` kiểm tra trạng thái đơn,  
    Then Kiosk hiển thị màn hình thông báo sự cố kèm mã QR dẫn tới trang gửi phiếu khiếu nại (FR-ORD-28).
  * **AC4 (Tạo lệnh kịp thời):** Given đơn hàng đã tạo lệnh xịt thành công (`DISPENSE_REQUESTED`) trước khi chạm hạn chờ lượt,
    Then đơn không bị ảnh hưởng bởi job xử lý `QUEUE_TIMEOUT`.
* **Test:** `test_FR_ORD_34_queue_timeout_expired_paid_orders`

---

## FR-ORD-35 — Mỗi máy tối đa một đơn chờ thanh toán
* **Statement:** Hệ thống phải bảo đảm mỗi máy có tối đa một đơn ở trạng thái CREATED hoặc PENDING_PAYMENT, và từ chối tạo đơn mới với `MACHINE_BUSY` khi đã có (ADR-0015).
* **Traces:** BR-002 · **Priority:** M · ADR-0015 mục 1
* **API:** `POST /kiosk/machines/{serialNumber}/orders`
* **Acceptance criteria:**
  * **AC1 (Máy đang có đơn chờ):** Given máy `M` đang tồn tại một đơn hàng ở trạng thái `CREATED` hoặc `PENDING_PAYMENT`,  
    When nhận yêu cầu tạo đơn mới trên máy `M`,  
    Then hệ thống từ chối tạo đơn và trả về HTTP 409 `MACHINE_BUSY`.
  * **AC2 (Ràng buộc CSDL bắt buộc):** Tính toàn vẹn được bảo đảm bằng partial unique index trong CSDL:
    ```sql
    CREATE UNIQUE INDEX uq_machine_open_order
      ON orders (machine_id)
      WHERE status IN ('CREATED', 'PENDING_PAYMENT');
    ```
    Trường hợp hai yêu cầu tạo đơn gửi đến đồng thời trên cùng máy `M`, đúng một yêu cầu thành công, yêu cầu còn lại bị CSDL ném lỗi trùng khóa và hệ thống trả về HTTP 409 `MACHINE_BUSY`.
  * **AC3 (Giải phóng máy):** Given đơn đang chờ trên máy `M` đã được chuyển sang `PAID`, `EXPIRED`, hoặc `FAILED`,  
    When gửi yêu cầu tạo đơn mới,  
    Then hệ thống chấp nhận và tạo đơn thành công.
* **Test:** `test_FR_ORD_35_single_pending_order_per_machine`

---

## FR-ORD-36 — Khách tra cứu tiến độ phiếu khiếu nại
* **Statement:** Hệ thống phải cho khách tra cứu tiến độ và kết quả phiếu khiếu nại trên trang công khai bằng mã khiếu nại, không hiển thị tài khoản ngân hàng hay thông tin liên hệ.
* **Traces:** BR-002 · **Priority:** M · ADR-0031
* **API:** `GET /public/refund-claims/{code}`
* **Acceptance criteria:**
  * **AC1:** Given phiếu `OPEN` chưa phân công, When khách tra bằng mã, Then trả `stage = RECEIVED`, số tiền, ngày gửi và hạn xử lý dự kiến (`createdAt + REFUND_CLAIM_SLA_HOURS`). Đã phân công thì `stage = PROCESSING`.
  * **AC2:** Given phiếu `REFUNDED`, Then trả mã giao dịch chuyển khoản hoàn và ngày đóng; `REJECTED` thì trả lý do từ chối; `dueAt` là null khi phiếu đã đóng.
  * **AC3:** Kết quả tra cứu không bao giờ chứa số tài khoản, tên chủ tài khoản, email, mã đơn hay người xử lý.
  * **AC4 (Mã khách gõ):** Given mã viết thường, không dấu gạch, có `O`/`I`/`L` thay `0`/`1`, When tra, Then ra đúng phiếu. Given mã sai định dạng hoặc không tồn tại, Then trả 404 `NOT_FOUND` như nhau.
  * **AC5 (Giới hạn tần suất):** Given một địa chỉ IP đã tra `REFUND_CLAIM_LOOKUP_RATE_LIMIT_PER_MIN` lần trong một phút, When tra thêm, Then trả 429 `RATE_LIMITED`; IP khác không bị ảnh hưởng.
  * **AC6 (Nhân viên):** `GET /refund-claims?code=` tìm được phiếu theo mã khách đọc, cùng quy tắc chuẩn hóa; mã sai định dạng trả danh sách rỗng.
* **Test:** `test_FR_ORD_36_track_claim_progress_by_code_without_personal_data`, `test_FR_ORD_36_lookup_rate_limit_per_ip`, `test_FR_ORD_36_staff_finds_claim_by_code`, `test_FR_ORD_36_generated_codes_are_crockford_and_distinct`, `test_FR_ORD_36_normalize_accepts_what_customers_type`

---

## FR-ORD-37 — Email cho khách khi tạo và khi đóng phiếu
* **Statement:** Hệ thống phải gửi email cho khách khi phiếu khiếu nại được tạo và khi phiếu đóng, kèm mã khiếu nại và liên kết tra cứu, không kèm tài khoản ngân hàng.
* **Traces:** BR-002 · **Priority:** M · ADR-0031
* **Acceptance criteria:**
  * **AC1:** Given khách gửi phiếu, Then một email tới địa chỉ khách nhập, theo ngôn ngữ trang lúc gửi, có mã khiếu nại, số tiền, hạn xử lý và liên kết `/claim/status?code=…&key=…`.
  * **AC2:** Given phiếu đóng `REFUNDED`, `REJECTED` hoặc `EXPIRED` (kể cả do job), Then đúng một email báo phiếu đã có kết quả kèm liên kết; không gửi lại khi job chạy lần nữa.
  * **AC3:** Nội dung email không chứa số tài khoản, tên chủ tài khoản, mã giao dịch hay lý do từ chối. Email không đi qua bảng `notifications`.
  * **AC4:** Given dịch vụ email lỗi, Then thao tác của khách hay nhân viên vẫn thành công; mỗi lần gửi ghi AuditLog `ord.refund_claim.customer_notified` với kết quả, không kèm địa chỉ email.
  * **AC5:** Given liên hệ đã bị xóa hoặc là số điện thoại (phiếu trước ADR-0031), Then không gửi email.
* **Test:** `test_FR_ORD_37_email_on_create_and_close_without_bank_account`, `test_FR_ORD_37_email_failure_never_blocks_and_is_audited`, `test_FR_ORD_37_expired_claim_notifies_customer_once`, `test_FR_ORD_37_view_key_bound_to_claim_and_secret`

---

## FR-ORD-38 — Bằng chứng camera cho phiếu khiếu nại
* **Statement:** Hệ thống phải cho Operations Staff được phân công gắn đoạn video hoặc ảnh từ camera an ninh độc lập vào phiếu khiếu nại, với khoảng thời gian ghi khớp thời gian giao dịch của đơn, và bắt buộc có ít nhất một bằng chứng trước khi từ chối phiếu khách khai không nhận được lượt xịt.
* **Traces:** BR-002 · **Priority:** M · ADR-0032
* **API:** `GET /refund-claims/{id}/evidence-window`, `GET|POST /refund-claims/{id}/evidence`, `POST /evidence/{id}/remove`
* **Acceptance criteria:**
  * **AC1 (Khung giờ):** Given phiếu của đơn đã trả tiền, When xem khung giờ, Then hệ thống trả máy, nhãn camera và khoảng từ lúc trả tiền tới lúc có kết quả lệnh xịt, nới `CAMERA_WINDOW_PADDING_SEC` hai đầu.
  * **AC2 (Khớp thời gian):** Given khoảng ghi (sau khi trừ độ lệch đồng hồ camera) không giao khung giờ, When tải lên, Then 400 `VALIDATION_ERROR`. Cùng đoạn đó kèm độ lệch đúng thì được nhận và lưu khoảng ghi theo giờ thật.
  * **AC3 (Người tải):** Chỉ người được phân công tải lên được (`CLAIM_NOT_ASSIGNED`); phiếu đã đóng trả `EVIDENCE_TARGET_CLOSED`.
  * **AC4 (Tệp):** Chỉ nhận MP4 (kiểm hộp `ftyp`) và ảnh JPEG/PNG/WebP, khác trả 415; ảnh được mã hóa lại sang WebP, mất EXIF; video lưu nguyên. Mỗi tệp lưu SHA-256 của nội dung đã lưu và ghi AuditLog `evd.evidence.uploaded`.
  * **AC5 (Giới hạn, gỡ nhầm):** Tối đa `CAMERA_EVIDENCE_MAX_PER_TARGET` tệp, tính cả tệp đã gỡ (`EVIDENCE_LIMIT_REACHED`). Chỉ người đã tải gỡ được, khi phiếu còn mở; tệp bị xóa khỏi kho, dòng giữ lý do và SHA-256.
  * **AC6 (Điều kiện từ chối):** Given phiếu `refundOrder = true` chưa có bằng chứng còn hiệu lực, When từ chối, Then 409 `EVIDENCE_REQUIRED`.
  * **AC7 (Hạn lưu):** Given phiếu đã đóng quá `REFUND_CLAIM_CONTACT_RETENTION_DAYS` ngày (kể cả tắt dịch vụ qua mốc), When job chạy, Then tệp bị xóa khỏi kho, dòng còn SHA-256 và `purged_at`.
* **Test:** `test_FR_ORD_38_assigned_staff_attaches_evidence_matching_transaction_time`, `test_FR_ORD_38_rejects_unsupported_files_and_reencodes_images`, `test_FR_ORD_38_limit_removal_and_closed_claim`, `test_FR_ORD_38_reject_needs_evidence_for_not_received_claims`, `test_FR_ORD_38_evidence_files_purged_with_claim_contact`, `test_FR_ORD_38_mp4_detected_by_content_not_name`, `test_FR_ORD_38_window_padding_and_camera_clock_offset`

---

## FR-ORD-39 — Khách xem bằng chứng của phiếu bị từ chối
* **Statement:** Hệ thống phải cho khách xem bằng chứng hình ảnh của phiếu bị từ chối qua liên kết trong email, bằng đường dẫn có hạn, và ghi nhật ký mỗi lần xem.
* **Traces:** BR-002, BR-008 · **Priority:** M · ADR-0032
* **API:** `GET /public/refund-claims/{code}/evidence?key=`, `GET /evidence-files/{id}`
* **Acceptance criteria:**
  * **AC1:** Given phiếu chưa `REJECTED`, hoặc `key` sai, When khách gọi, Then 404 `NOT_FOUND` như mã sai — chỉ biết mã khiếu nại thì không xem được hình.
  * **AC2:** Given phiếu `REJECTED` và `key` đúng, Then trả các tệp còn trong kho kèm đường dẫn hết hạn sau `CAMERA_EVIDENCE_URL_TTL_SEC`; không có người tải, ghi chú nội bộ hay SHA-256.
  * **AC3:** Đường dẫn trả đúng tệp, `Cache-Control: private, no-store`, hỗ trợ `Range` (206); sửa chữ ký hoặc quá hạn trả 404.
  * **AC4:** Mỗi lần khách gọi ghi AuditLog `evd.evidence.viewed` với người xem ẩn danh; tra cứu phiếu trả `hasEvidence = true`.
* **Test:** `test_FR_ORD_39_customer_views_evidence_with_email_key_only_after_rejection`, `test_FR_ORD_39_signed_url_bound_to_file_and_expiry`, `test_FR_ORD_39_range_header_for_video_seeking`

---

## FR-ORD-40 — Cảnh báo dị ứng trước khi thanh toán
* **Statement:** Hệ thống phải hiển thị trên kiosk, ở trang chi tiết sản phẩm và trước khi hiện mã QR thanh toán, một cảnh báo dị ứng chung: nước hoa có thể gây kích ứng với người dị ứng, tránh xịt vào mắt và mặt.
* **Traces:** BR-001, BR-002 · **Priority:** M
* **Ghi chú:** Cảnh báo dùng chung cho mọi sản phẩm, lấy từ `packages/i18n` (khóa `kiosk.allergyWarning`). Danh sách chất gây dị ứng theo từng sản phẩm chưa làm vì `fragrance_products` không có cột thành phần — muốn làm phải qua ADR. Lý do hiện trước khi trả tiền: đơn đã thanh toán không hoàn tiền (ADR-0007).
* **Acceptance criteria:**
  * **AC1:** Given khách mở trang chi tiết của một slot đang khả dụng,  
    When trang hiển thị,  
    Then cảnh báo dị ứng hiện phía trên nút thanh toán, và chưa có đơn nào được tạo.
  * **AC2:** Given kiosk đang ở tiếng Anh,  
    When khách mở trang chi tiết,  
    Then cảnh báo hiện bằng tiếng Anh; đổi ngôn ngữ thì cảnh báo đổi ngay không cần tải lại (NFR-USA-07).
* **Test:** `test_FR_ORD_40_kiosk_allergy_warning_before_qr`

---

## FR-ORD-41 — Khách gửi khiếu nại khi không có mã QR sự cố
* **Statement:** Hệ thống phải cho phép khách gửi khiếu nại hoàn tiền qua trang công khai mà không cần mã QR sự cố, bằng cách khai mã máy, sự cố, thời điểm trả tiền, số tiền, nội dung chuyển khoản, email, tài khoản nhận hoàn tiền và đồng ý xử lý dữ liệu cá nhân.
* **Traces:** BR-002, BR-008 · **Priority:** M · ADR-0052
* **API:** `POST /public/manual-refund-claims`
* **Acceptance criteria:**
  * **AC1:** Given máy mất điện sau khi khách trả tiền, When khách gửi form đủ thông tin, Then trả 201 với mã `KN-XXXXX-XXXXX`, gửi email xác nhận, báo người có quyền `order.refund`; khách tra cứu được như phiếu thường (FR-ORD-36).
  * **AC2 (Không lộ đơn):** Phản hồi giống nhau dù có hay không có đơn khớp, và không chứa mã đơn.
  * **AC3 (Kiểm dữ liệu):** Given mã máy không tồn tại, thời điểm trả tiền ở tương lai hoặc quá `REFUND_CLAIM_MANUAL_MAX_AGE_DAYS` ngày, hoặc chọn sự cố `OTHER` mà không mô tả, When gửi, Then trả 400 `VALIDATION_ERROR` chỉ rõ ô sai. Thiếu đồng ý thì 400.
  * **AC4 (Dữ liệu cá nhân):** Tài khoản, email và phần khách gõ tự do lưu dạng mã hóa, không có trong `audit_logs`, `notifications`, `alerts`. Phần gõ tự do và `contact_digest` bị xóa cùng lúc với liên hệ (FR-ORD-31).
  * **AC5 (Chống lạm dụng):** Given một email đã có `REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL` phiếu loại này đang mở, hoặc một địa chỉ IP vượt `REFUND_CLAIM_RATE_LIMIT_PER_MIN`, When gửi thêm, Then trả 429 `RATE_LIMITED`.
  * **AC6 (Mở form):** Mở `/claim/manual?m=<số sê-ri>` thì mã máy điền sẵn; trang `/claim` thiếu mã có nút dẫn tới form này.
* **Test:** `test_FR_ORD_41_customer_submits_claim_without_code`, `test_FR_ORD_41_rejects_unknown_machine_and_bad_declaration`, `test_FR_ORD_41_limits_open_claims_per_email`, `test_FR_ORD_41_statement_encrypted_and_purged_with_contact`, `test_FR_ORD_41_manual_form_submits_declaration`, `test_FR_ORD_41_invalid_claim_link_offers_manual_form`, `test_FR_ORD_41_other_incident_requires_description_and_past_payment`, `test_FR_ORD_41_contact_digest_ignores_case_and_depends_on_secret`

---

## FR-ORD-42 — Nhân viên nối phiếu không cần mã với đơn
* **Statement:** Hệ thống phải gợi ý các đơn có khả năng khớp với thông tin khách khai, cho người được phân công nối phiếu với đúng một đơn được hoàn tiền, và không cho ghi nhận hoàn tiền khi phiếu chưa nối đơn.
* **Traces:** BR-002 · **Priority:** M · ADR-0052
* **API:** `GET /refund-claims/{id}/declaration`, `POST /refund-claims/{id}/link-order`
* **Acceptance criteria:**
  * **AC1 (Gợi ý):** Given phiếu không cần mã, When xem thông tin khách khai, Then trả các đơn đã trả tiền có mã thanh toán nằm trong nội dung chuyển khoản, hoặc trên đúng máy trong khoảng ±`REFUND_CLAIM_MATCH_WINDOW_HOURS` giờ; đơn khớp mã đứng đầu. Không chứa tài khoản hay email.
  * **AC2 (Nối đơn):** Given người được phân công chọn đơn được hoàn tiền, Then phiếu nhận đơn, thương hiệu và số tiền theo đơn, ghi AuditLog `ord.refund_claim.order_linked`. Người khác nhận `CLAIM_NOT_ASSIGNED`.
  * **AC3 (Đơn không hợp lệ):** Đơn đã xịt xong hoặc chưa trả tiền trả `ORDER_NOT_CLAIMABLE`; đơn đã có phiếu khác trả `CLAIM_ALREADY_OPEN`; phiếu từ QR sự cố không nối lại được.
  * **AC4 (Chặn hoàn tiền):** Given phiếu chưa nối đơn, When ghi nhận hoàn tiền, Then trả 400 và phiếu vẫn mở; CSDL từ chối `REFUNDED` khi `order_id` NULL (`chk_refund_claim_refunded_has_order`).
  * **AC5 (Từ chối):** Phiếu chưa nối đơn từ chối được kèm lý do, không cần bằng chứng camera; đã nối đơn thì theo FR-ORD-38.
  * **AC6 (Quá hạn):** Phiếu chưa nối đơn vẫn bị cảnh báo quá `REFUND_CLAIM_SLA_HOURS` (gắn máy khách khai) và tự `EXPIRED` như FR-ORD-32.
* **Test:** `test_FR_ORD_42_suggests_matching_orders_first`, `test_FR_ORD_42_link_order_then_refund`, `test_FR_ORD_42_link_rejects_unclaimable_claimed_and_kiosk_claims`, `test_FR_ORD_42_unlinked_claim_cannot_be_refunded_but_can_be_rejected`, `test_FR_ORD_42_unlinked_claim_raises_sla_alert`, `test_FR_ORD_42_reference_found_in_bank_transfer_content`, `test_FR_ORD_42_staff_links_order_before_payout`, `test_FR_ORD_42_only_assignee_can_choose_order`

---

## FR-ORD-43 — Khách xác nhận sẵn sàng rồi nút mới sáng
* **Statement:** Hệ thống phải, sau khi đơn hàng đã thanh toán, hiển thị trên kiosk hướng dẫn đứng và đưa tay vào chỗ xịt cùng nút xác nhận đã sẵn sàng, chỉ tạo lệnh xịt khi khách xác nhận hoặc khi quá `READY_CONFIRM_MAX_SEC` giây kể từ lúc thanh toán.
* **Traces:** BR-001, BR-002 · **Priority:** M · ADR-0062 mục 4 · sửa FR-DSP-01
* **API:** `POST /kiosk/orders/{id}/ready`; `GET /kiosk/orders/{id}/status` trả thêm `readyDeadline`
* **Acceptance criteria:**
  * **AC1 (Chờ khách):** Given đơn `O` vừa `PAID` và khách chưa chạm,  
    When kiosk hỏi trạng thái và nhịp điều phối chạy,  
    Then trạng thái trả `readyDeadline = paid_at + READY_CONFIRM_MAX_SEC`, kiosk hiện "Đã nhận thanh toán", hướng dẫn đưa cổ tay cách vòi 10–15 cm, nút "Tôi đã sẵn sàng" và dòng "Tự bắt đầu sau N giây"; chưa có lệnh xịt, đơn vẫn `PAID`.
  * **AC2 (Khách chạm):** Given AC1,  
    When khách chạm "Tôi đã sẵn sàng",  
    Then kiosk gọi `POST /kiosk/orders/{id}/ready` với số sê-ri máy; đơn ghi `ready_confirmed_at`, vẫn `PAID`, `readyDeadline` thành null; nhịp điều phối kế tiếp tạo lệnh và đèn nút sáng (FR-DSP-01, FR-ORD-26).
  * **AC3 (Khách không chạm):** Given đơn `PAID` chưa xác nhận,  
    When quá `READY_CONFIRM_MAX_SEC` kể từ `paid_at`,  
    Then máy chủ tự tạo lệnh như AC2, `ready_confirmed_at` giữ null; `readyDeadline` thành null kể cả khi máy còn bận (đơn khi đó là chờ lượt, FR-DSP-26). Khách có tối đa `READY_CONFIRM_MAX_SEC` + `DISPENSE_PRESS_WINDOW_SEC` giây; không bấm nút thì vẫn `FORFEITED` như FR-ORD-27.
  * **AC4 (Gọi muộn, gọi lại, gọi sớm):** Given đơn đã có lệnh, đã kết thúc, chưa thanh toán hoặc đã xác nhận,  
    When kiosk gọi `POST /kiosk/orders/{id}/ready`,  
    Then trả 200 cùng trạng thái hiện tại và không đổi gì — không có mã lỗi riêng. CSDL chặn `ready_confirmed_at` trước `paid_at` (`chk_order_ready_after_paid`).
  * **AC5 (Sai máy):** Given số sê-ri không phải máy của đơn, hoặc đơn không tồn tại, Then trả 404 `NOT_FOUND`, như FR-ORD-33.
* **Ghi chú:** `PAID_QUEUE_MAX_SEC` đo từ `min(ready_confirmed_at, paid_at + READY_CONFIRM_MAX_SEC)`; chưa bấm thì lấy mốc tự sẵn sàng (ADR-0067); `WEBHOOK_TO_ARMED_MAX_SEC` đo từ lúc sẵn sàng. Kiosk app bản cũ không có nút: khách chờ thêm `READY_CONFIRM_MAX_SEC` rồi nút mới sáng — cập nhật app trên máy cùng lúc với máy chủ.
* **Test:** `test_FR_ORD_43_paid_order_waits_for_ready_tap`, `test_FR_ORD_43_arms_without_tap_after_ready_window`, `test_FR_ORD_43_ready_before_payment_and_repeat_change_nothing`, `test_FR_ORD_43_ready_from_other_machine_not_found`, `test_FR_ORD_43_ready_tap_cannot_precede_payment_in_db`, `test_FR_ORD_43_paid_asks_ready_before_button_lights`, `test_FR_ORD_43_ready_countdown_ends_in_preparing`, `test_FR_ORD_43_ready_phase_while_server_waits`, `test_FR_ORD_43_ready_tap_lights_button`
