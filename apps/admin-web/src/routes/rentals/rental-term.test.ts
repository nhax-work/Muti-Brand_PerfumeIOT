import { describe, expect, it } from 'vitest';
import { rentalTerm } from './rental-term';

const NOW = new Date('2026-12-19T09:00:00Z');

describe('rentalTerm — thời hạn còn lại của hóa đơn (ADR-0062 mục 7)', () => {
  it('chưa trả tiền hoặc chờ nạp hàng thì kỳ thuê chưa bắt đầu', () => {
    expect(rentalTerm({ stage: 'AWAITING_PAYMENT', endsAt: '2027-03-01T00:00:00Z' }, NOW)).toEqual({
      kind: 'notStarted',
    });
    expect(rentalTerm({ stage: 'AWAITING_STOCK', endsAt: null }, NOW)).toEqual({
      kind: 'notStarted',
    });
  });

  it('đang hiệu lực: số ngày còn lại làm tròn lên', () => {
    expect(rentalTerm({ stage: 'ACTIVE', endsAt: '2026-12-29T09:00:00Z' }, NOW)).toEqual({
      kind: 'running',
      days: 10,
    });
    // Còn 3 giờ vẫn là còn 1 ngày, không hiện "còn 0 ngày".
    expect(rentalTerm({ stage: 'EXPIRING', endsAt: '2026-12-19T12:00:00Z' }, NOW)).toEqual({
      kind: 'running',
      days: 1,
    });
  });

  it('đã qua ngày kết thúc mà còn giữ slot thì báo quá hạn', () => {
    expect(rentalTerm({ stage: 'GRACE', endsAt: '2026-12-16T09:00:00Z' }, NOW)).toEqual({
      kind: 'overdue',
      days: 3,
    });
    // Đã báo không gia hạn: hóa đơn giữ ACTIVE quá endsAt cho tới khi tháo chai (ADR-0014).
    expect(rentalTerm({ stage: 'ACTIVE', endsAt: '2026-12-19T09:00:00Z' }, NOW)).toEqual({
      kind: 'overdue',
      days: 1,
    });
  });

  it('hóa đơn đã kết thúc, hủy hay thanh lý thì không đếm ngày', () => {
    for (const stage of ['ENDED', 'CANCELLED', 'LIQUIDATED'] as const) {
      expect(rentalTerm({ stage, endsAt: '2027-01-01T00:00:00Z' }, NOW)).toEqual({ kind: 'ended' });
    }
  });
});
