# ADR-0053 — Hiển thị Wi-Fi ESP đang kết nối

Ngày: 13/12/2026. Người dùng yêu cầu xem tên Wi-Fi của bo trên web, bao gồm mạng chính/dự phòng.

- MQTT telemetry schema version 1 bổ sung object `wifi` tùy chọn, tương thích firmware cũ. Gồm `connected` boolean, `ssid` string tối đa 32 ký tự hoặc null, `role` PRIMARY/BACKUP/UNKNOWN, tùy chọn `rssi_dbm` integer -127..0/null và `channel` integer 1..14/null. connected=true yêu cầu ssid khác null; disconnected yêu cầu ssid=null.
- Firmware `service-test-8` đọc SSID/RSSI/kênh thực từ WiFi khi gửi telemetry; role đối chiếu SSID thực với cấu hình, không dùng đích đang thử kết nối làm mạng đã kết nối. Không gửi mật khẩu hoặc tên mạng xung quanh.
- Backend lưu object đã được validation vào sensor_readings, reading_type=WIFI_STATUS ở mức máy; REST sensor-readings hiện có trả payload và measuredAt. Không cần migration hoặc thay đổi cấu trúc REST. Chỉ quyền machine.view được đọc như telemetry khác.
- Chi tiết máy → Thông tin máy hiển thị Wi-Fi của ESP, nhãn Chính/Dự phòng, RSSI và thời điểm ESP báo. Query riêng lấy mẫu WIFI_STATUS mới nhất, tự làm mới mỗi 5 giây; dữ liệu bền vững không phụ thuộc bộ đệm MQTT monitor.
- Thẻ Giám sát MQTT cùng trang cũng hiện dòng Wi-Fi của ESP này, dùng chung component và query với Thông tin máy.
- Khi máy không ONLINE, API lỗi hoặc mẫu quá 120 giây/có thời gian tương lai bất thường, chỉ hiển thị thông tin gần nhất và cảnh báo chưa xác nhận kết nối hiện tại. Không tự suy rằng SSID cũ vẫn đang kết nối. Firmware cũ chưa gửi wifi thì ghi chưa có dữ liệu.
- SSID là văn bản không tin cậy: React render text, không innerHTML. Object Wi-Fi chỉ giữ các trường đã khai báo; không lưu trường password ngoài schema.
- Cần deploy API/web và nạp firmware mới để xuất hiện tên mạng. Lưu code hoặc deploy web không tự cập nhật firmware.
