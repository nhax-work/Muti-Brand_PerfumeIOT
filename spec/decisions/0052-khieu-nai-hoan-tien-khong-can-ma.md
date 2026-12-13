# ADR-0052 — Khách gửi khiếu nại hoàn tiền khi không có mã QR sự cố

**Ngày:** 2026-12-12 · **Trạng thái:** đề xuất, chờ TV1 xác nhận · **Người quyết:** TV1

## Bối cảnh

Theo ADR-0012, khách chỉ gửi được khiếu nại từ mã QR sự cố trên màn hình máy, vì mã đơn và mã bí mật của đơn nằm
trong QR đó. Máy mất điện sau khi khách đã trả tiền thì màn hình tắt, không còn QR nào để quét. Tiền đã thu, đơn vẫn
được hệ thống đưa vào danh sách cần kiểm tra (lệnh `UNKNOWN` hoặc `QUEUE_TIMEOUT`), nhưng khách không có cách báo số
tài khoản để nhận lại tiền. Khách rời máy trước khi kịp quét QR cũng gặp đúng vấn đề này.

## Phương án đã cân nhắc

1. **Khách nhập mã thanh toán, hệ thống tự nối vào đơn.** Loại: người lạ dò hoặc nhìn thấy mã trên màn hình người khác
   sẽ chiếm được phiếu của đơn đó (mỗi đơn chỉ một phiếu), và câu trả lời đúng/sai làm lộ đơn nào có thật.
2. **Bảng riêng cho khiếu nại chưa rõ đơn, nhân viên tạo lại phiếu từ đó.** Loại: phải làm lại mã tra cứu, email, phân
   công, mã hóa, xóa dữ liệu và hạn xử lý đã có ở `refund_claims`, và tài khoản khách nằm ở hai bảng, trái NFR-DAT-04.
3. **Cùng bảng `refund_claims`, phiếu được mở khi chưa có đơn, nhân viên đối chiếu rồi chọn đơn (chọn).**

## Quyết định

### 1. Form công khai `/claim/manual`

- Không cần đăng nhập, không cần mã. Mở từ tem QR dán trên máy (`/claim/manual?m=<số sê-ri>`, mã máy điền sẵn), hoặc
  từ trang `/claim` khi đường dẫn thiếu mã.
- Khách khai: mã máy, sự cố gặp phải, thời điểm trả tiền, số tiền đã chuyển, nội dung chuyển khoản trong ứng dụng ngân
  hàng, tên nước hoa hoặc số nút (không bắt buộc), mô tả thêm (bắt buộc khi chọn sự cố "Khác"), email, tài khoản nhận
  tiền và đồng ý xử lý dữ liệu.
- Không thu số điện thoại và ảnh chụp giao dịch: email đã đủ để liên lạc, còn ảnh thường lộ số dư và giao dịch khác.
- Thời điểm trả tiền không ở tương lai và không quá `REFUND_CLAIM_MANUAL_MAX_AGE_DAYS` ngày.
- Gửi xong khách nhận mã `KN-…`, email và tra cứu như phiếu từ QR (ADR-0031). Câu trả lời **không cho biết** có tìm thấy
  đơn hay không.

### 2. Nhân viên nối phiếu với đơn

- Người được phân công xem thông tin khách khai và danh sách đơn đã trả tiền có khả năng khớp: đơn có mã thanh toán nằm
  trong nội dung chuyển khoản khách khai, hoặc đơn trên đúng máy đó trả tiền trong khoảng
  ±`REFUND_CLAIM_MATCH_WINDOW_HOURS` giờ quanh giờ khách khai. Đơn khớp mã xếp trước, đơn đã
  phục vụ xong xếp cuối, còn lại theo giờ gần nhất.
- Hệ thống chỉ gợi ý, **không tự nối**. Nhân viên chọn đơn sau khi đối chiếu sao kê.
- Nối xong thì số tiền hoàn lấy theo đơn, không theo số khách khai. Đơn phải được khiếu nại theo ADR-0012, nếu không thì
  `ORDER_NOT_CLAIMABLE`; đơn đã có phiếu khác thì `CLAIM_ALREADY_OPEN`.
- Chọn nhầm thì chọn lại được khi phiếu còn mở và chưa có bằng chứng camera.
- **Chưa nối đơn thì không ghi nhận hoàn tiền được** — chặn cả ở dịch vụ lẫn CSDL (`chk_refund_claim_refunded_has_order`).
- Từ chối phiếu chưa nối đơn cần lý do nhưng không cần bằng chứng camera (FR-ORD-38), vì chưa biết lượt xịt nào để trích
  hình. Đã nối đơn thì giữ nguyên điều kiện bằng chứng.

### 3. Chống lạm dụng

- Dùng chung giới hạn `REFUND_CLAIM_RATE_LIMIT_PER_MIN` theo địa chỉ IP.
- Mỗi email tối đa `REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL` phiếu loại này đang mở, vượt thì `RATE_LIMITED` — form không
  cần mã nên có thể bị dùng để gửi thư rác tới email người khác. Đếm bằng `contact_digest` = HMAC(bí mật, email viết
  thường), không cần giải mã.

### 4. Dữ liệu cá nhân

- Tài khoản và email: giữ nguyên ADR-0012.
- Phần khách gõ tự do (nội dung chuyển khoản, nước hoa, mô tả) có thể chứa họ tên, nên mã hóa trong
  `statement_ciphertext` và xóa cùng lúc với liên hệ. `contact_digest` cũng xóa cùng lúc.
- Không đưa các nội dung này vào AuditLog, thông báo, cảnh báo hay email.

### 5. Thay đổi contract

| Nơi | Thay đổi |
|---|---|
| `schema.sql` | Enum `refund_claim_source`, `refund_claim_incident`. `refund_claims.order_id`, `brand_id` cho phép NULL khi phiếu `MANUAL_FORM` chưa nối đơn; thêm `source`, `reported_*`, `statement_ciphertext`, `contact_digest`, `linked_by`, `linked_at` và các CHECK đi kèm |
| Migration | `1797066010000_adr-0052-khieu-nai-khong-can-ma.sql`. Ban đầu mang số `1791801250000`; đổi số, giữ nguyên nội dung, vì staging đã chạy `1797066000000` trước và `node-pg-migrate` không nhận số đứng trước |
| `openapi.yaml` | `POST /public/manual-refund-claims`, `GET /refund-claims/{id}/declaration`, `POST /refund-claims/{id}/link-order`; `RefundClaim` thêm `source`, `orderId` và `paymentReference` có thể null |
| `constraints.md` | `REFUND_CLAIM_MANUAL_MAX_AGE_DAYS` = 30, `REFUND_CLAIM_MANUAL_MAX_OPEN_PER_EMAIL` = 3, `REFUND_CLAIM_MATCH_WINDOW_HOURS` = 3 |
| `errors.md` | Không thêm mã |
| FR | Thêm FR-ORD-41 (khách gửi form), FR-ORD-42 (nhân viên nối đơn) |

## Hệ quả

- Phiếu chưa nối đơn không thuộc thương hiệu nào; thông báo và cảnh báo quá hạn của nó không gắn thương hiệu (ADR-0029),
  cảnh báo gắn máy khách khai.
- Số tiền khách thấy khi tra cứu là số khách khai cho tới khi phiếu được nối đơn.
- Đơn mà hệ thống ghi nhận đã xịt xong hoặc khách không bấm nút vẫn không nối được, đúng quy tắc ADR-0012 và ADR-0007.

**Ngoài phạm vi:** tự nối đơn, tải ảnh giao dịch lên, nút gọi hỗ trợ.
