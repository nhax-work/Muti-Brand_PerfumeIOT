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
