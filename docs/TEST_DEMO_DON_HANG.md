# Kịch bản demo thời gian đơn hàng

Theo ADR-0067. Backend và kiosk phải được triển khai cùng bộ cấu hình mới; ESP nhận cấu hình MQTT
với `press_window_sec = 15`. Thanh toán QR vẫn 300 giây; tự sẵn sàng vẫn 30 giây.
Mở trang Đơn hàng, chi tiết đơn và Truy vết để xem dữ liệu tự cập nhật mỗi 1 giây.

Để test riêng timeout lệnh, giữ heartbeat và chỉ chặn loại phản hồi tương ứng trong simulator/test.
Ngắt cả broker trước khi có lệnh sẽ đi luồng chờ lượt, không phải luồng lệnh đã tạo nhưng gửi lỗi.

| Luồng | Thao tác và mốc đếm | Kết quả mong đợi |
|---|---|---|
| Bình thường | Thanh toán, chạm sẵn sàng, bấm đúng nút trong 15 giây từ ACK | DISPENSED khi nhận RESULT thành công, không cảnh báo |
| Không bấm sẵn sàng | Thanh toán, chờ 30 giây | Máy tự tạo lệnh khi có thể phục vụ; không lỗi ở giây 20 |
| Chờ lượt sau xác nhận | Chạm sẵn sàng nhưng máy không phục vụ được | 20 giây từ lần xác nhận: FAILED / QUEUE_TIMEOUT, có cảnh báo |
| Chờ lượt không xác nhận | Không chạm sẵn sàng, giữ máy không phục vụ được | 30 + 20 = 50 giây từ thanh toán: FAILED / QUEUE_TIMEOUT |
| Xác nhận muộn | Sau giây 30 mới xác nhận khi máy vẫn kẹt | Hạn vẫn ở giây 50 từ thanh toán, không cộng thêm 20 từ lần bấm muộn |
| Đã tạo, publish lỗi | Cho tạo lệnh rồi giữ publish thất bại | 15 giây từ tạo lệnh: EXPIRED; đơn FAILED / CMD_EXPIRED và có cảnh báo |
| Gửi nhưng không ACK | Giữ SENT, chặn ACK và kết quả | 10 giây từ gửi: UNKNOWN và cần kiểm tra thủ công |
| ACK nhưng mất kết quả | Cho ACK, chặn RESULT và REJECT | 15 + 15 = 30 giây từ ACK: UNKNOWN và có cảnh báo |
| ACK muộn | ACK ở giây 9 từ gửi, sau đó chặn kết quả | Chưa UNKNOWN ở giây 10; UNKNOWN ở giây 39 từ gửi |
| Không bấm nút, mạng ổn định | Cho ACK, giữ heartbeat mới và MQTT ổn định, không bấm | Khoảng 15 giây từ ACK: FORFEITED, không cảnh báo kiểm tra thủ công |
| Mất MQTT sau ACK | Cho ACK rồi mất kết nối; backend nhận Last Will hoặc phát hiện heartbeat gián đoạn | Nhịp quét kế tiếp đưa lệnh UNKNOWN, kiosk hiện sự cố, web giữ cảnh báo |
| Mạng nối lại rồi gửi bù PRESS_TIMEOUT | Sau ca mất MQTT, cho ESP gửi lại PRESS_TIMEOUT | Không đổi thành FORFEITED, không gỡ cờ kiểm tra |
| Rớt mạng ngắn | ESP test-11 đánh dấu connection_interrupted dù máy chủ hiện ONLINE | PRESS_TIMEOUT đi UNKNOWN/cần kiểm tra, không quy bỏ lượt |
| Lỗi thiết bị | ESP gửi REJECT lỗi hoặc RESULT thất bại | Bật cảnh báo khi backend xử lý, không đợi hết timeout |
| Kết quả về muộn | Sau UNKNOWN cho gửi RESULT thật | Đơn cập nhật theo kết quả thật; không tạo lệnh thứ hai |
| Thanh toán sai/thừa | Webhook lệch tiền hoặc giao dịch chuyển thêm | Cờ kiểm tra bật ngay khi webhook được xử lý |
| QR hết hạn | Không trả tiền trong 300 giây từ tạo đơn | EXPIRED, không tự bật kiểm tra thủ công |

Các tổng mẫu khi máy rảnh, gửi/ACK nhanh, không chạm sẵn sàng: không ACK khoảng 30 + 10 = 40 giây;
ACK nhưng không có kết quả khoảng 30 + 30 = 60 giây; không bấm nút và nhận PRESS_TIMEOUT khoảng
30 + 15 = 45 giây. Nếu chạm sẵn sàng ngay thì bỏ 30 giây đầu. Các nhánh không cộng dồn với nhau.

Kiểm tra web: cảnh báo xuất hiện trong danh sách, chi tiết và truy vết đang mở mà không tải lại trang;
audit mới xuất hiện; sau xử lý gỡ cờ thì cảnh báo tự mất, audit cũ vẫn còn. Bộ lọc và trang đang xem
giữ nguyên. Đóng ngăn thì dừng poll ngăn đó; ẩn tab thì dừng poll định kỳ, quay lại thì cập nhật tiếp.
Kiosk dùng pressDeadline của máy chủ; đồng hồ về 0 không tự kết luận xịt thất bại.

Thời gian thực tế cộng độ trễ mạng, xử lý và nhịp quét backend 1 giây, rồi nhịp poll giao diện 1 giây.
Test tự động kiểm tra ngay trước hạn 1 ms và đúng hạn để không phải chờ thật cho từng timeout.
