# ADR-0052 — Công tắc slot, lịch sử kết nối và thời gian TEST

Ngày 12/12/2026. Theo yêu cầu vận hành sau ADR-0051. Đổi số ADR để giữ các ADR-0049/0050 mới từ dev.

- `UNAVAILABLE` còn được dùng cho slot trống/chưa lắp chai nên không đủ để biểu diễn việc admin chủ động tắt. Thêm `machine_slots.admin_enabled`, mặc định true. Công tắc từ quản lý máy cập nhật cột này và trạng thái phục vụ. Migration khôi phục lần bật/tắt cuối từ audit cho dữ liệu có sẵn.
- Slot bị tắt không được chào thuê, lấy bảng giá, tạo checkout hoặc bắt đầu thanh toán mới. Kiểm tra lại trong transaction có khóa slot để trang brand cũ không vượt qua. Đổi/chuyển slot cũng kiểm tra công tắc. Công tắc được xét khi bán, tạo cấu hình ESP và báo cáo sơ đồ slot; luồng tồn kho thay đổi status không tự bật lại nó. Hợp đồng và thanh toán đã ghi nhận không bị xóa.
- Bỏ hai ô nhà cung cấp và mã phiếu bảo hành trên form tạo/gửi bảo hành. API vẫn đọc thông tin lịch sử và tương thích client cũ; nhà cung cấp trở thành tùy chọn ở CSDL. Các nhóm phiếu khác vẫn không nhận trường bảo hành.
- Tự ghi sự kiện SERVER vào `device_events` khi UNSTABLE/OFFLINE, khi heartbeat trở lại và khi uptime giảm. Có giờ phát hiện, heartbeat cuối, khoảng cách heartbeat, ngưỡng và bằng chứng. Mỗi lần chuyển trạng thái ghi một lần, cùng transaction với trạng thái máy.
- `CONNECTION_LOST` không khẳng định mất điện. Uptime giảm chỉ cho biết bộ đếm được khởi động lại; mất nguồn, reset thủ công và một số lỗi đều có thể gây ra. Nguyên nhân mặc định UNKNOWN. Không dùng mất heartbeat làm phép đo mất điện chính xác.
- Xem tại **Chi tiết máy → Telemetry / sự kiện → Sự kiện thiết bị**. Tự đọc lại mỗi 5 giây; có phân trang và mở rộng chi tiết. Đây là lịch sử bền vững trong DB, khác bộ đệm MQTT trong RAM.
- Các ô nhập thời gian TEST (mỗi lượt REPEAT, tổng REPEAT, PRIME; thêm xịt một lượt trên app từ dev) khởi tạo 0. Người dùng nhập rồi mới chạy; 0/để trống không tự biến thành chạy vô hạn. Chỉ lấy chữ số thập phân đầu tiên, không làm tròn tăng: 1.19 → 1.1, 1.000 → 1. Nhận dấu phẩy và dấu chấm. Mỗi lượt REPEAT hoặc xịt thử riêng 0.1–3.4 giây, tổng 0.1–3600, PRIME 0.1–60. Chọn đến khi Dừng vẫn cần nhập thời gian mỗi lượt. Chạy liên tục riêng vẫn có xác nhận.
- Xịt thử một lượt trên web/app có ô thời gian riêng mặc định 0. Dùng REPEAT với `runForMs = durationMs + 250`, kết thúc trước khoảng nghỉ 500 ms để không có lượt thứ hai. Thử nút tiếp tục lấy cấu hình slot; không sửa mặc định 100 ms trên bo hoặc giá trị thời gian đã lưu. API/USB vẫn có thể dùng mili giây; giới hạn một chữ số là quy tắc nhập trên web/app.

Triển khai migration trước API mới, rồi admin web và app Staff. Không cần nạp lại ESP cho các thay đổi này. Không reset/seed DB cloud.
