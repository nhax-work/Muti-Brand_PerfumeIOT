/**
 * Số ngày và số tiền còn lại của một hóa đơn lúc báo gỡ máy (FR-SLT-59, ADR-0037 mục 6.2). Hàm thuần.
 *
 *   giá trị = (phí thuê + phí bảo quản) × min(ngày còn lại, tổng ngày) / tổng ngày
 *
 * Làm tròn nửa lên tới đồng, không vượt số đã trả. Tính bằng BigInt ở phần vạn đồng, không qua số thực.
 */

import { fromUnits, toUnits } from './compensation-amount.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DONG = 10_000n;

export interface RelocatableRental {
  readonly status: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly durationMonths: number | null;
  readonly rentAmount: string | null;
  readonly storageAmount: string | null;
  /** Tổng số ngày đã bù cho hóa đơn (FR-SLT-58). */
  readonly compensatedDays: number;
  /** Số ngày đã chụp ở lần chuyển trước, khi kỳ thuê chưa kịp chạy tiếp. */
  readonly waitingDays: number | null;
  /** Tổng phí thuê và phí bảo quản của hóa đơn gia hạn DRAFT đã trả. */
  readonly paidRenewalAmount: string;
}

/**
 * Số ngày lịch của gói, cộng tháng cùng cách với `activatedEndsAt` để khớp hạn thuê thật. Hóa đơn mô hình
 * cũ không có số tháng thì lấy độ dài kỳ đã ghi.
 */
function packageDays(rental: RelocatableRental, from: Date): number {
  if (rental.durationMonths === null) {
    return Math.round((rental.endsAt.getTime() - rental.startsAt.getTime()) / DAY_MS);
  }
  const end = new Date(from);
  end.setMonth(end.getMonth() + rental.durationMonths);
  return Math.round((end.getTime() - from.getTime()) / DAY_MS);
}

export function remainingOf(
  rental: RelocatableRental,
  now: Date,
): { readonly days: number; readonly value: string } {
  const notStarted = rental.status === 'DRAFT';
  const totalDays =
    packageDays(rental, notStarted ? now : rental.startsAt) +
    (rental.durationMonths === null ? 0 : rental.compensatedDays);
  const days = notStarted
    ? totalDays
    : rental.status === 'GRACE'
      ? 0
      : (rental.waitingDays ??
        Math.max(0, Math.ceil((rental.endsAt.getTime() - now.getTime()) / DAY_MS)));

  const paid = toUnits(rental.rentAmount ?? '0') + toUnits(rental.storageAmount ?? '0');
  const share = prorated(paid, Math.min(days, totalDays), totalDays);
  return { days, value: fromUnits(share + toUnits(rental.paidRenewalAmount)) };
}

function prorated(paid: bigint, days: number, totalDays: number): bigint {
  if (totalDays <= 0) return 0n;
  if (days >= totalDays) return paid;
  const divisor = BigInt(totalDays) * DONG;
  const wholeDong = (paid * BigInt(days) * 2n + divisor) / (divisor * 2n);
  const amount = wholeDong * DONG;
  return amount < paid ? amount : paid;
}
