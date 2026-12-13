# ADR-0056: Ảnh xác nhận hoàn tất nạp và checklist trên web

Ngày: 2026-12-13. Áp dụng theo yêu cầu của chủ dự án.

- Hoàn tất phiếu nạp cần ít nhất 1 và tối đa 3 ảnh JPEG/PNG/WebP, mỗi ảnh không quá 5 MB. App cho chụp camera hoặc chọn thư viện; web chọn ảnh từ thiết bị.
- Web hiển thị 4 bước tương ứng app: mở máy an toàn, tháo/đối chiếu chai cũ nếu có, lắp đúng khớp nối/không rò, đóng cửa và kiểm đèn. Phải xác nhận đủ trước khi gửi. Giữ cổng xác nhận đã test máy trước checklist, mã tem và tem nguyên vẹn.
- `POST /refill-sessions/{id}/close` nhận multipart: `payload` là JSON theo `RefillSessionClose`, `photos` là các tệp ảnh. JSON đơn thuần không đủ để hoàn tất. Cần triển khai API và cập nhật web/app cùng đợt.
- Máy chủ kiểm nội dung ảnh, mã hóa lại WebP, bỏ metadata; lưu ảnh bằng driver MediaStorage hiện có, khóa đối tượng ngẫu nhiên theo phiếu. `completion_photo_urls` lưu cùng transaction lắp chai, hoàn tất phiếu và audit. Request lỗi dọn ảnh vừa ghi, không đổi phiếu.
- Ảnh hiện trong lịch sử nạp ở web/app. Dữ liệu phiếu theo phạm vi thương hiệu hiện có; các URL ảnh dùng kho media hiện có của hệ thống. Đây là ảnh do người nạp cung cấp, không phải bằng chứng độc lập từ camera giám sát (ADR-0032); không áp quyền cấm người tự nạp tải hình camera lên cho ảnh tự chụp này.
- Phiếu cũ giữ mảng rỗng, không bổ sung dữ liệu giả. Không sửa ảnh sau hoàn tất.
- Migration `1797235200000_refill-completion-photos.sql` cần chạy trước API mới.

Kiểm thử: `refill-completion.test.ts`, `test_inv_refill_sessions.test.ts`, `ShipmentsPage.test.tsx` và kiểm thử app xác nhận ảnh/camera.
