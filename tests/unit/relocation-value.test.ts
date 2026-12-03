/** Số ngày và số tiền còn lại lúc báo gỡ máy (FR-SLT-59, ADR-0037 mục 6.2). */

import { describe, expect, it } from 'vitest';
import {
  remainingOf,
  type RelocatableRental,
} from '../../apps/api/src/modules/slt/relocation-value.js';

const DAY = 24 * 60 * 60 * 1000;
// Giữa tháng và giữa trưa: số ngày của gói không phụ thuộc múi giờ máy chạy test.
const START = new Date('2026-04-10T05:00:00Z');
const plus = (days: number, from = START) => new Date(from.getTime() + days * DAY);

/** Gói 3 tháng từ 10/04 tới 10/07: 91 ngày, đã trả 9.100.000 đ. */
function rental(overrides: Partial<RelocatableRental> = {}): RelocatableRental {
  return {
    status: 'ACTIVE',
    startsAt: START,
    endsAt: plus(91),
    durationMonths: 3,
    rentAmount: '8500000.0000',
    storageAmount: '600000.0000',
    compensatedDays: 0,
    waitingDays: null,
    paidRenewalAmount: '0.0000',
    ...overrides,
  };
}

describe('test_FR_SLT_59_remaining_value', () => {
  it('chia theo ngày còn lại, ngày lẻ làm tròn lên', () => {
    expect(remainingOf(rental(), plus(61))).toEqual({ days: 30, value: '3000000.0000' });
    expect(remainingOf(rental(), new Date(plus(61).getTime() + 1000))).toEqual({
      days: 30,
      value: '3000000.0000',
    });
    expect(remainingOf(rental(), new Date(plus(62).getTime() - 1000)).days).toBe(30);
  });

  it('làm tròn nửa lên tới đồng và không vượt số đã trả', () => {
    // 100 × 1 / 91 = 1,098… → 1 đồng; 137 × 1 / 91 = 1,505… → 2 đồng.
    const cheap = (amount: string) => rental({ rentAmount: amount, storageAmount: '0.0000' });
    expect(remainingOf(cheap('100.0000'), plus(90)).value).toBe('1.0000');
    expect(remainingOf(cheap('137.0000'), plus(90)).value).toBe('2.0000');
    expect(remainingOf(cheap('0.9000'), plus(1)).value).toBe('0.9000');
    expect(remainingOf(rental(), plus(-5))).toEqual({ days: 96, value: '9100000.0000' });
  });

  it('ngày đã bù được cộng vào tổng ngày nên không hoàn quá số đã trả', () => {
    const extended = rental({ endsAt: plus(101), compensatedDays: 10 });
    expect(remainingOf(extended, START)).toEqual({ days: 101, value: '9100000.0000' });
    // 9.100.000 × 50 / 101 = 4.504.950,49… → 4.504.950
    expect(remainingOf(extended, plus(51))).toEqual({ days: 50, value: '4504950.0000' });
  });

  it('hóa đơn chưa bắt đầu tính cả gói; ân hạn và quá hạn là 0', () => {
    expect(remainingOf(rental({ status: 'DRAFT', endsAt: plus(121) }), plus(20))).toEqual({
      days: 91,
      value: '9100000.0000',
    });
    expect(remainingOf(rental({ status: 'GRACE' }), plus(93))).toEqual({
      days: 0,
      value: '0.0000',
    });
    // Đã báo không gia hạn nên vẫn ACTIVE dù quá hạn.
    expect(remainingOf(rental(), plus(95))).toEqual({ days: 0, value: '0.0000' });
  });

  it('chưa chạy tiếp ở slot trước thì dùng lại số ngày đã chụp', () => {
    const waiting = rental({ waitingDays: 30, endsAt: plus(200) });
    expect(remainingOf(waiting, plus(70))).toEqual({ days: 30, value: '3000000.0000' });
  });

  it('cộng toàn bộ hóa đơn gia hạn đã trả, kể cả khi hóa đơn chính hết ngày', () => {
    expect(remainingOf(rental({ paidRenewalAmount: '7000000.0000' }), plus(61)).value).toBe(
      '10000000.0000',
    );
    expect(
      remainingOf(rental({ status: 'GRACE', paidRenewalAmount: '7000000.0000' }), plus(93)).value,
    ).toBe('7000000.0000');
  });

  it('hóa đơn mô hình cũ không có số tiền thì hoàn 0 đồng', () => {
    const legacy = rental({ durationMonths: null, rentAmount: null, storageAmount: null });
    expect(remainingOf(legacy, plus(61))).toEqual({ days: 30, value: '0.0000' });
  });
});
