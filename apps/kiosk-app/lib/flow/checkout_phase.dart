import '../core/api/models.dart';

/// Màn hình khách thấy ứng với trạng thái đơn + lệnh xịt (FR-ORD-11, 21, 26, 27, 43). Kiosk không tự
/// suy nghiệp vụ — chỉ đọc `status`/`dispenseStatus`/`readyDeadline` máy chủ trả (QT5, ADR-0003). Chép
/// từ `apps/kiosk/src/screens/checkout/checkout-phase.ts`.
enum CheckoutPhase {
  paying,
  ready,
  preparing,
  waitingTurn,
  press,
  checking,
  dispensed,
  forfeited,
  expired,
  problem,
}

/// Đơn PAID lâu hơn chừng này mà chưa có lệnh → máy đang phục vụ khách trước (FR-DSP-26). Ngưỡng
/// hiển thị thuần giao diện, cùng giá trị với bản web.
const waitingTurnAfter = Duration(seconds: 3);

/// Màn "đã nhận thanh toán" hiện ít nhất chừng này kể từ lúc kiosk thấy đơn đã trả tiền. Kiosk hỏi
/// trạng thái `ORDER_STATUS_POLL_MAX_SEC` giây một lần, máy nhận lệnh nhanh hơn thế thì kiosk không kịp
/// thấy PAID và nhảy thẳng sang đèn sáng — khách không được báo đã trả tiền. Ngưỡng thuần hiển thị.
const paidAckMin = Duration(seconds: 2);

/// Pha đưa lên màn: trong [paidAckMin] đầu, đèn sáng / đang kiểm tra vẫn hiện màn đã nhận thanh toán;
/// kết cục (đã xịt, hết giờ bấm, sự cố) hiện ngay. Không đổi trạng thái đơn — chỉ trễ việc đổi màn.
CheckoutPhase displayPhase(CheckoutPhase phase, Duration sincePaidSeen) {
  if (sincePaidSeen >= paidAckMin) return phase;
  return switch (phase) {
    CheckoutPhase.press || CheckoutPhase.checking => CheckoutPhase.preparing,
    _ => phase,
  };
}

/// [paidFor]: đơn đã ở PAID bao lâu kể từ khi hết chờ khách xác nhận (đo phía kiosk) — chỉ để phân biệt
/// "đang chuẩn bị" với "chờ lượt".
CheckoutPhase phaseOf(
  OrderStatusView? view, [
  Duration paidFor = Duration.zero,
]) {
  if (view == null) return CheckoutPhase.paying;
  switch (view.status) {
    case 'CREATED':
    case 'PENDING_PAYMENT':
      return CheckoutPhase.paying;
    case 'PAID':
      // FR-ORD-43: máy chủ còn chờ khách chạm "Tôi đã sẵn sàng" — chưa có lệnh, nút chưa sáng.
      if (view.readyDeadline != null) return CheckoutPhase.ready;
      return paidFor >= waitingTurnAfter
          ? CheckoutPhase.waitingTurn
          : CheckoutPhase.preparing;
    case 'DISPENSE_REQUESTED':
      if (view.dispenseStatus == 'ACKNOWLEDGED') return CheckoutPhase.press;
      // Máy chủ đã thôi chờ máy (FR-DSP-18) và đưa đơn vào kiểm tra thủ công: hiện QR sự cố ngay
      // (FR-ORD-28). Kết quả về muộn thì lần hỏi sau vẫn đưa khách sang đúng màn.
      if (view.dispenseStatus == 'UNKNOWN') return CheckoutPhase.problem;
      return CheckoutPhase.preparing;
    case 'DISPENSED':
      return CheckoutPhase.dispensed;
    case 'FORFEITED':
      return CheckoutPhase.forfeited;
    case 'EXPIRED':
      return CheckoutPhase.expired;
    default:
      return CheckoutPhase.problem;
  }
}

/// Số giây còn lại tới [deadline] (ISO 8601), không âm; mốc hỏng hoặc thiếu thì `null`.
int? secondsUntil(String? deadline, DateTime now) {
  if (deadline == null) return null;
  final at = DateTime.tryParse(deadline);
  if (at == null) return null;
  final ms = at.difference(now).inMilliseconds;
  return ms <= 0 ? 0 : (ms / 1000).ceil();
}
