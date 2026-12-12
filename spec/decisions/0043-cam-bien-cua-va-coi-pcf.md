# ADR-0043 — Cảm biến cửa và còi qua PCF8575

Ngày: 2026-12-10. Yêu cầu người dùng: cảm biến từ/còi nối PCF; cửa mở khi chưa được web cho phép thì báo còi. Cho phép theo cả phiên bảo trì/nạp chai và nút riêng có thời hạn. Chưa bổ sung chốt khóa điện.

**Cập nhật 2026-12-11:** phần một cảm biến bên dưới được mở rộng bởi ADR-0044: P06 cửa 1, P10 cửa 2, P07 vẫn một còi chung; trạng thái hai cửa độc lập.

- P00–P04 van; P05 EXP_READY giữ nguyên. P06 là đầu vào tiếp điểm khô, cửa đóng kéo xuống GND; P07 điều khiển tầng đệm còi kích LOW, HIGH tắt. Không cấp 12 V vào PCF và không cấp dòng cho còi bằng chân PCF.
- Một ValveDriver sở hữu toàn bộ từ 16 bit. Bit đầu vào P06 luôn được ghi 1 và chỉ bit này được loại khỏi so sánh đọc lại. Các bit van, EXP_READY, còi và chân chưa dùng còn được kiểm tra. Thay đổi còi giữ nguyên van đang chọn; lỗi đầu ra/bus vẫn hạ RUN và giữ khóa.
- Đầu vào debounce 30 ms; chưa có mẫu hoặc đọc lỗi được xem là cửa mở. Cửa mở luôn ngăn chạy tải, dù có quyền mở. Cửa mở giữa lượt chạy vẫn ngắt/latch driver như trước.
- `config.door_access` là lease Ed25519 ký thật, ràng buộc máy và configuration_version, có hạn tối đa 120 giây trên ESP. Không nhận chữ ký development. Không có quyền/mất đồng bộ/lease hết hạn thì còi báo khi cửa mở. Khởi động ESP không khôi phục quyền cũ ngoài lease còn hạn được nhận và kiểm chứng lại.
- Phiên được phép: MAINTENANCE, refill STARTED hoặc maintenance ticket IN_PROGRESS, cùng quy tắc ALR hiện có. Server làm mới lease theo phút khi còn phiên. Thu hồi cấu hình đến sớm sẽ tắt quyền ngay; mất mạng chỉ giữ quyền tới hạn lease cũ.
- Nút riêng: GET/POST `/machines/{id}/door-access`, POST cần machine.operate và reauth; seconds 1–600, 0 thu hồi quyền tạm. Không cấp khi máy offline hoặc có đơn/lệnh đang hiệu lực. HTTP 202 xác nhận server, không xác nhận ESP. Web yêu cầu xem DOOR_ALARM authorized=true trước khi mở.
- Quyền tạm được giữ trong DoorAccessStore thuộc tiến trình API duy nhất theo ADR-0003; restart thu hồi quyền, audit vẫn lưu DB. Không hỗ trợ chạy nhiều API replicas với store này. Khi triển khai nhiều tiến trình phải đổi sang kho lease chung trước. Sau khi server restart/mất mạng, ESP có thể còn lease cũ tối đa 120 giây; UI không được hứa thu hồi vật lý tức thì.
- Quyền tạm dừng tạo đơn; catalog báo bảo trì tạm. Telemetry cửa mở gần nhất cũng chặn tạo đơn để không nhận tiền trong lúc cửa vẫn mở sau khi quyền hết hạn. Không tự thay đổi chế độ vận hành trong DB. Quyền tạm không chấm dứt hay thay thế phiên dịch vụ đang mở.
- Telemetry thêm `door_alarm` (sensor_present, authorized, buzzer_on), lưu reading DOOR_ALARM; trạng thái cửa tiếp tục DOOR_OPEN và các sự kiện DOOR_OPENED/DOOR_CLOSED. Còi báo trạng thái điều khiển, không chứng minh thiết bị phát âm thanh.

Test bơm/van dài qua Serial: `FLOW <slot> <seconds|FOREVER>`. Giữ cutoff từng nhịp, chạy 2000 ms và nghỉ ít nhất 500 ms. Thời gian là tổng thời gian lệnh ON, không gồm nghỉ. Chỉ cho USB TEST tại chỗ; không nhận FLOW qua MQTT. STOP/TEST OFF/cửa mở/lỗi driver ngừng lặp, không tự khôi phục sau reset. Chế độ bán vẫn 2000 ms và không đổi.
