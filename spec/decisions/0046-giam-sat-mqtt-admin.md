# ADR-0046 — Giám sát MQTT theo máy trên web quản trị

Ngày: 11/12/2026. Theo yêu cầu bổ sung chức năng giám sát MQTT trong admin.

- Đặt thẻ Giám sát MQTT ở Máy → Chi tiết máy, gần thông tin phần cứng. Là màn đọc, không tự gửi lệnh xịt hoặc cấp quyền mở cửa.
- GET `/machines/{id}/mqtt-monitor` yêu cầu `machine.view`, tách trạng thái backend/broker và độ mới heartbeat ESP. Hiện phiên bản cấu hình server, bản đã publish và phiên bản ESP báo. Chỉ heartbeat được kiểm tra schema/serial và xử lý thành công, còn mới, mới có thể xác nhận SYNCED; publish thành công chỉ là SENT.
- Theo dõi heartbeat, telemetry, event, config, command và command/result qua adapter/gateway đang có. Không mở kết nối broker từ trình duyệt. ACK/RESULT mang cùng command_ref (SHA-256 rút gọn), không trả command_token/chữ ký/payload thô/URL broker/credential.
- Bộ đệm trong tiến trình: tối đa 100 bản tin mỗi máy, 200 máy, thu hồi sau 1 giờ không có bản tin; xóa khi backend restart. Bộ đếm tính trong cửa sổ bộ đệm của máy, không phải lịch sử lâu dài. HTTP và MQTT hiện chạy cùng tiến trình; triển khai nhiều replica/tách tiến trình cần kho giám sát chung trước khi sử dụng tính năng này.
- Web tự làm mới mỗi 5 giây, có tạm dừng và làm mới thủ công, ghi rõ thời điểm chụp. Lịch sử cảm biến/sự kiện bền vững vẫn ở thẻ Telemetry hiện có. Chưa có RSSI/điện áp/tín hiệu van cơ học trong MQTT thì không suy đoán các số đo này.
- Kiểm thử: phân quyền và cô lập máy; heartbeat/cấu hình chưa xác nhận, quá hạn, mất broker; bộ đệm/TTL; bản tin bị từ chối/lỗi; không lộ bí mật; giao diện và tích hợp gateway. Không kết nối hoặc gửi lệnh tới thiết bị thật trong kiểm thử.
