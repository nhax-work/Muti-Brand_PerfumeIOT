/**
 * CHỐT CHẶN PHẠM VI MÁY CỦA NHÂN SỰ NỀN TẢNG — ADR-0070, FR-AUTH-12.
 *
 * Operations Staff chỉ xem và thao tác trên máy có `machines.operations_staff_id` là mình, Inventory Staff trên máy
 * có `machines.inventory_staff_id` là mình (người phụ trách máy, ADR-0066 mục 1). Platform Super Admin không bị giới
 * hạn. Brand Admin đi theo phạm vi thương hiệu (`brand-scope.ts`), chốt này không áp cho họ.
 *
 * Như `brand-scope.ts`: module không tự viết `WHERE operations_staff_id = ...`. Danh sách lọc bằng các hàm
 * `machineScoped*` dưới đây; trang chi tiết và thao tác trên một bản ghi gắn `@InMachineScope(kind)` để guard kiểm
 * qua `machineScopeCheck` (403 `FORBIDDEN_SCOPE`).
 *
 * Phạm vi theo người phụ trách HIỆN TẠI, không theo thời gian: đổi người thì người mới thấy toàn bộ lịch sử máy.
 * Máy chưa có người phụ trách vai trò nào thì chỉ Super Admin thấy phần đó (ADR-0070 mục 5). Ngoại lệ duy nhất là
 * hàng kho của thương hiệu chưa có người phụ trách kho đang `ACTIVE`: mọi Inventory Staff đang `ACTIVE` đều thấy và
 * nhận thông báo cho tới khi thương hiệu có hóa đơn chiếm dụng trên máy có người phụ trách (ADR-0070 mục 4, sửa
 * 21/12/2026).
 */

import {
  sql,
  type Expression,
  type Kysely,
  type RawBuilder,
  type SqlBool,
  type Transaction,
} from 'kysely';
import type { DB } from '../db/types.generated.js';
import type { Principal } from './principal.js';
import { OCCUPYING_RENTAL_STATUSES } from './brand-scope.js';

type Executor = Kysely<DB> | Transaction<DB>;

export type MachineScope =
  | { readonly kind: 'UNRESTRICTED' }
  | {
      readonly kind: 'STAFF';
      readonly userId: string;
      /** Có vai trò Operations Staff: thấy máy có `operations_staff_id` là mình. */
      readonly operations: boolean;
      /** Có vai trò Inventory Staff: thấy máy có `inventory_staff_id` là mình. */
      readonly inventory: boolean;
    };

/**
 * Hàm DUY NHẤT quyết định phạm vi máy của một chủ thể.
 *
 * Khác `resolveBrandScope`, ở đây quyết định theo vai trò: ADR-0070 định nghĩa phạm vi bằng vai trò người phụ trách
 * (vận hành, kho). Tài khoản gắn thương hiệu không bị chốt này giới hạn (đã có phạm vi thương hiệu).
 */
export function resolveMachineScope(principal: Principal): MachineScope {
  if (principal.brandId !== null) return { kind: 'UNRESTRICTED' };
  if (principal.roles.includes('PLATFORM_SUPER_ADMIN')) return { kind: 'UNRESTRICTED' };
  return {
    kind: 'STAFF',
    userId: principal.userId,
    operations: principal.roles.includes('OPERATIONS_STAFF'),
    inventory: principal.roles.includes('INVENTORY_STAFF'),
  };
}

type Ref = string | RawBuilder<unknown>;

function refOf(ref: Ref): RawBuilder<unknown> {
  return typeof ref === 'string' ? sql.ref(ref) : ref;
}

/** Điều kiện "máy `alias` do chủ thể phụ trách", đã biết là STAFF. */
function ownerCondition(scope: Extract<MachineScope, { kind: 'STAFF' }>, alias: string) {
  const parts: RawBuilder<unknown>[] = [];
  if (scope.operations)
    parts.push(sql`${sql.ref(`${alias}.operations_staff_id`)} = ${scope.userId}`);
  if (scope.inventory) parts.push(sql`${sql.ref(`${alias}.inventory_staff_id`)} = ${scope.userId}`);
  if (parts.length === 0) return sql<SqlBool>`false`;
  return sql<SqlBool>`(${sql.join(parts, sql` or `)})`;
}

/**
 * Bản ghi gắn máy qua cột (hoặc biểu thức) `machineRef`. Cột rỗng (bản ghi không gắn máy nào) thì chỉ Super Admin
 * thấy.
 */
export function machineScopedById(scope: MachineScope, machineRef: Ref): Expression<SqlBool> {
  if (scope.kind === 'UNRESTRICTED') return sql<SqlBool>`true`;
  return sql<SqlBool>`exists (
    select 1 from machines ms_scope
     where ms_scope.id = ${refOf(machineRef)}
       and ${ownerCondition(scope, 'ms_scope')}
  )`;
}

/** Bản ghi gắn slot qua cột `slotRef`. */
export function machineScopedBySlot(scope: MachineScope, slotRef: Ref): Expression<SqlBool> {
  if (scope.kind === 'UNRESTRICTED') return sql<SqlBool>`true`;
  return sql<SqlBool>`exists (
    select 1 from machine_slots ss_scope
      join machines ms_scope on ms_scope.id = ss_scope.machine_id
     where ss_scope.id = ${refOf(slotRef)}
       and ${ownerCondition(scope, 'ms_scope')}
  )`;
}

/** Địa điểm có ít nhất một máy chủ thể phụ trách. */
export function machineScopedLocation(scope: MachineScope, locationRef: Ref): Expression<SqlBool> {
  if (scope.kind === 'UNRESTRICTED') return sql<SqlBool>`true`;
  return sql<SqlBool>`exists (
    select 1 from machines ms_scope
     where ms_scope.location_id = ${refOf(locationRef)}
       and ${ownerCondition(scope, 'ms_scope')}
  )`;
}

/**
 * Thương hiệu `brandRef` có người phụ trách kho đang `ACTIVE` (ADR-0070 mục 4, sửa 21/12/2026): có hóa đơn chiếm
 * dụng (`OCCUPYING_RENTAL_STATUSES`) trên một slot của máy có `inventory_staff_id` trỏ tới tài khoản `ACTIVE`.
 */
export function brandHasInventoryOwner(brandRef: Ref): RawBuilder<SqlBool> {
  return sql<SqlBool>`exists (
    select 1 from slot_rentals sr_own
      join machine_slots ss_own on ss_own.id = sr_own.slot_id
      join machines ms_own on ms_own.id = ss_own.machine_id
      join users us_own on us_own.id = ms_own.inventory_staff_id
     where sr_own.brand_id = ${refOf(brandRef)}
       and sr_own.status = any(${sql.val(OCCUPYING_RENTAL_STATUSES)}::slot_rental_status[])
       and us_own.status = 'ACTIVE'
  )`;
}

/**
 * Hàng trong kho (chưa nằm trong slot) của thương hiệu `brandRef` (ADR-0070 mục 4, sửa 21/12/2026):
 * - Thương hiệu đã có người phụ trách kho đang `ACTIVE`: chỉ những người phụ trách đó thấy.
 * - Thương hiệu chưa có người phụ trách kho đang `ACTIVE`: mọi Inventory Staff đang `ACTIVE` đều thấy (không mở cho
 *   tài khoản chỉ có vai trò Operations Staff).
 */
export function machineScopedBrand(scope: MachineScope, brandRef: Ref): Expression<SqlBool> {
  if (scope.kind === 'UNRESTRICTED') return sql<SqlBool>`true`;
  const owned = sql<SqlBool>`exists (
    select 1 from slot_rentals sr_mscope
      join machine_slots ss_scope on ss_scope.id = sr_mscope.slot_id
      join machines ms_scope on ms_scope.id = ss_scope.machine_id
     where sr_mscope.brand_id = ${refOf(brandRef)}
       and sr_mscope.status = any(${sql.val(OCCUPYING_RENTAL_STATUSES)}::slot_rental_status[])
       and ${ownerCondition(scope, 'ms_scope')}
  )`;
  if (!scope.inventory) return owned;
  return sql<SqlBool>`(${owned} or not ${brandHasInventoryOwner(brandRef)})`;
}

/** Chai: thuộc thương hiệu trong phạm vi kho (mục 4), hoặc đang lắp trong slot của máy mình. */
export function machineScopedBottle(
  scope: MachineScope,
  bottleIdRef: Ref,
  brandRef: Ref,
): Expression<SqlBool> {
  if (scope.kind === 'UNRESTRICTED') return sql<SqlBool>`true`;
  return sql<SqlBool>`(${machineScopedBrand(scope, brandRef)} or exists (
    select 1 from machine_slots sb_scope
      join machines ms_scope on ms_scope.id = sb_scope.machine_id
     where sb_scope.active_bottle_id = ${refOf(bottleIdRef)}
       and ${ownerCondition(scope, 'ms_scope')}
  ))`;
}

/** Máy của đơn, của phiếu khiếu nại (đơn trước, máy khách khai sau), của phiếu nạp, của sự kiện chai. */
export const MACHINE_OF = {
  refundClaim: (alias: string) =>
    sql`coalesce((select o_ms.machine_id from orders o_ms where o_ms.id = ${sql.ref(`${alias}.order_id`)}),
                 ${sql.ref(`${alias}.reported_machine_id`)})`,
  footageRequest: (alias: string) =>
    sql`coalesce((select rs_ms.machine_id from refill_sessions rs_ms
                   where rs_ms.id = ${sql.ref(`${alias}.refill_session_id`)}),
                 (select be_ms.machine_id from slot_bottle_events be_ms
                   where be_ms.id = ${sql.ref(`${alias}.slot_bottle_event_id`)}))`,
  cameraEvidence: (alias: string) =>
    sql`coalesce((select rs_ms.machine_id from refill_sessions rs_ms
                   where rs_ms.id = ${sql.ref(`${alias}.refill_session_id`)}),
                 (select be_ms.machine_id from slot_bottle_events be_ms
                   where be_ms.id = ${sql.ref(`${alias}.slot_bottle_event_id`)}),
                 (select coalesce(o_ms.machine_id, rc_ms.reported_machine_id)
                    from refund_claims rc_ms left join orders o_ms on o_ms.id = rc_ms.order_id
                   where rc_ms.id = ${sql.ref(`${alias}.refund_claim_id`)}))`,
  bottleReturn: (alias: string) =>
    sql`(select ss_ms.machine_id from slot_rentals sr_ms
           join machine_slots ss_ms on ss_ms.id = sr_ms.slot_id
          where sr_ms.id = ${sql.ref(`${alias}.slot_rental_id`)})`,
} as const;

/**
 * Loại bản ghi mà `@InMachineScope` kiểm được: bảng và điều kiện phạm vi trên bí danh `t`.
 * Thêm loại mới ở đây, không viết điều kiện ở controller.
 */
const KINDS = {
  machine: { table: 'machines', cond: (s: MachineScope) => machineScopedById(s, 't.id') },
  location: { table: 'locations', cond: (s: MachineScope) => machineScopedLocation(s, 't.id') },
  slot: { table: 'machine_slots', cond: (s: MachineScope) => machineScopedById(s, 't.machine_id') },
  maintenanceTicket: {
    table: 'maintenance_tickets',
    cond: (s: MachineScope) => machineScopedById(s, 't.machine_id'),
  },
  alert: { table: 'alerts', cond: (s: MachineScope) => machineScopedById(s, 't.machine_id') },
  order: { table: 'orders', cond: (s: MachineScope) => machineScopedById(s, 't.machine_id') },
  refundClaim: {
    table: 'refund_claims',
    cond: (s: MachineScope) => machineScopedById(s, MACHINE_OF.refundClaim('t')),
  },
  refillSession: {
    table: 'refill_sessions',
    cond: (s: MachineScope) => machineScopedById(s, 't.machine_id'),
  },
  refillRequest: {
    table: 'refill_requests',
    cond: (s: MachineScope) => machineScopedBySlot(s, 't.slot_id'),
  },
  bottleReturn: {
    table: 'bottle_returns',
    cond: (s: MachineScope) => machineScopedById(s, MACHINE_OF.bottleReturn('t')),
  },
  footageRequest: {
    table: 'footage_requests',
    cond: (s: MachineScope) => machineScopedById(s, MACHINE_OF.footageRequest('t')),
  },
  cameraEvidence: {
    table: 'camera_evidence',
    cond: (s: MachineScope) => machineScopedById(s, MACHINE_OF.cameraEvidence('t')),
  },
  slotRental: {
    table: 'slot_rentals',
    cond: (s: MachineScope) => machineScopedBySlot(s, 't.slot_id'),
  },
  bottleEvent: {
    table: 'slot_bottle_events',
    cond: (s: MachineScope) => machineScopedById(s, 't.machine_id'),
  },
  shipmentDeclaration: {
    table: 'brand_shipment_declarations',
    cond: (s: MachineScope) => machineScopedBrand(s, 't.brand_id'),
  },
  inventoryBatch: {
    table: 'inventory_batches',
    cond: (s: MachineScope) => machineScopedBrand(s, 't.brand_id'),
  },
  emptyBottleIssue: {
    table: 'empty_bottle_issues',
    cond: (s: MachineScope) => machineScopedBrand(s, 't.brand_id'),
  },
  decantSession: {
    table: 'decant_sessions',
    cond: (s: MachineScope) => machineScopedBrand(s, 't.brand_id'),
  },
  bottle: {
    table: 'bottles',
    cond: (s: MachineScope) => machineScopedBottle(s, 't.id', 't.brand_id'),
  },
  /** Thương hiệu đích của một thao tác kho (tạo phiếu xuất chai rỗng thẳng, ADR-0070 mục 4). */
  brand: { table: 'brands', cond: (s: MachineScope) => machineScopedBrand(s, 't.id') },
} as const;

export type MachineScopedKind = keyof typeof KINDS;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Kiểm một bản ghi có trong phạm vi máy của chủ thể không.
 *
 * - `true`: trong phạm vi, hoặc không có bản ghi đó (để handler trả 404 như cũ), hoặc id sai dạng (để handler
 *   trả 400 như cũ).
 * - `false`: bản ghi có thật nhưng nằm ngoài phạm vi → người gọi ném 403 `FORBIDDEN_SCOPE`.
 */
export async function machineScopeCheck(
  executor: Executor,
  scope: MachineScope,
  kind: MachineScopedKind,
  id: unknown,
): Promise<boolean> {
  if (scope.kind === 'UNRESTRICTED') return true;
  if (typeof id !== 'string' || !UUID.test(id)) return true;
  const { table, cond } = KINDS[kind];
  const result = await sql<{ ok: boolean }>`
    select (${cond(scope)}) as ok from ${sql.table(table)} t where t.id = ${id}
  `.execute(executor);
  const row = result.rows[0];
  return row === undefined || row.ok;
}
