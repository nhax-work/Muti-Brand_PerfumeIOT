/**
 * Người phụ trách máy (ADR-0066 mục 1, 2). Việc phát sinh trên máy tự giao cho người phụ trách đúng vai trò
 * ngay lúc tạo; MNT, ALR, ORD và EVD cùng đọc qua đây để không hiểu "người phụ trách" theo nhiều cách.
 *
 * Chỉ trả người còn `ACTIVE`: tài khoản bị vô hiệu hóa mà chưa ai đổi người phụ trách thì việc chưa giao ai,
 * như máy chưa có người phụ trách.
 */

import type { Kysely, Transaction } from 'kysely';
import type { DB } from './types.generated.js';

type Executor = Kysely<DB> | Transaction<DB>;

export type MachineStaffRole = 'OPERATIONS' | 'INVENTORY';

/** Cảnh báo về hàng trong slot giao cho nhân viên kho; mọi cảnh báo khác giao cho nhân viên vận hành. */
const INVENTORY_ALERT_TYPES: ReadonlySet<string> = new Set(['LOW_STOCK', 'SLOT_EMPTY']);

export function alertStaffRole(alertType: string): MachineStaffRole {
  return INVENTORY_ALERT_TYPES.has(alertType) ? 'INVENTORY' : 'OPERATIONS';
}

export async function machineStaffOf(
  executor: Executor,
  machineId: string,
  role: MachineStaffRole,
): Promise<string | null> {
  const column = role === 'OPERATIONS' ? 'm.operations_staff_id' : 'm.inventory_staff_id';
  const row = await executor
    .selectFrom('machines as m')
    .innerJoin('users as u', 'u.id', column)
    .select('u.id')
    .where('m.id', '=', machineId)
    .where('u.status', '=', 'ACTIVE')
    .executeTakeFirst();
  return row?.id ?? null;
}
