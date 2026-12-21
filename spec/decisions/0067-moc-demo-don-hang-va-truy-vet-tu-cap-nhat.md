# ADR-0067 — Mốc demo đơn hàng và truy vết tự cập nhật

Ngày: 20/12/2026. Trạng thái: chấp nhận theo yêu cầu người dùng.

Thanh toán QR giữ 300 giây, xác nhận sẵn sàng giữ 30 giây. TTL lệnh là 15 giây;
chờ ACK tách riêng 10 giây; sau ACK có 15 giây bấm nút và 15 giây chờ thêm kết quả.
Không nhận kết quả sau tổng 30 giây từ ACK thì lệnh UNKNOWN, đơn cần kiểm tra thủ công.
PRESS_TIMEOUT nhận sau ACK vẫn là FORFEITED, không phải lỗi cần hoàn tiền.

Chờ lượt tối đa 20 giây từ lúc sẵn sàng: lấy mốc sớm hơn giữa lần khách xác nhận và
`paid_at + READY_CONFIRM_MAX_SEC`. Khi chưa xác nhận thì dùng mốc tự sẵn sàng.
Khách không bấm vì vậy có đủ 30 giây xác nhận và 20 giây chờ lượt, tổng 50 giây.
Xác nhận muộn không gia hạn mốc đã tự bắt đầu. Scheduler và API trạng thái kiosk dùng cùng quy tắc.
Mốc chờ lượt chỉ áp dụng khi đơn còn PAID, không cắt ngang lệnh đã tạo.

Danh sách đơn, hàng chờ kiểm tra, chi tiết, lịch sử, lệnh xịt và ngăn truy vết lấy dữ liệu
mỗi ORDER_MONITOR_POLL_SEC (1 giây), ngừng lấy định kỳ khi tab ẩn. Chi tiết/truy vết chỉ lấy
khi đang mở; dữ liệu chi tiết không phụ thuộc đơn có còn trong trang danh sách đã lọc hay không.
Truy vết hiển thị cảnh báo kiểm tra thủ công hiện tại và giữ nhật ký audit lịch sử.

Backend và hai kiosk dùng hằng sinh từ spec/constraints.md; ESP nhận press_window_sec qua MQTT.
Đồng hồ bấm trên kiosk dùng pressDeadline do máy chủ trả, không tự suy kết quả từ đồng hồ về 0.
Mẫu hợp đồng khung chuyển sang v2.3 với ID mới, Điều 18 ghi 15 giây. Không cập nhật hay ghi đè
bản v2.2 đã công bố; đây là thay đổi mẫu seed, không chạy seed vào CSDL vận hành.

Kiểm thử: không lỗi chờ lượt trong 30 giây sẵn sàng; hạn 20 giây sau xác nhận và 50 giây
khi không xác nhận; xác nhận muộn không kéo dài hạn; ACK 10 giây độc lập cửa sổ kết quả
30 giây; TTL lệnh 15 giây; PRESS_TIMEOUT không bật cờ; cảnh báo và audit mới tự xuất hiện,
cờ được gỡ thì cảnh báo tự mất; đóng ngăn/ẩn tab dừng poll; kiosk đếm 15 giây theo máy chủ.
