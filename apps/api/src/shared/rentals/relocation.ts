/**
 * Điều kiện SQL về gỡ máy và chuyển slot, dùng chung cho SLT, INV, RFQ (ADR-0037 mục 6). Chỉ đọc — bảng
 * `rental_relocations` do SLT ghi.
 *
 * Hóa đơn đang "tạm dừng" khi thương hiệu chưa chọn (PENDING), hoặc đã chuyển slot nhưng kỳ thuê chưa chạy
 * tiếp. Lúc đó hóa đơn không đổi trạng thái theo thời gian và không nhắc hạn.
 */

import { sql, type Kysely, type RawBuilder } from 'kysely';
import type { DB } from '../db/index.js';
import { AppError } from '../errors/index.js';

/** Thương hiệu chưa chọn cách xử lý cho hóa đơn `rentalId` (tên cột). */
export function relocationPending(rentalId: string): RawBuilder<boolean> {
  return sql<boolean>`exists (
    select 1 from rental_relocations rl_pending
     where rl_pending.slot_rental_id = ${sql.ref(rentalId)} and rl_pending.status = 'PENDING')`;
}

/** Hóa đơn `rentalId` (tên cột) đang tạm dừng: chưa chọn, hoặc chờ chạy tiếp ở slot mới. */
export function relocationInProgress(rentalId: string): RawBuilder<boolean> {
  return sql<boolean>`exists (
    select 1 from rental_relocations rl_active
     where rl_active.slot_rental_id = ${sql.ref(rentalId)}
       and (rl_active.status = 'PENDING'
            or (rl_active.status = 'RELOCATED'
                and rl_active.resumed_at is null and rl_active.superseded_at is null)))`;
}

/**
 * Mốc bắt đầu tính hạn chờ lắp chai của hóa đơn DRAFT: lần chuyển slot gần nhất, chưa chuyển thì là lúc
 * thanh toán.
 */
export function stockingSince(rentalId: string, paidAt: string): RawBuilder<Date> {
  return sql<Date>`coalesce(
    (select max(rl_moved.decided_at) from rental_relocations rl_moved
      where rl_moved.slot_rental_id = ${sql.ref(rentalId)} and rl_moved.status = 'RELOCATED'),
    ${sql.ref(paidAt)})`;
}

/**
 * Chặn cho thuê, gia hạn hay đổi sang slot của máy đã báo gỡ. Khóa dòng máy tới hết transaction nên không
 * lọt ca báo gỡ chạy đồng thời: bên báo gỡ khóa FOR UPDATE rồi mới kiểm phiên thuê chưa thanh toán.
 *
 * Gọi TRƯỚC khi khóa thương hiệu hay hóa đơn — mọi luồng khóa theo thứ tự máy → thương hiệu → hóa đơn.
 * Luồng đổi slot truyền unavailableError để giữ lỗi SLOT_SWAP_NOT_ALLOWED (409), thay vì lỗi tạo thuê (400).
 */
export async function assertSlotsInService(
  slotIds: readonly string[],
  tx: Kysely<DB>,
  unavailableError?: () => AppError,
): Promise<void> {
  const machines = await tx
    .selectFrom('machines')
    .select('decommissioned_at')
    .where('id', 'in', (eb) =>
      eb
        .selectFrom('machine_slots')
        .select('machine_id')
        .where('id', 'in', [...slotIds]),
    )
    .orderBy('id')
    .forKeyShare()
    .execute();
  if (machines.some((m) => m.decommissioned_at !== null)) {
    throw new AppError('MACHINE_DECOMMISSIONED', 'common.machineDecommissioned');
  }
  const slots = await tx
    .selectFrom('machine_slots')
    .select(['admin_enabled', 'status'])
    .where('id', 'in', [...slotIds])
    .orderBy('id')
    // Giữ cùng chế độ khóa với lockSlotsForHold (D-10), tránh hai checkout cùng nâng khóa SHARE.
    .forNoKeyUpdate()
    .execute();
  if (
    slots.length !== new Set(slotIds).size ||
    slots.some((s) => !s.admin_enabled || s.status === 'DISABLED' || s.status === 'MAINTENANCE')
  ) {
    throw unavailableError?.() ?? new AppError('VALIDATION_ERROR', 'slt.slotNotForRent');
  }
}
