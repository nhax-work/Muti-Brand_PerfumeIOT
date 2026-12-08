/**
 * Ước tính giúp Brand Admin chọn giá mỗi lượt xịt (FR-PRD-01) khi chưa có kinh nghiệm. Chỉ là phép
 * tính trên số người dùng nhập và liều tham khảo `SPRAY_REFERENCE_DOSAGE_ML` — liều thật do kỹ thuật
 * hiệu chuẩn theo từng slot (ADR-0019), nên mọi con số đều là "khoảng".
 */
export interface PriceEstimateInput {
  /** Giá mỗi lượt xịt (VND). */
  readonly price: number | null;
  /** Giá bán lẻ chai đầy (VND). */
  readonly retailPrice: number | null;
  readonly volumeMl: number | null;
  readonly dosageMl: number;
}

export interface PriceEstimate {
  /** Số lượt một chai đầy xịt được. */
  readonly sprays: number;
  /** Tiền nước hoa trong một lượt, tính từ giá bán lẻ; null khi chưa nhập giá bán lẻ. */
  readonly costPerSpray: number | null;
  /** Doanh thu khi bán hết một chai; null khi chưa nhập giá mỗi lượt. */
  readonly bottleRevenue: number | null;
  /** Doanh thu một chai chia giá bán lẻ; null khi thiếu một trong hai. */
  readonly retailMultiple: number | null;
  /** Giá mỗi lượt thấp hơn tiền nước hoa của lượt đó — bán là lỗ. */
  readonly belowCost: boolean;
}

const positive = (n: number | null): n is number => n != null && Number.isFinite(n) && n > 0;

/** Null khi chưa có dung tích chai — không có gì để ước tính. */
export function estimatePrice(input: PriceEstimateInput): PriceEstimate | null {
  const { price, retailPrice, volumeMl, dosageMl } = input;
  if (!positive(volumeMl) || !positive(dosageMl)) return null;
  const sprays = Math.floor(volumeMl / dosageMl);
  const costPerSpray = positive(retailPrice)
    ? Math.round((retailPrice / volumeMl) * dosageMl)
    : null;
  const bottleRevenue = positive(price) ? price * sprays : null;
  const retailMultiple =
    bottleRevenue != null && positive(retailPrice) ? bottleRevenue / retailPrice : null;
  return {
    sprays,
    costPerSpray,
    bottleRevenue,
    retailMultiple,
    belowCost: positive(price) && costPerSpray != null && price < costPerSpray,
  };
}
