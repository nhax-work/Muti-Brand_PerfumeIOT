import { describe, expect, it } from 'vitest';
import { queueWaitStartedAt } from '../../apps/api/src/modules/ord/order-queue.js';

describe('Mốc chờ lượt tách khỏi thời gian xác nhận sẵn sàng', () => {
  const paidAt = new Date('2026-12-20T00:00:00Z');
  it('khách chưa bấm có đủ 30 giây xác nhận trước khi đếm chờ lượt', () => {
    expect(queueWaitStartedAt({ paidAt, readyConfirmedAt: null }, 30)).toEqual(
      new Date('2026-12-20T00:00:30Z'),
    );
  });
  it('khách bấm sớm bắt đầu chờ lượt từ lần bấm đó', () => {
    const readyConfirmedAt = new Date('2026-12-20T00:00:05Z');
    expect(queueWaitStartedAt({ paidAt, readyConfirmedAt }, 30)).toEqual(readyConfirmedAt);
  });
  it('bấm muộn không kéo dài hạn chờ lượt đã tự bắt đầu', () => {
    expect(
      queueWaitStartedAt({ paidAt, readyConfirmedAt: new Date('2026-12-20T00:00:45Z') }, 30),
    ).toEqual(new Date('2026-12-20T00:00:30Z'));
  });
  it('đơn chưa trả tiền chưa có hạn chờ lượt', () => {
    expect(queueWaitStartedAt({ paidAt: null, readyConfirmedAt: null }, 30)).toBeNull();
  });
});
