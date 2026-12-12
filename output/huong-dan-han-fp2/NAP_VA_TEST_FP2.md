# Nạp và thử bo USB20-HCT-FP2

Dùng `arduino/ScentStationValveDevice/ScentStationValveDevice.ino`, không dùng các sketch trong `arduino/bench/` cho bo FP2.

## Nạp lần đầu

1. Rút nguồn 12 V, tháo jumper JP5. Chưa nối bơm, van.
2. Có thể nạp riêng ESP32 ngoài bo. Board: ESP32 Dev Module (`esp32:esp32:esp32`), ESP32 Arduino core 3.3.12.
3. Thư viện: ArduinoJson 7.4.3, ArduinoMqttClient 0.1.8, Crypto 0.4.0.
4. Giữ cấu hình riêng trong `config.h`; không chia sẻ mật khẩu hoặc khóa. Không dùng Erase All Flash nếu thiết bị đã có dữ liệu cần giữ.
5. Chọn đúng cổng COM và Upload. Nếu chưa nhận module PCF8575, boot sẽ báo `VALVE FAULT`; kết nối đúng module rồi reset khi chuẩn bị thử bo.

## Kiểm tra phần cứng trước khi thử tải

- Đã đo đầu ra buck/J5 đúng 5,0 V và không chạm chập nguồn. ESP32 đúng chiều socket.
- PCF8575 dùng 3,3 V, địa chỉ 0x20, SDA GPIO16, SCL GPIO17. P00–P05 nối đúng JPCF1.
- Lắp cầu chì F1. JSTOP1 nối kín (jumper chỉ dùng thử khi chưa có công tắc NC).
- Chỉ một nguồn 5 V: USB thì tháo JP5; nguồn buck thì rút USB trước khi gắn JP5. Khi cần USB để gửi lệnh test, để JP5 tháo; có thể cấp 12 V cho phần tải sau khi kiểm tra nguồn, USB cấp phần logic.
- Chưa xác nhận được an toàn phần đấu 220 V qua các ảnh trước. Không cấp điện tổ ong nếu đầu AC còn hở hoặc chưa kiểm tra đấu dây/tiếp đất.

## Thử một kênh

Serial Monitor: 115200 baud, kết thúc dòng Newline.

Gửi lần lượt, chờ phản hồi mỗi lệnh:

```text
SHOW
TEST ON
SET 1 500
RUN 1
```

`RUN 1` chạy bơm và van 1 theo thời gian test (500 ms). Không cần Wi-Fi/backend cho phiên TEST qua Serial. Trong phiên test không phục vụ đơn khách.

Sau khi kết thúc, chờ ít nhất 1 giây rồi nhấn/thả nút 1 để kiểm tra đường nút. Nút chỉ được nhận sau khi đã nhả; mặc định chưa bật TEST thì bấm nút không tự chạy bơm.

Thử riêng đèn: gửi LIGHT 1 1000 (đèn 1 sáng 1 giây, bơm và van tắt). Chờ đèn tắt và ít nhất 1 giây rồi thử LIGHT 2 1000 đến LIGHT 5 1000. RUN và nút nhấn trong TEST cũng bật đèn cùng kênh với bơm; dừng sẽ tắt đèn. Lệnh LIGHT cần PCF8575 khỏe vì dùng chung khóa tải.

Dừng và thoát:

```text
STOP
TEST OFF
```

Thử kênh 2–5 từng kênh bằng SET/RUN tương ứng, không thử năm kênh cùng lúc. Bơm cần có chất lỏng phù hợp; không bắt đầu bằng PRIME dài.

## Đọc lỗi

- `VALVE FAULT`: kiểm tra PCF8575, địa chỉ, SDA/SCL, nguồn 3,3 V; sửa khi ngắt điện rồi reset.
- `TEST blocked: valve driver fault or invalid cycle duration`: driver đã khóa, chu kỳ không hợp lệ hoặc lỗi bộ ngắt; không nối tắt mạch khóa để ép chạy.
- `TEST duration save failed`: lưu NVS lỗi, cần kiểm tra trước khi tiếp tục.
- `durable storage unavailable`: chưa sẵn sàng cho luồng đơn khách. Thiết bị mới có thể chưa có LittleFS; không bật format/erase trên thiết bị đã có dữ liệu cần giữ.
- Không lỗi Serial nhưng tải không chạy: đo 12V_LOAD sau cầu chì, 5 V, 3,3 V, JSTOP1 và tầng driver, không kết luận do firmware ngay.

Ngắt nguồn nếu có nóng nhanh, mùi khét, cầu chì đứt hoặc nguồn sụt. Các kiểm tra mã nguồn và biên dịch không thay thế đo trên bo đã hàn.


## Quét địa chỉ I2C

Sau khi nạp bản có lệnh I2CSCAN, mở terminal và gửi I2CSCAN khi không có lượt chạy. Không cần TEST ON. Lệnh giữ tải tắt và không xóa lỗi. Gửi lại toàn bộ các dòng I2C ACK at 0x..; địa chỉ cấu hình hiện tại là 0x20. Nếu không có ACK, kiểm tra nguồn/bus. Nếu có 0x20 mà vẫn VALVE FAULT, tiếp tục kiểm tra đọc/ghi và các đường P00–P05, không tự bỏ khóa tải.

