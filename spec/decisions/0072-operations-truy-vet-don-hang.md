# ADR-0072 — Operations Staff truy vết đơn hàng trên máy phụ trách

Operations Staff cần xem đủ diễn biến thanh toán, lệnh xịt, kết quả thiết bị, tồn kho,
hóa đơn và nhật ký liên quan đến đơn để xử lý sự cố. Cấp quyền riêng `order.trace`
cho Operations Staff và Platform Super Admin bằng migration và seed.

`GET /audit-logs/order-trace/{orderId}` nhận `audit.read` hoặc `order.trace`, đồng thời
áp dụng `InMachineScope('order', 'orderId')` theo ADR-0070. Operations chỉ đọc đơn trên
máy hiện do mình phụ trách. Khi đổi người phụ trách, người cũ mất quyền, người mới
xem được lịch sử ngay; máy chưa phân công chỉ Super Admin truy vết được.

Web hiện nút Truy vết theo hai quyền trên, giữ đầy đủ các bảng và mốc thời gian kèm MQTT.
Danh sách đơn và các API MQTT tiếp tục dùng phạm vi máy hiện có. Không cấp `audit.read`
cho Operations; tìm kiếm nhật ký toàn hệ thống vẫn yêu cầu `audit.read`.
Brand Admin và Inventory Staff không được cấp `order.trace`.

Không đổi đường dẫn, schema phản hồi, luồng kiosk hay firmware.

Kiểm thử: Operations mở truy vết đầy đủ; chặn người không có quyền, máy ngoài phạm vi,
máy chưa phân công và nhật ký chung; đổi người phụ trách có hiệu lực với phiên hiện tại;
Super Admin vẫn truy vết được; giao diện hiển thị nút theo quyền.
