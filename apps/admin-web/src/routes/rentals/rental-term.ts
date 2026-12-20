import type { RentalInvoiceStage } from './api';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Thời hạn còn lại của một hóa đơn (ADR-0062 mục 7), tính từ `endsAt` máy chủ trả:
 * - `notStarted`: chờ thanh toán hoặc chờ nạp hàng — kỳ thuê chỉ bắt đầu khi lắp chai (FR-SLT-24).
 * - `running`: còn `days` ngày, làm tròn lên (còn 3 giờ vẫn là còn 1 ngày).
 * - `overdue`: đã qua `endsAt` mà hóa đơn vẫn giữ slot — ân hạn, hoặc đã báo không gia hạn và chờ tháo
 *   chai (ADR-0014).
 * - `ended`: hóa đơn không còn giữ slot cho thương hiệu, gồm cả hàng đã thanh lý.
 */
export type RentalTerm =
  | { readonly kind: 'notStarted' }
  | { readonly kind: 'running'; readonly days: number }
  | { readonly kind: 'overdue'; readonly days: number }
  | { readonly kind: 'ended' };

const RUNNING_STAGES: readonly RentalInvoiceStage[] = ['ACTIVE', 'EXPIRING', 'GRACE'];

export function rentalTerm(
  rental: { readonly stage?: RentalInvoiceStage | undefined; readonly endsAt?: string | null },
  now: Date = new Date(),
): RentalTerm {
  const stage = rental.stage;
  if (stage === 'AWAITING_PAYMENT' || stage === 'AWAITING_STOCK') return { kind: 'notStarted' };
  if (!stage || !RUNNING_STAGES.includes(stage) || !rental.endsAt) return { kind: 'ended' };

  const diff = new Date(rental.endsAt).getTime() - now.getTime();
  if (diff > 0) return { kind: 'running', days: Math.ceil(diff / DAY_MS) };
  return { kind: 'overdue', days: Math.max(1, Math.ceil(-diff / DAY_MS)) };
}
