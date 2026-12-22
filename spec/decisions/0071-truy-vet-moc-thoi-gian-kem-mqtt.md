# ADR-0071 — Truy vết từng mốc thời gian kèm MQTT

Ngày: 21/12/2026. Theo yêu cầu hiển thị rõ diễn biến đơn hàng và tín hiệu MQTT.

Trước các bảng chi tiết truy vết, web hiển thị một trục thời gian tăng dần gồm tạo đơn,
thanh toán tại cổng, các lần chuyển trạng thái ở backend, xác nhận sẵn sàng, tạo/gửi lệnh,
ACK, kết quả hoặc kết thúc lệnh, chuyển kiểm tra thủ công và điều chỉnh tồn kho.
Các bảng hóa đơn, thanh toán, lệnh, tồn kho và nhật ký vẫn được giữ nguyên.

Mỗi mốc có nguồn ghi nhận, ngày giờ tới mili giây, số giây từ lúc tạo đơn và khoảng cách
với mốc trước. ACK và RESULT dùng giờ backend nhận. Giờ thực thi do ESP gửi chỉ là thông tin
riêng, không dùng để sắp thứ tự nhận; mốc không được lưu thì không tự suy diễn từ trạng thái hiện tại.
Backend trả `readyConfirmedAt` đã có trong schema Order để hiển thị xác nhận của kiosk.

Web ghép API truy vết hiện có với lịch sử kết nối và sự kiện của đúng máy. Đọc hết các trang
cần thiết, không chỉ trang sự kiện mới nhất. Khoảng MQTT từ lúc tạo đơn tới lần đầu đơn kết thúc
(DISPENSED, FAILED, FORFEITED, EXPIRED hoặc REFUNDED); hoàn tiền về sau không kéo dài khoảng này.
Đơn chưa kết thúc tiếp tục nhận sự kiện mới. Không lấy trạng thái mạng hiện tại để suy ngược lịch sử.

Trục thời gian hiển thị chập chờn, mất tín hiệu, nối lại, Wi-Fi dự phòng, trở lại Wi-Fi chính và
khởi động lại nếu có bản ghi. Ghép lịch sử kết nối với sự kiện tương ứng theo thời điểm và loại để
không lặp dòng. Khi có bằng chứng, hiển thị Last Will, timeout heartbeat, heartbeat cuối, khoảng
trống tín hiệu, ngưỡng phát hiện và SSID. Không hiển thị heartbeat định kỳ thành từng dòng.
Sự kiện do ESP gửi dùng giờ backend nhận và ghi riêng giờ ESP; sự kiện kết nối do backend tạo
dùng thời điểm backend phát hiện, không coi đó là thời điểm vật lý chính xác lúc Wi-Fi ngắt.

Dùng nhịp tự cập nhật đơn hàng hiện có (1 giây, dừng khi tab ẩn/đóng truy vết). Lỗi tải lịch sử
MQTT hiện cảnh báo riêng và vẫn giữ mốc đơn hàng. Không có lịch sử thì báo chưa ghi nhận thay đổi,
không suy ra rằng kết nối luôn ổn định. Quyền API hiện có vẫn được áp dụng, không sửa contract.

Kiểm thử: thứ tự các mốc; ESP lệch đồng hồ; thiếu ACK/kết quả; giới hạn khoảng MQTT; cập nhật
Last Will khi đang mở; chống trùng mốc; phân trang; tải MQTT thất bại; API trả mốc xác nhận sẵn sàng.

## Kết luận lỗi trên web phải đối chiếu MQTT

Danh sách đơn, chi tiết và truy vết dùng chung cách diễn giải dựa trên trạng thái backend,
ACK/RESULT của lệnh và lịch sử MQTT trong khoảng xử lý. Chỉ hiện hết thời gian bấm đã đối chiếu
khi có ACK, REJECT kết thúc và mốc ONLINE ban đầu, không ghi nhận gián đoạn trong cửa sổ bấm.
Thiếu dữ liệu, tải thất bại hoặc có mất/chập chờn MQTT thì giữ kết quả chưa xác định. Nối lại
không xóa bằng chứng mất mạng trước đó; sự cố sau khi lệnh kết thúc không đổi kết luận trước đó.

RESULT thật hoặc REJECT là bằng chứng ESP đã trả qua MQTT, kể cả nhận bù sau gián đoạn.
Đơn chưa có lệnh hoặc lệnh hết hạn trước khi gửi không bị gọi là lỗi phần cứng. Kết cục tài chính
vẫn dựa trên backend. Web giữ nguyên trạng thái/mã backend trong chi tiết để đối soát, không ghi
đè dữ liệu hay sửa đơn cũ. Mã chưa đủ bằng chứng hiển thị nguyên mã thay vì dịch thành lời quy lỗi
cho khách. Phạm vi bổ sung chỉ ở web; không đổi luồng kiosk hay firmware.

## Ổn định khi tự cập nhật

Lỗi HTTP trong một lần làm mới không xóa bằng chứng MQTT/lệnh đã nhận; web báo riêng rằng đang dùng
dữ liệu gần nhất. Chỉ coi 404 là chưa có lệnh khi chưa từng tải được lệnh. Cache lịch sử gắn với đơn,
máy và lúc tạo đơn; mốc kết thúc không tạo cache rỗng mới. Các nơi hiển thị lệch nhịp không mở lại
khoảng MQTT đã đóng. Để xác nhận hết cửa sổ bấm, dữ liệu phải được đọc đủ tới mốc kết thúc lệnh;
cache từ lúc đơn còn mở không đủ căn cứ. RESULT và trạng thái backend mới vẫn được cập nhật bình thường.

Nếu API lệnh trả 404 NOT_FOUND vì đơn chưa từng có lệnh, query lưu kết quả `null` như một lần đọc
thành công. Không lấy lỗi 404 làm trạng thái "chưa có lệnh": lỗi bị xóa khi bắt đầu polling nên nhãn
sẽ nháy sang "chưa xác định" trong lúc chờ phản hồi rồi quay lại. Nếu đã tải được lệnh thật thì 404
gửi lại vẫn là lỗi làm mới và giữ lệnh cũ. Lỗi quyền/máy chủ không được đổi thành `null`.
