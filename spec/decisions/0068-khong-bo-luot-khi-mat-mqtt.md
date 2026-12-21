# ADR-0068 — Không quy mất MQTT thành khách bỏ lượt

Ngày: 21/12/2026. Theo yêu cầu người dùng sau khi test giao dịch mất mạng.

PRESS_TIMEOUT chỉ đưa đơn sang FORFEITED khi đã ACK, chưa UNKNOWN, trạng thái máy ONLINE,
heartbeat còn mới trong ngưỡng UNSTABLE và không có lịch sử UNSTABLE/OFFLINE từ lúc cấp lệnh.
Nếu ESP báo `connection_interrupted = true` thì không đủ căn cứ kết luận bỏ lượt dù mạng đã nối lại.
Thiếu căn cứ: lệnh UNKNOWN, đơn giữ DISPENSE_REQUESTED và needs_manual_review, kiosk hiện sự cố.
Lệnh SENT/ACKNOWLEDGED có tín hiệu MQTT UNSTABLE/OFFLINE hoặc lịch sử gián đoạn được job đưa sang
UNKNOWN ở nhịp kế tiếp, không đợi bản tin PRESS_TIMEOUT. Last Will hợp lệ và timeout heartbeat dùng
chung trạng thái/histories IOT, không dùng di chúc cũ hoặc timestamp do thiết bị tự nhận định.

PRESS_TIMEOUT gửi bù sau UNKNOWN bị bỏ qua, không đổi đơn sang FORFEITED và không gỡ cờ.
RESULT thật gửi muộn vẫn nhận theo cơ chế hiện tại; không gửi lại lệnh và không xịt lần thứ hai.
UNKNOWN do mất kết nối vẫn được xử lý theo cơ chế kiểm tra thủ công/khiếu nại hiện có.

Firmware test-11 ghi nhớ Wi-Fi/MQTT bị ngắt trong lúc WAITING trước khi kiểm tra hết cửa sổ bấm;
khôi phục mạng không xóa cờ. REJECT/PRESS_TIMEOUT đính kèm boolean connection_interrupted qua
outbox. Cờ chỉ được đặt lại khi nhận lệnh mới. Backend hỗ trợ bản tin cũ bằng tín hiệu MQTT phía máy
chủ; muốn phát hiện gián đoạn ngắn chưa tới ngưỡng heartbeat thì cần nạp firmware mới.

Kiểm thử: MQTT parser truyền cờ; Last Will sau ACK và gửi bù khi nối lại; heartbeat cũ; lịch sử mất
mạng dù hiện tại ONLINE; cờ gián đoạn ESP; PRESS_TIMEOUT bình thường không cảnh báo; UNKNOWN không
bị gửi bù gỡ cờ; RESULT thật muộn vẫn khép đơn và không tạo lệnh thứ hai.
