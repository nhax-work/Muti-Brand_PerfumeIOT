/**
 * Chai nền tảng cho test (ADR-0038 mục 5): chỉ chai nền tảng có tem lắp được vào slot. Test không cần đi
 * qua luồng chiết thì đổi thẳng chai có sẵn thành chai nền tảng — mỗi chai một phiếu chiết tối giản cùng
 * thương hiệu, cùng lô.
 *
 * Người gọi phải xóa `decant_sessions` của thương hiệu SAU khi xóa chai và TRƯỚC khi xóa lô.
 */

import { randomBytes } from 'node:crypto';
import type pg from 'pg';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Mã tem ngẫu nhiên đúng dạng lưu trong CSDL (10 ký tự, không dấu gạch). */
export function testSealCode(): string {
  let code = '';
  for (const byte of randomBytes(10)) code += ALPHABET[byte & 31];
  return code;
}

/**
 * @param performedBy người "chiết" — người dùng có thật trong CSDL
 * @returns mã tem của từng chai, cùng thứ tự với `bottleIds`
 */
export async function makePlatformBottles(
  client: pg.Client,
  bottleIds: readonly string[],
  performedBy: string,
): Promise<string[]> {
  const codes: string[] = [];
  for (const id of bottleIds) {
    const code = testSealCode();
    await client.query(
      `WITH bt AS (SELECT brand_id, batch_id, greatest(current_estimated_ml, 1) AS ml
                     FROM bottles WHERE id = $1),
            ds AS (INSERT INTO decant_sessions (brand_id, batch_id, original_count, volume_in_ml,
                                                volume_out_ml, loss_ml, performed_by)
                   SELECT brand_id, batch_id, 1, ml, ml, 0, $2 FROM bt
                   RETURNING id)
       UPDATE bottles SET kind = 'PLATFORM', decant_session_id = (SELECT id FROM ds), seal_code = $3
        WHERE id = $1`,
      [id, performedBy, code],
    );
    codes.push(code);
  }
  return codes;
}

/** Mã tem đang lưu của chai — chai gốc không có tem thì trả một mã chắc chắn sai. */
export async function sealCodeOf(client: pg.Client, bottleId: string): Promise<string> {
  const { rows } = await client.query<{ seal_code: string | null }>(
    `SELECT seal_code FROM bottles WHERE id = $1`,
    [bottleId],
  );
  return rows[0]?.seal_code ?? '0000000000';
}
