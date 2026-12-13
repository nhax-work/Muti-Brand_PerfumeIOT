# ADR-0055 — Bằng chứng khi lệch số lượng tiếp nhận

Ngày: 2026-12-13. Người dùng yêu cầu và xác nhận bắt buộc có ít nhất một ảnh/video khi số lượng thực
nhận khác số lượng khai báo, kể cả nhận 0 chai. Áp dụng cho những lần tiếp nhận mới; phiếu lịch sử
không bị yêu cầu bổ sung hồi tố.

Inventory/Super Admin tải tối đa 3 tệp trong lúc khai báo DECLARED. Ảnh JPEG/PNG/WebP tối đa 5 MiB được
giải mã và chuẩn hóa WebP như ảnh khai báo; video MP4/MOV tối đa 50 MiB phải có container và track video
hợp lệ theo bộ kiểm tra định dạng. Không tin MIME/đuôi tệp. Video không chuyển mã; khả năng phát tùy codec
trình duyệt. Bằng chứng lưu cùng khai báo, dùng kho media đã có, URL ngẫu nhiên theo từng tệp như ảnh
khai báo. Không nhận URL do người dùng nhập thay cho tệp.

API tiếp nhận khóa khai báo, kiểm tra có bằng chứng đã tải rồi mới tạo lô/chai trong transaction.
Không cho sửa/xóa bằng chứng sau tiếp nhận; lưu audit khi thêm/xóa. Brand chỉ xem khai báo/bằng chứng
của thương hiệu mình qua luồng danh sách đã phân phạm vi, Inventory xem và đối soát các khai báo.

UI hiện ô bằng chứng khi lệch số lượng; khi xem phiếu có thể mở ảnh hoặc phát video. Lệch riêng dung
tích giữ luật ghi chú hiện tại. Cần migration `1797148800000_shipment-discrepancy-evidence.sql` trước khi
deploy API/web.

App nhân viên cũng gửi được bằng chứng ở màn Tiếp nhận lô hàng, chỉ nhận ảnh (chụp hoặc chọn thư viện); video gửi từ
web. Ảnh tải lên trước rồi mới gọi tiếp nhận; lỗi giữa chừng thì ảnh đã tải được giữ lại, không gửi trùng.

Cấu hình reverse proxy phải cho phép multipart 50 MiB cộng overhead nếu đang đặt giới hạn nhỏ hơn.
