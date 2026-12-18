# Năm công tắc nhận biết bình trên FP2

Mỗi bình sử dụng một công tắc hành trình cần gạt. Đặt công tắc ở giá đỡ để khi lắp bình đúng vị trí, thân hoặc đáy bình ép cần gạt và đóng tiếp điểm COM–NO. Khi lấy bình ra, cần gạt nhả và tiếp điểm mở. Không dùng tiếp điểm NC trong cấu hình này.

| Bình | Chân PCF8575 | Bit |
| --- | --- | --- |
| 1 | P11 | 9 |
| 2 | P12 | 10 |
| 3 | P13 | 11 |
| 4 | P14 | 12 |
| 5 | P15 | 13 |

Với từng công tắc, COM nối GND của bo; NO nối chân trong bảng. Thêm điện trở 10 kΩ từ từng input lên 3V3. Dùng đầu mở rộng sẵn có của FP2, không sửa đường mạch. P06/P10 vẫn dành cho cửa, P07 dành cho còi; P00–P04 vẫn điều khiển van. I²C vẫn dùng SDA GPIO16, SCL GPIO17, địa chỉ 0x20.

Sau khi đấu dây, đặt `#define PCF_BOTTLE_PRESENCE_ENABLED 1` trong cấu hình firmware của máy rồi biên dịch/nạp theo quy trình hiện có. Cấu hình mẫu và fallback mặc định 0 cho máy chưa đấu dây. Bản cập nhật mã nguồn này không tự sửa cấu hình riêng và không tự nạp bo.

Gửi `SHOW` qua Serial 115200 baud để xem `BOTTLES enabled=1` và năm trạng thái. Lắp/tháo riêng từng bình phải chỉ đổi đúng vị trí đó. LOW sau chống dội = PRESENT; HIGH = ABSENT; UNKNOWN là mẫu chưa ổn định hoặc không còn hợp lệ.

MQTT topic telemetry hiện có thêm dữ liệu tùy chọn trong từng slot:

```json
{
  "slot_number": 1,
  "actuator_status": "IDLE",
  "bottle_presence": {
    "state": "PRESENT",
    "sample_valid": true,
    "sample_age_ms": 0
  }
}
```

Admin: mở máy → Giám sát MQTT → Trạng thái 5 bình. Kiosk Android: giữ logo để vào cấu hình, nhập PIN ở bản build có `KIOSK_SETTINGS_PIN`; xem Trạng thái bình · MQTT. Cả hai hiện Có bình / Không có bình / Chưa xác định. Trạng thái không xuất hiện ở màn mua hàng.

Bảng giám sát MQTT trên admin ghi rõ mã máy, loại bản tin và nội dung bằng nhãn tiếng Việt/Anh, thay cho JSON thô. Bản tin thông số máy hiển thị nguồn điện, Wi-Fi, cửa/còi, driver và trạng thái từng bình/cụm chấp hành khi thiết bị có gửi; chẩn đoán PCF/I²C và tuổi mẫu nằm trong mục chi tiết. Các dòng lịch sử phản ánh thời điểm nhận bản tin, không phải trạng thái hiện tại; bản tin bị từ chối hoặc xử lý lỗi không được dùng xác nhận trạng thái máy. Cần cập nhật backend để bộ đệm giám sát ghi nhận các trường bổ sung; dữ liệu trong bộ đệm cũ không tự bổ sung thông số còn thiếu.

Web phân biệt Cửa 1 (P06) và Cửa 2 (P10) ngay trong tổng quan và nội dung bản tin; không suy trạng thái riêng từ `door_open` tổng hợp. Kiosk cũng hiển thị riêng hai cửa và có mục **Thông số máy · MQTT** trong cấu hình: firmware, phiên bản cấu hình ESP báo, chế độ máy, uptime, nguồn điện, Wi-Fi, driver, còi và năm cụm chấp hành. Trường `diagnostics` tùy chọn trong catalog dùng cùng heartbeat/telemetry đã lọc với web, không trả log lệnh/token/chữ ký. Mất broker, sai serial, lỗi API hoặc dữ liệu quá hạn thì các thông số trực tiếp thành Chưa xác định; tuổi bản tin tính từ giờ nhận trên server cộng thời gian đã chờ tại kiosk. Backend cũ không trả diagnostics vẫn đọc được catalog, thông số thiếu hiển thị Chưa xác định. Cần cập nhật backend/web và cài lại APK mới để có đủ giao diện này.

ESP đọc input theo chu kỳ 25 ms khi vòng điều khiển được phục vụ và chống dội 100 ms. Mẫu cũ quá 100 ms hoặc lỗi đọc thành UNKNOWN. Thay đổi bình gửi telemetry khi mạng được phục vụ, giới hạn một lần mỗi giây; giữ lịch telemetry định kỳ hiện có khi không đổi. Admin tự cập nhật mỗi 5 giây, kiosk dùng chu kỳ tải catalog hiện có. Trong lượt xịt khách không gọi mạng; tín hiệu được gửi sau lượt.

Tiếp điểm chỉ xác định có vật ép cần gạt; không xác định đúng loại chai, còn dung dịch hay không, hoặc bơm có chạy thật. Không tự trừ tồn kho, đổi chai đang lắp, khóa bán hoặc dừng lượt xịt theo tín hiệu này.

Đặc tả phần bổ sung: [ADR-0060](../spec/decisions/0060-hien-thi-nam-cong-tac-binh.md). Cần kiểm tra lắp/tháo năm bình trên bo thật sau khi nạp.
