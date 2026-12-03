/**
 * Chia mức quan tâm của slot trống (FR-SLT-62, ADR-0037 mục 7). Hàm thuần.
 *
 * Đây là ngoại lệ có giới hạn của BR-012: chỉ ba mức của slot còn trống được đưa ra ngoài. Không bao giờ trả
 * số đơn, hạng hay mốc chia.
 */

export type InterestLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface SlotOrderCount {
  readonly slotId: string;
  readonly orders: number;
}

/**
 * Hợp đồng khung từ phiên bản này mới có sự đồng ý của thương hiệu cho việc hiện mức quan tâm (v2.0, Điều
 * 19 khoản 3). Phiên bản hiện hành cũ hơn thì tính năng tắt.
 */
export const INTEREST_MIN_AGREEMENT_MAJOR = 2;

/** `"v2.0"` hay `"2.1"` → 2; chuỗi không theo dạng này → 0. */
export function agreementMajor(version: string | null): number {
  const match = /^v?(\d{1,4})(?:\.|$)/i.exec(version ?? '');
  return match ? Number(match[1]) : 0;
}

/**
 * Xếp tăng dần mọi slot có ít nhất một đơn, gồm cả slot đang thuê. Với N slot, mốc là giá trị ở vị trí
 * ⌈N/3⌉ và ⌈2N/3⌉ (đếm từ 1): không quá mốc 1 là LOW, không quá mốc 2 là MEDIUM, còn lại là HIGH. Các slot
 * bằng số đơn luôn cùng mức. Chưa đủ `minRanked` slot thì không chia.
 *
 * @returns mức theo slot; slot không có trong kết quả là "chưa có dữ liệu"
 */
export function interestLevels(
  counts: readonly SlotOrderCount[],
  minRanked: number,
): Map<string, InterestLevel> {
  const ranked = counts.filter((c) => c.orders > 0).sort((a, b) => a.orders - b.orders);
  const total = ranked.length;
  if (total === 0 || total < minRanked) return new Map();
  const low = ranked[Math.ceil(total / 3) - 1]!.orders;
  const medium = ranked[Math.ceil((2 * total) / 3) - 1]!.orders;
  return new Map(
    ranked.map(({ slotId, orders }) => [
      slotId,
      orders <= low ? 'LOW' : orders <= medium ? 'MEDIUM' : 'HIGH',
    ]),
  );
}
