import type { OrderStatusView } from '@/shared/api';

/**
 * Màn hình khách thấy ứng với trạng thái đơn + lệnh xịt (FR-ORD-11, FR-ORD-21, FR-ORD-26, FR-ORD-27,
 * FR-ORD-43). Kiosk không tự suy nghiệp vụ — chỉ đọc `status`/`dispenseStatus`/`readyDeadline` máy
 * chủ trả (QT5, ADR-0003).
 */
export type CheckoutPhase =
  | 'PAYING'
  | 'READY'
  | 'PREPARING'
  | 'WAITING_TURN'
  | 'PRESS'
  | 'CHECKING'
  | 'DISPENSED'
  | 'FORFEITED'
  | 'EXPIRED'
  | 'PROBLEM';

/** Đơn PAID lâu hơn chừng này mà chưa có lệnh → máy đang phục vụ khách trước (FR-DSP-26). */
export const WAITING_TURN_AFTER_MS = 3000;

/**
 * @param paidForMs đơn đã ở PAID bao lâu kể từ khi hết chờ khách xác nhận (đo phía kiosk) — chỉ dùng
 *   để phân biệt "đang chuẩn bị" với "đang chờ lượt"
 */
export function phaseOf(view: OrderStatusView | undefined, paidForMs = 0): CheckoutPhase {
  if (!view) return 'PAYING';
  switch (view.status) {
    case 'CREATED':
    case 'PENDING_PAYMENT':
      return 'PAYING';
    case 'PAID':
      // FR-ORD-43: máy chủ còn chờ khách chạm "Tôi đã sẵn sàng" — chưa có lệnh, nút chưa sáng.
      if (view.readyDeadline) return 'READY';
      return paidForMs >= WAITING_TURN_AFTER_MS ? 'WAITING_TURN' : 'PREPARING';
    case 'DISPENSE_REQUESTED':
      if (view.dispenseStatus === 'ACKNOWLEDGED') return 'PRESS';
      // Máy chủ đã thôi chờ máy (FR-DSP-18) và đưa đơn vào kiểm tra thủ công: hiện QR sự cố ngay
      // (FR-ORD-28). Kết quả về muộn thì lần hỏi sau vẫn đưa khách sang đúng màn.
      if (view.dispenseStatus === 'UNKNOWN') return 'PROBLEM';
      return 'PREPARING';
    case 'DISPENSED':
      return 'DISPENSED';
    case 'FORFEITED':
      return 'FORFEITED';
    case 'EXPIRED':
      return 'EXPIRED';
    default:
      return 'PROBLEM';
  }
}

/** Số giây còn lại tới `deadline`, không âm. */
export function secondsUntil(deadline: string | null | undefined, now: number): number | null {
  if (!deadline) return null;
  const at = Date.parse(deadline);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}
