# ADR-0063 — Thông số MQTT dễ đọc và hai cửa độc lập trên web/kiosk

Ngày: 18/12/2026. Theo yêu cầu người dùng: nội dung MQTT phải có mã máy và thông số dễ đọc, phân biệt Cửa 1/Cửa 2, kiosk hiển thị thông số máy tương ứng với web. Mở rộng ADR-0044 và phần hiển thị của ADR-0060 về công tắc bình.

## Quyết định

- Web ghi rõ máy, loại bản tin, chiều truyền và kết quả xử lý. Nội dung dùng nhãn Việt/Anh, trạng thái và đơn vị; không in JSON thô. Dòng tóm tắt có thể mở để xem đầy đủ thông số, chẩn đoán PCF/I²C và mẫu công tắc.
- Cửa 1 ở P06 và Cửa 2 ở P10 được hiển thị độc lập ngay trong tổng quan và bản tin. Không suy trạng thái riêng từ `door_open` tổng hợp. Mẫu thiếu, lỗi đọc hoặc cảm biến không có thì UNKNOWN; telemetry mới thiếu cả `door_alarm` cũng ghi UNKNOWN cho hai cửa để không giữ xác nhận cũ.
- Bộ đệm giám sát chỉ bổ sung các trường cho phép đã có trong telemetry: thời điểm bản tin, nguồn điện, Wi-Fi, cửa/còi, driver và từng cụm chấp hành. Không giữ payload tùy ý, mật khẩu, token hoặc chữ ký. Trạng thái cụm chấp hành do firmware báo không xác nhận hoạt động cơ học của bơm/van.
- `KioskCatalog` thêm `diagnostics` tùy chọn gồm thời điểm quan sát trên server, trạng thái broker, heartbeat và telemetry được chấp nhận gần nhất của đúng serial. Mỗi báo cáo chỉ có thời điểm server nhận và các trường đã lọc như web; không trả lịch sử lệnh hay phiên TEST. Không thêm quyền điều khiển.
- Kiosk hiển thị thông số này trong màn cấu hình hiện có: firmware, phiên bản cấu hình ESP báo, chế độ, uptime, nguồn điện, Wi-Fi, driver, còi và các cụm chấp hành; hai cửa và năm bình giữ các nhãn riêng. Không thêm thông số kỹ thuật vào màn mua hàng.
- Chỉ coi tín hiệu là mới khi catalog đúng serial, máy ONLINE, broker CONNECTED, API không lỗi và báo cáo chưa quá MACHINE_OFFLINE_SEC. Tuổi báo cáo dùng chênh lệch đồng hồ server lúc nhận/lúc quan sát, cộng thời gian đã chờ tại kiosk; không dùng giờ ESP để xác nhận độ mới. Heartbeat và telemetry hết hạn độc lập. Các panel tự đánh giá lại mỗi 5 giây.

## Tương thích và giới hạn

Backend cũ không có `diagnostics` vẫn đọc được catalog; thông số chưa có hiển thị Chưa xác định. Bộ đệm MQTT hiện có bị xóa khi backend khởi động lại và chỉ thuộc tiến trình đang nhận MQTT, như web; không phải lịch sử lưu bền. Không bổ sung migration, thay schema MQTT, điều khiển tải hoặc interlock bình. Cần cập nhật backend/web và APK kiosk để dùng phần hiển thị mới.

Endpoint catalog hiện công khai theo serial. Các thông số chẩn đoán được công khai theo cùng cơ chế này, gồm SSID, cường độ Wi-Fi và mã lỗi phần cứng; không trả thông tin xác thực, địa chỉ broker hoặc log lệnh. PIN màn cấu hình kiosk chỉ giới hạn truy cập giao diện tại máy, không thay thế xác thực API.

## Kiểm chứng

Unit test xác minh cùng nguồn dữ liệu với web, cô lập serial, không đưa lệnh/token/chữ ký vào catalog và giữ giá trị 0/false. Test web xác minh hai cửa độc lập, nội dung có nhãn và mở chi tiết. Test Flutter kiểm tra hai cửa, năm bình, thông số máy, bản dịch, backend cũ, broker/API lỗi, sai máy và báo cáo hết hạn. Test tích hợp hai cửa bổ sung trường hợp telemetry thiếu `door_alarm`; cần PostgreSQL test đang chạy. Ảnh xem trước dùng dữ liệu thử, không xác nhận tín hiệu từ phần cứng thật.
