# ADR-0042 — Xịt chẩn đoán từng slot và báo lỗi driver lên cloud

Ngày: 2026-12-09. Phạm vi do người dùng yêu cầu: hoàn thiện xịt chẩn đoán từ web và báo lỗi driver. Cảm biến cửa bổ sung sau; nhập mã nhả chốt khóa hộp để tương lai. Thay đổi đã hiện thực trong workspace, chưa triển khai cloud/nạp bo.

## Quyết định

- Giữ lệnh `DISPENSE`/`DIAGNOSTIC` có chữ ký Ed25519, TTL và token chống lặp. Chẩn đoán chạy đúng một slot trong 2000 ms, không chờ bấm nút, không tạo đơn/doanh thu. RESULT thành công vẫn trừ liều hiệu chuẩn theo ADR-0019. Không suy ra bơm/van cơ khí hoặc lượng giao thực tế chỉ từ RESULT.
- Chỉ nhận chẩn đoán khi máy ONLINE, rảnh, chế độ NORMAL hoặc MAINTENANCE, slot chưa DISABLED và có liều hiệu chuẩn dương. Lệnh khách đang chạy/chờ được ưu tiên. Không tự thử lại khi kết quả UNKNOWN.
- Config MQTT thêm `slots[].diagnostic_enabled` tùy chọn, tách quyền thử slot bảo trì khỏi `enabled` bán hàng. Backend dùng cùng policy khi tạo lệnh và tính quyền này. Firmware cũ bỏ qua trường mới; firmware mới nhận config cũ thì chỉ cho chẩn đoán slot vốn đã enabled. Không tự bật quyền bán để thử một slot bảo trì.
- Firmware bỏ cổng biên dịch legacy `ALLOW_DIAGNOSTIC_COMMANDS` đối với lệnh ký thật. Chẩn đoán luôn kiểm chữ ký thật, kể cả khi bật chế độ unsigned development. Các điều kiện driver, cửa nếu đã cấu hình, lưu trữ, cutoff và watchdog giữ nguyên. Lỗi driver không được xóa/bỏ qua từ web.
- Web xác nhận và xác thực lại trước khi gửi, sau đó theo dõi đúng ID lệnh qua `GET /machines/{id}/diagnostic-dispense/{commandId}`. Endpoint chỉ đọc cần `dispense.diagnostic`, giới hạn đúng máy và loại DIAGNOSTIC, không mở quyền đọc đơn hàng. Chỉ hiện hoàn tất khi trạng thái SUCCEEDED và RESULT.success=true; 202/ACK chưa phải thành công. Người vận hành vẫn phải quan sát bơm, van, tia xịt.
- Telemetry thêm snapshot `driver` tùy chọn: healthy, hard_timeout, fault_code, pcf_expected, pcf_actual, i2c_detail. Driver chung lỗi thì các slot liên quan báo FAULT; backend ưu tiên lỗi driver chung nếu slot còn báo IDLE. Số đọc của WRITE_ERROR/READ_SHORT không được diễn giải như một phép đo PCF thành công.
- Sau khi tải tắt, lỗi mới làm telemetry đến hạn ngay và ghi một sự kiện DISPENSE_ERROR/source=shared_load_driver vào outbox bền mỗi lần khởi động. Sự kiện gửi QoS 1, dùng lại device_event_id khi gửi lại. Không ghi flash/gọi MQTT trong ISR hoặc trong chu kỳ tải đang chạy. USB TEST rảnh vẫn có thể gửi lỗi, không tự chuyển thành phiên phục vụ khách.
- Backend lưu DRIVER_STATUS và ACTUATOR_STATUS, tạo cảnh báo lỗi hiện có theo slot, không tạo lại cảnh báo đang mở khi telemetry gửi lặp. SensorReading REST thêm payload tùy chọn để web hiện FAULT/nguyên nhân thay vì dấu gạch ngang. Không đổi schema DB hoặc thêm migration.

## Tương thích và triển khai

Triển khai backend/web mới, đẩy config mới cho đúng máy, rồi nạp firmware mới. Cấu hình bí mật hiện có được giữ; không cần bật cờ legacy hoặc chuyển sang unsigned. Thoát TEST trước khi thử giao dịch khách. Thử một slot rảnh, quan sát RESULT và tồn kho trước khi thử các slot còn lại.

Giữ DOOR_SENSOR_PIN=-1 cho tới khi lắp và đối chiếu GPIO cảm biến. MC-38 loại tiếp điểm khô, thông mạch khi nam châm gần, hở khi tách, là phương án cho hộp gỗ/nhựa; chưa gán GPIO hoặc thay mạch JSTOP trong thay đổi này. Không thêm opcode/API nhả chốt khóa cửa.

## Kiểm chứng

Test C++ constexpr dùng chính DevicePolicy.h để kiểm cửa, driver, cutoff, chế độ và chữ ký development; build đầy đủ ESP32. Test PostgreSQL kiểm năm slot, chế độ bảo trì, quyền đọc kết quả và snapshot/cảnh báo. Test web kiểm 202/ACK, thành công, lỗi, UNKNOWN, lỗi đọc và nhấn xác nhận trùng. Đây là kiểm chứng phần mềm; nghiệm thu trên bo và cloud sau triển khai còn cần người vận hành thực hiện.
