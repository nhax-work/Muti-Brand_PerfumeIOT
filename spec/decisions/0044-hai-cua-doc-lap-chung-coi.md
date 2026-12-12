# ADR-0044 — Hai cửa độc lập dùng chung một buzzer

Ngày: 2026-12-11. Người dùng yêu cầu hai cửa vật lý, mỗi cửa một bộ cảm biến từ; app phải phân biệt cửa nào mở, một còi chung. Quyết định này thay phần một đầu vào P06 của ADR-0043, giữ nguyên quyền mở chung theo máy.

**Cấu hình lắp tạm hiện tại:** mới có cảm biến P10. `PCF_DOOR1_ENABLED=0`, `PCF_DOOR2_ENABLED=1`: chỉ giám sát P10 (`inputMask=0x0100`), P06 để trống, Serial hiện DISABLED và telemetry bỏ trường door_1_open (app UNKNOWN). P10 mở/lỗi đọc vẫn chặn tải và dùng còi P07 với quyền chung. Khi lắp P06, bật cờ cửa 1 và nạp lại; trở về mask 0x0140. Không kéo P06 xuống GND khi cờ còn tắt. Phần mô tả hai cửa dưới đây áp dụng khi đã bật đủ hai cảm biến.

## Chân nối và logic

- PCF8575 P06 (bit 6) là cảm biến cửa 1; P10 (bit 8, không phải P01) là cảm biến cửa 2. Mỗi tiếp điểm riêng về GND: kín khi cửa đóng, hở khi mở. Không nối tiếp hoặc song song hai tiếp điểm với nhau.
- P07 (bit 7) điều khiển một tầng đệm còi kích LOW, tương thích tín hiệu 3,3 V. P00–P05 vẫn dành cho năm van và EXP_READY.
- Mỗi cửa debounce 30 ms độc lập. Bất kỳ cửa nào mở hoặc đọc I2C lỗi đều ngăn chạy tải. Một còi kêu khi ít nhất một cửa mở và lease quyền mở chung đã hết/không có; quyền web hợp lệ chỉ tắt cảnh báo trái phép, không cho bơm/van chạy với cửa mở.
- Driver chỉ loại hai bit đầu vào khỏi so sánh readback (`0x0140`); van, READY, buzzer và các bit còn lại vẫn kiểm tra. Đổi trạng thái một cảm biến không được tạo READ_MISMATCH giả, lỗi đầu ra thật vẫn khóa tải.

## Dữ liệu và app

- `door_open` tiếp tục là OR hai cửa cho tương thích điều kiện bán và an toàn hiện có.
- `door_alarm` bổ sung tùy chọn `door_1_open`, `door_2_open`, `inputs_valid`. Khi không có cảm biến/đọc lỗi/thiếu trường, backend ghi trạng thái riêng UNKNOWN, không suy đóng từ false mặc định. Payload hợp lệ có cả hai cửa phải nhất quán với `door_open`.
- Sự kiện DOOR_OPENED/DOOR_CLOSED chỉ ghi khi có mẫu hợp lệ, kèm `payload.door_number` 1 hoặc 2 và snapshot cả hai cửa. ISR/lúc chạy tải không ghi flash hay gọi mạng; sự kiện được xếp hàng khi đã dừng tải như ADR-0043.
- Backend lưu DOOR_1_OPEN và DOOR_2_OPEN (numeric 1/0/null) ngoài DOOR_OPEN/DOOR_ALARM. Không đổi schema DB.
- GET catalog kiosk bổ sung tùy chọn `doors`: hai phần tử `{doorNumber, status: OPEN|CLOSED|UNKNOWN, measuredAt}`. Backend cũ thiếu trường vẫn được Android hỗ trợ. Số đo quá MACHINE_OFFLINE_SEC hoặc máy không ONLINE trả UNKNOWN.
- Android hiển thị từng cửa trong màn Cài đặt và màn tạm ngưng; khi lỗi mạng không dùng cache cũ làm trạng thái hiện tại. Web quản trị Telemetry có tên cửa và nhãn mở/đóng/chưa rõ riêng.

## Áp dụng

Cần deploy backend/web, cập nhật APK và nạp nguyên sketch mới. Đấu hai cảm biến riêng vào P06/P10 trước khi nạp bản mặc định bật cảm biến. Chưa đấu P10 sẽ bị hiểu là cửa 2 mở và chặn tải. Không dùng số thứ tự chân socket PCB thay nhãn P06/P10/P07 trên module. Chưa có bằng chứng thử nghiệm phần cứng thật trong lần sửa code này.
