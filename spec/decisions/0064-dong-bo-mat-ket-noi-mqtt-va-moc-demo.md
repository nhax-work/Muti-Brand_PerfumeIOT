# ADR-0064 — Đồng bộ trạng thái MQTT và giảm thời gian chờ cho demo

**Ngày:** 2026-12-20 · **Trạng thái:** triển khai theo yêu cầu người dùng trong phiên làm việc.

## Vấn đề

MQTT Last Will đã chuyển máy sang `OFFLINE` trong database, nhưng MQTT monitor chỉ xét tuổi
heartbeat nên vẫn có thể hiện `ONLINE`, xác nhận cấu hình và hiển thị cảm biến cũ như còn hiệu lực.
Heartbeat 30 giây, chập chờn sau 60 giây và mất kết nối sau 90 giây khiến việc demo phải chờ lâu.

## Quyết định

- Query monitor đọc thêm trạng thái máy từ database. Với máy đã có heartbeat, `OFFLINE` và `UNSTABLE`
  trong database không được GET nâng lên; tuổi heartbeat vẫn hạ trạng thái nếu scheduler chạy chậm.
  Máy chưa từng có heartbeat vẫn hiện `UNKNOWN`. Chỉ heartbeat mới khôi phục trạng thái ở backend.
- Khi Last Will được chấp nhận, monitor hiện `OFFLINE`, đồng bộ cấu hình thành `UNKNOWN`, cảm biến
  và Wi-Fi chỉ còn là dữ liệu gần nhất. Không suy trạng thái từ tin Last Will bị backend bỏ qua.
- `HEARTBEAT_INTERVAL_SEC = 5`, `MACHINE_UNSTABLE_MISSED = 2`, `MACHINE_OFFLINE_SEC = 20`.
  Các mốc 10/20 giây tính từ heartbeat cuối backend nhận, cộng nhịp scheduler và thời gian truyền.
- `MACHINE_STATUS_POLL_SEC = 2`: danh sách, chi tiết máy, monitor MQTT và Wi-Fi cùng lấy dữ liệu theo
  nhịp này khi tab hiển thị; công tắc tạm dừng monitor vẫn có tác dụng.
- Keepalive firmware giữ 15 giây. Last Will có thể tới trước ngưỡng heartbeat khi socket bị ngắt;
  nếu broker chưa phát hiện đường truyền chết, mốc heartbeat 20 giây vẫn đánh dấu máy mất kết nối.

## Triển khai và kiểm chứng

Chạy sinh lại hằng từ `spec/constraints.md`, khởi động lại backend. Nhịp đồng bộ cấu hình MQTT tăng
version và gửi heartbeat 5 giây, telemetry 10 giây cho ESP; không cần sửa firmware chỉ để đổi chu kỳ.
Chờ ESP báo nhận cấu hình mới trước khi demo. Biến môi trường cùng tên vẫn ghi đè giá trị mặc định.
Không đổi database hay hình dạng REST/MQTT; không cần migration.

Test bao phủ Last Will khi heartbeat còn mới, di chúc cũ bị bỏ qua, khôi phục bằng heartbeat,
đồng bộ hai endpoint máy/monitor, và web ẩn dữ liệu cảm biến cũ ngay khi monitor nhận `OFFLINE`.

## Bổ sung lịch Wi-Fi cho demo

Theo yêu cầu tiếp theo, firmware `scentstation-fp2-service-test-10` giảm cửa sổ kết nối Wi-Fi
30 → 5 giây, mất MQTT trên Wi-Fi đang dùng 60 → 10 giây, tìm lại mạng chính 120 → 20 giây.
Ba ngưỡng được sinh từ `spec/constraints.md` vào `WifiTiming.generated.h`; log Serial đọc cùng hằng.
Giữ thuật toán ưu tiên primary, chỉ thử backup khi đường đang dùng lỗi, và hoãn quét/chuyển khi bận.
MQTT keepalive và timeout TCP/TLS không đổi, nên các mốc trên là lịch ứng dụng, không phải cam kết
thời gian phục hồi thực tế. Riêng thay đổi Wi-Fi này cần nạp lại firmware.

Kiểm thử C++ xác nhận biên trước/đúng hạn 5/10/20 giây, cả hai AP không truy cập được,
MQTT phục hồi trước hạn, primary nhìn thấy nhưng không tới broker, hoãn khi bận và tràn `millis()`.
Contract test kiểm header C++ đã sinh khớp đặc tả và các bản hằng TypeScript/Dart.

## Thông số bản tin và nhật ký sự cố

Bảng MQTT giữ đầy đủ thông số heartbeat, telemetry, cấu hình, lệnh và kết quả: chiều, topic,
trạng thái xử lý, bản tóm tắt và phần mở rộng xem chi tiết. Chỉ ẩn bộ đếm `uptime_sec` trên giao diện;
bản tin heartbeat chỉ chứa bộ đếm này không tạo dòng rỗng. Không xóa dữ liệu backend.
Nhật ký sự kiện đã lưu nằm riêng bên dưới, hiển thị chập chờn, mất liên lạc, khôi phục, kết nối lại
thiết bị, chuyển sang Wi-Fi dự phòng/trở lại mạng chính và lỗi thiết bị.
Tạm dừng và làm mới áp dụng cho cả bảng thông số và nhật ký.

Backend so dữ liệu Wi-Fi đã nhận với mẫu mới hơn, ghi `WIFI_BACKUP_CONNECTED` và
`WIFI_PRIMARY_RESTORED` vào bảng `device_events` đã có. Không ghi lặp theo chu kỳ/RSSI, không suy đổi
mạng từ dữ liệu gửi bù cũ. Khóa hàng máy trong transaction để các telemetry đồng thời không ghi trùng.
Đây là sự kiện phía server; không thêm loại sự kiện do firmware publish hay đổi hình dạng contract.

## Sửa kiểm tra CI sau khi giảm heartbeat

Kiosk web và Flutter từng dùng heartbeat làm cả hạn chờ API và khoảng thử lại khi máy bận.
Tách thành `KIOSK_REQUEST_TIMEOUT_SEC = 30` và `KIOSK_BUSY_RETRY_SEC = 30` để việc giảm heartbeat
không làm yêu cầu thanh toán hết hạn sớm hoặc tăng tần suất tạo đơn. Test Flutter chờ phản hồi
thanh toán 8 giây và test web đổi heartbeat giả lập xác nhận hai ngưỡng không phụ thuộc nhau.
Sinh lại catalog Flutter sau khi cập nhật nhãn nhật ký; contract test kiểm cả hai ngôn ngữ.
Test danh sách sự kiện kiểm thứ tự thời gian và mức tăng một bản ghi, thay vì mặc định sự kiện
gửi bù luôn đứng trước sự kiện Wi-Fi mới do backend ghi.

Theo yêu cầu đồng bộ thời gian nhận trạng thái trên kiosk, giảm `KIOSK_CATALOG_POLL_SEC` từ 5
xuống 2 giây cho cả web và Flutter. Test timer kiểm mốc 1.999/2.000 giây và nhận lần lượt trạng thái
`ONLINE → UNSTABLE → OFFLINE → ONLINE` từ backend; timeout API và thử lại máy bận vẫn 30 giây.
