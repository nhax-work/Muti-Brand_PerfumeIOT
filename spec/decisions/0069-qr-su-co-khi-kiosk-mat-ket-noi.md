# ADR-0069 — QR sự cố hiện ngay khi kiosk mất kết nối

Ngày: 21/12/2026. Trạng thái: chấp nhận theo yêu cầu người dùng.

## Bối cảnh

Kiosk mất mạng ở màn QR thanh toán thì mã QR vẫn đứng yên tới hết `ORDER_PAYMENT_TTL_SEC` (300 giây),
chỉ có dải báo "đang thử lại". Khách có thể đã chuyển khoản bằng mạng điện thoại nhưng không có đường
khiếu nại: QR sự cố (FR-ORD-28) cần mã khiếu nại, mà mã này chỉ có trong `OrderStatusView` khi máy chủ
đã xác định đơn được hoàn tiền. Mất mạng thì kiosk không hỏi được, nên phải chờ mạng về.

## Quyết định

1. `OrderCreated` (`POST /kiosk/orders`) có thêm trường `claimToken`, cùng giá trị HMAC theo mã đơn như
   ở `OrderStatusView` (ADR-0012). Trường này trả ngay lúc tạo đơn, chưa xét điều kiện; `null` khi máy
   chủ chưa cấu hình khiếu nại. Lúc khách gửi phiếu, máy chủ vẫn kiểm điều kiện hoàn tiền như cũ, nên
   đơn chưa trả tiền hoặc đã xịt xong vẫn bị từ chối (`ORDER_NOT_CLAIMABLE`).
2. Kiosk giữ mã này cùng đơn. Không hỏi được trạng thái quá `ORDER_STATUS_POLL_MAX_SEC × 2` thì thay
   QR thanh toán hoặc màn chờ sau thanh toán bằng màn "Mất kết nối" gồm QR sự cố, mã đơn và hướng dẫn.
   Riêng lúc đèn nút còn hạn bấm thì giữ màn bấm, vì máy có thể vẫn nhận lệnh dù kiosk mất mạng.
3. Mạng về thì kiosk trở lại đúng trạng thái máy chủ trả. Rời màn mất kết nối thì gửi hủy mà không chờ
   phản hồi.

## Hệ quả

- Thay đổi chỉ thêm trường, không phá vỡ client cũ. Kiosk bản cũ bỏ qua trường mới; kiosk bản mới
  gặp API cũ thì vẫn hiện màn mất kết nối, chỉ thiếu QR.
- Máy chủ cần khoảng 40–50 giây sau khi nhận tiền mới coi đơn là lỗi. Khách gửi phiếu sớm hơn nhận
  `ORDER_NOT_CLAIMABLE`, nên câu báo của mã lỗi này nhắc gửi lại sau 1 phút.
- Mã khiếu nại lộ ra từ lúc tạo đơn thay vì chỉ khi có sự cố. Mã không cấp quyền gì thêm vì máy chủ
  vẫn kiểm điều kiện, và mỗi đơn vẫn chỉ có tối đa một phiếu.
