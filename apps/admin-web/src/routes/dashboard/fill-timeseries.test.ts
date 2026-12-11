import { describe, expect, it } from 'vitest';
import { fillTimeseries } from './fill-timeseries';

const point = (bucket: string, orderCount: number) => ({
  bucket,
  orderCount,
  revenue: String(orderCount * 1000),
});

describe('fillTimeseries', () => {
  it('điền số 0 cho ngày không có đơn, trải hết khoảng đang lọc', () => {
    const filled = fillTimeseries(
      [point('2026-11-03', 2), point('2026-11-05', 1)],
      'DAY',
      '2026-11-01',
      '2026-11-06',
    );
    expect(filled.map((p) => p.bucket)).toEqual([
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
    ]);
    expect(filled.map((p) => p.orderCount)).toEqual([0, 0, 2, 0, 1, 0]);
    expect(filled[0]!.revenue).toBe('0');
  });

  it('theo tháng chỉ đi từ mốc đầu đến mốc cuối, bước một tháng', () => {
    const filled = fillTimeseries([point('2026-09-01', 3), point('2026-11-01', 4)], 'MONTH');
    expect(filled.map((p) => p.bucket)).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
    expect(filled[1]!.orderCount).toBe(0);
  });

  it('không có dữ liệu thì không bịa mốc nào', () => {
    expect(fillTimeseries([], 'DAY', '2026-11-01', '2026-11-30')).toEqual([]);
  });
});
