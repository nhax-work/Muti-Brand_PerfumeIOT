/** Mốc chờ lượt bắt đầu khi khách sẵn sàng hoặc hết thời gian chờ xác nhận, lấy mốc sớm hơn. */
export function queueWaitStartedAt(
  order: { readonly paidAt: Date | null; readonly readyConfirmedAt: Date | null },
  readyWaitSec: number,
): Date | null {
  if (!order.paidAt) return null;
  const autoReadyAt = order.paidAt.getTime() + readyWaitSec * 1000;
  return new Date(Math.min(order.readyConfirmedAt?.getTime() ?? autoReadyAt, autoReadyAt));
}
