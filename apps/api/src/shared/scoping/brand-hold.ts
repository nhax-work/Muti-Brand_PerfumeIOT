/**
 * Thương hiệu "đang bị giữ": `brands.status` khác `ACTIVE` (FR-BND-11, ADR-0037 mục 3). Khi đó không chi
 * tiền, không lắp chai, không bàn giao hàng, không thanh lý hay chuyển sở hữu.
 *
 * Thao tác khóa CHIA SẺ dòng `brands` rồi đọc trạng thái; BND đổi trạng thái thì khóa độc quyền cùng dòng
 * (`FOR NO KEY UPDATE`). Nhờ vậy không lọt ca đình chỉ đúng lúc đang chi tiền hoặc thanh lý. Khóa chia sẻ
 * không chặn hai thao tác chạy cùng lúc, cũng không chặn INSERT có khóa ngoại tới `brands`.
 *
 * Thứ tự khóa: thương hiệu TRƯỚC, hóa đơn và phiếu trả hàng SAU — cùng thứ tự với BND khi gỡ đình chỉ.
 */

import { sql, type Kysely } from 'kysely';
import type { DB } from '../db/index.js';
import { AppError } from '../errors/index.js';

/** Khóa chia sẻ dòng thương hiệu và cho biết có đang bị giữ không. Gọi trong transaction. */
export async function lockBrandHold(brandId: string, tx: Kysely<DB>): Promise<boolean> {
  const row = await tx
    .selectFrom('brands')
    .select('status')
    .where('id', '=', brandId)
    .forShare()
    .executeTakeFirstOrThrow();
  return row.status !== 'ACTIVE';
}

/** Từ chối `BRAND_SUSPENDED` khi thương hiệu đang bị giữ. Gọi trong transaction của thao tác. */
export async function assertBrandNotHeld(brandId: string, tx: Kysely<DB>): Promise<void> {
  if (await lockBrandHold(brandId, tx)) {
    throw new AppError('BRAND_SUSPENDED', 'common.brandSuspended');
  }
}

/**
 * Điều kiện "thương hiệu không bị giữ" cho câu liệt kê của job, để hàng của thương hiệu bị giữ không
 * chiếm hết một lô. Chỉ để lọc sớm: trong transaction vẫn phải gọi `lockBrandHold`.
 *
 * @param brandIdColumn tên cột trong câu truy vấn, ví dụ `sr.brand_id`
 */
export function brandNotHeld(brandIdColumn: string) {
  return sql<boolean>`EXISTS (
    SELECT 1 FROM brands hb WHERE hb.id = ${sql.ref(brandIdColumn)} AND hb.status = 'ACTIVE'
  )`;
}

/** Khoảng thương hiệu bị giữ, dùng để dời hạn khi gỡ đình chỉ. */
export interface BrandHoldPeriod {
  readonly brandId: string;
  readonly heldFrom: Date;
  readonly releasedAt: Date;
}
