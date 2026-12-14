# ADR-0060 — Hiển thị năm công tắc nhận biết bình

Phạm vi triển khai theo yêu cầu người dùng ngày 15/12/2026: chỉ hiển thị trạng thái bình, giữ nguyên bo FP2 và luồng xịt. Phần giám sát bơm, van và nút đã được rút khỏi yêu cầu.

## Kết nối và firmware

Năm công tắc hành trình độc lập sử dụng PCF8575 có sẵn trên FP2, P11–P15 (bit 9–13). COM nối GND, NO nối input tương ứng; mỗi input kéo lên 3V3 bằng điện trở 10 kΩ. Giá đỡ phải để bình đang lắp ép công tắc: tiếp điểm đóng/LOW = có bình, nhả/HIGH = không có bình. Không đưa 12 V vào input.

`PCF_BOTTLE_PRESENCE_ENABLED=1` chỉ bật sau khi đấu dây. Mặc định 0 giữ tương thích máy chưa lắp công tắc. Các bit input luôn được ghi HIGH và loại khỏi phép so sánh mức output PCF, tránh việc có bình làm khóa driver. Chân van, READY, hai cửa và còi giữ nguyên.

Đọc mỗi 25 ms khi vòng điều khiển được phục vụ, chống dội 100 ms, UNKNOWN khi khởi động, tiếp điểm đang dội, đọc lỗi hoặc mẫu quá 100 ms. Công tắc chỉ phản ánh sự hiện diện, không đo dung tích và không ghi đè tồn kho. Không bổ sung interlock bình trong thay đổi này.

## Mở rộng tương thích ngược

Telemetry schema_version=1 thêm `slots[].bottle_presence` tùy chọn gồm `state` (PRESENT/ABSENT/UNKNOWN), `sample_valid` và `sample_age_ms` (số nguyên không âm hoặc null trước mẫu đầu tiên). PRESENT/ABSENT bắt buộc mẫu hợp lệ, tuổi không quá 100 ms.

Backend lưu loại số đo BOTTLE_PRESENCE theo slot: numeric_value là 1/0/null. Khi slot có trong telemetry nhưng không kèm trường mới, ghi UNKNOWN để tránh dùng trạng thái từ firmware cũ. Không cần migration vì sensor_readings đã hỗ trợ reading_type dạng chuỗi.

REST KioskCatalog thêm `bottles` tùy chọn gồm tối đa năm `{slotNumber,status,measuredAt}`. Máy không ONLINE, chưa có dữ liệu hoặc số đo quá MACHINE_OFFLINE_SEC đều trả UNKNOWN. Đây là trạng thái hiện diện không nhạy cảm, được lấy cùng catalog như trạng thái cửa hiện tại; không thêm quyền điều khiển hoặc thông tin đăng nhập.

Admin hiển thị trong thẻ MQTT, chỉ dùng các trường bình nằm trong allowlist. Kiosk Android hiển thị trong màn cấu hình hiện có, sau cổng PIN ở bản build có KIOSK_SETTINGS_PIN; không thêm vào màn khách hàng. Giao diện hiện Có bình / Không có bình / Chưa xác định và hạ trạng thái về chưa xác định khi dữ liệu cũ hoặc lỗi kết nối.

Firmware đánh dấu thay đổi và gửi telemetry khi vòng mạng được phép chạy, tối đa một lần mỗi giây. Lượt khách đang xịt vẫn ưu tiên kiểm tra driver/timer và không gọi mạng; cập nhật được gửi sau lượt. Thay đổi này không cam kết thời gian cập nhật khi mạng bị chặn và không xác nhận đã thử trên bo thật.

## Kiểm chứng

Kiểm thử C++ bằng static_assert: năm bit độc lập, chống dội, mẫu lỗi/cũ, phục hồi và tràn millis. Driver giả lập kiểm cả năm input cùng hai cửa, còi và lỗi output thật. Kiểm thử backend xác minh schema, lưu số đo, catalog, firmware cũ và offline; kiểm thử giao diện xác minh trạng thái riêng từng bình và dữ liệu cũ. Biên dịch firmware với cấu hình mẫu bật cảm biến; không dùng cấu hình riêng hoặc nạp bo.
