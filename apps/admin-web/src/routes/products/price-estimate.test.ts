import { describe, expect, it } from 'vitest';
import { estimatePrice } from './price-estimate';

describe('estimatePrice (FR-PRD-01)', () => {
  it('chưa có dung tích chai thì không ước tính', () => {
    expect(
      estimatePrice({ price: 5000, retailPrice: 250000, volumeMl: null, dosageMl: 0.12 }),
    ).toBe(null);
  });

  it('tính số lượt, tiền nước hoa mỗi lượt, doanh thu một chai và bội số giá bán lẻ', () => {
    expect(
      estimatePrice({ price: 2000, retailPrice: 240000, volumeMl: 120, dosageMl: 0.12 }),
    ).toEqual({
      sprays: 1000,
      costPerSpray: 240,
      bottleRevenue: 2_000_000,
      retailMultiple: 2_000_000 / 240000,
      belowCost: false,
    });
  });

  it('chỉ có dung tích thì vẫn báo số lượt', () => {
    expect(estimatePrice({ price: null, retailPrice: null, volumeMl: 50, dosageMl: 0.12 })).toEqual(
      {
        sprays: 416,
        costPerSpray: null,
        bottleRevenue: null,
        retailMultiple: null,
        belowCost: false,
      },
    );
  });

  it('giá mỗi lượt thấp hơn tiền nước hoa của lượt đó thì đánh dấu lỗ', () => {
    expect(
      estimatePrice({ price: 100, retailPrice: 240000, volumeMl: 120, dosageMl: 0.12 })?.belowCost,
    ).toBe(true);
  });
});
