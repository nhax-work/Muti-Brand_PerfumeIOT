/**
 * Nhật ký chai của slot (FR-MCH-23, ADR-0066 mục 3). Ghi qua shared/db/slot-bottle-events.ts; file này đọc
 * ra cho trang máy (nhân sự nền tảng) và trang slot của Brand Admin, và giữ trạng thái công tắc gần nhất để
 * chỉ ghi khi đổi.
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type {
  BottleEventAttribution,
  FootageRequestStatus,
  SlotBottleEventKind,
} from '../../shared/db/types.generated.js';

type Executor = Kysely<DB>;

export interface BottleEventRecord {
  readonly id: string;
  readonly machineId: string;
  readonly slotId: string;
  readonly slotNumber: number;
  readonly bottleId: string | null;
  readonly bottleIdentifier: string | null;
  readonly slotRentalId: string | null;
  readonly brandId: string | null;
  readonly kind: SlotBottleEventKind;
  readonly occurredAt: Date;
  readonly attribution: BottleEventAttribution;
  readonly responsibleUserId: string | null;
  readonly responsibleName: string | null;
  readonly refillSessionId: string | null;
  readonly maintenanceTicketId: string | null;
  readonly ticketNumber: string | null;
  readonly operationsStaffId: string | null;
  readonly operationsStaffName: string | null;
  readonly inventoryStaffId: string | null;
  readonly inventoryStaffName: string | null;
  readonly hasSealPhoto: boolean;
  readonly note: string | null;
  readonly selfConfirmed: boolean | null;
  readonly footageRequestId: string | null;
  readonly footageRequestStatus: FootageRequestStatus | null;
}

export interface BottleEventFilter {
  readonly machineId?: string | undefined;
  readonly slotRentalId?: string | undefined;
  readonly slotId?: string | undefined;
  readonly page: number;
  readonly pageSize: number;
}

@Injectable()
export class BottleEventsQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Lưu trạng thái công tắc chắc chắn mới nhất. Khóa dòng slot nên hai bản tin cùng lúc không cùng thấy
   * một lần đổi.
   *
   * @returns trạng thái trước đó nếu vừa đổi; `undefined` nếu không đổi
   */
  async recordPresence(
    slotId: string,
    state: 'PRESENT' | 'ABSENT',
    tx: Executor,
  ): Promise<{ previous: 'PRESENT' | 'ABSENT' | null } | undefined> {
    const current = await tx
      .selectFrom('machine_slots')
      .select('last_bottle_presence')
      .where('id', '=', slotId)
      .forUpdate()
      .executeTakeFirst();
    if (!current || current.last_bottle_presence === state) return undefined;
    await tx
      .updateTable('machine_slots')
      .set({ last_bottle_presence: state })
      .where('id', '=', slotId)
      .execute();
    return { previous: current.last_bottle_presence as 'PRESENT' | 'ABSENT' | null };
  }

  /** Người chịu trách nhiệm của lần rút hoặc cắm lại gần nhất — để gắn cờ tự xác nhận khi mở khóa. */
  async lastHandler(slotId: string, tx: Executor): Promise<string | null> {
    const row = await tx
      .selectFrom('slot_bottle_events')
      .select('responsible_user_id')
      .where('slot_id', '=', slotId)
      .where('kind', 'in', ['REMOVED', 'REINSERTED'])
      .orderBy('occurred_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row?.responsible_user_id ?? null;
  }

  async list(filter: BottleEventFilter): Promise<{ items: BottleEventRecord[]; total: number }> {
    let base = this.db.selectFrom('slot_bottle_events as e');
    if (filter.machineId) base = base.where('e.machine_id', '=', filter.machineId);
    if (filter.slotRentalId) base = base.where('e.slot_rental_id', '=', filter.slotRentalId);
    if (filter.slotId) base = base.where('e.slot_id', '=', filter.slotId);
    const [rows, count] = await Promise.all([
      this.detail()
        .where('e.id', 'in', base.select('e.id'))
        .orderBy('e.occurred_at', 'desc')
        .orderBy('e.created_at', 'desc')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toRecord), total: Number(count.total) };
  }

  async find(id: string): Promise<BottleEventRecord | null> {
    const row = await this.detail().where('e.id', '=', id).executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  async photoKey(id: string): Promise<{ key: string; brandId: string | null } | null> {
    const row = await this.db
      .selectFrom('slot_bottle_events')
      .select(['seal_photo_key', 'brand_id'])
      .where('id', '=', id)
      .executeTakeFirst();
    return row?.seal_photo_key ? { key: row.seal_photo_key, brandId: row.brand_id } : null;
  }

  async userName(userId: string, executor: Executor): Promise<string | null> {
    const row = await executor
      .selectFrom('users')
      .select('full_name')
      .where('id', '=', userId)
      .executeTakeFirst();
    return row?.full_name ?? null;
  }

  async machineName(machineId: string, executor: Executor): Promise<string> {
    const row = await executor
      .selectFrom('machines')
      .select('display_name')
      .where('id', '=', machineId)
      .executeTakeFirst();
    return row?.display_name ?? machineId;
  }

  /** Brand của hóa đơn — để kiểm phạm vi khi Brand Admin xem lịch sử chai của hóa đơn. */
  async rentalBrand(rentalId: string): Promise<string | null> {
    const row = await this.db
      .selectFrom('slot_rentals')
      .select('brand_id')
      .where('id', '=', rentalId)
      .executeTakeFirst();
    return row?.brand_id ?? null;
  }

  private detail() {
    return this.db
      .selectFrom('slot_bottle_events as e')
      .innerJoin('machine_slots as ms', 'ms.id', 'e.slot_id')
      .leftJoin('bottles as b', 'b.id', 'e.bottle_id')
      .leftJoin('users as ru', 'ru.id', 'e.responsible_user_id')
      .leftJoin('users as ou', 'ou.id', 'e.operations_staff_id')
      .leftJoin('users as iu', 'iu.id', 'e.inventory_staff_id')
      .leftJoin('maintenance_tickets as t', 't.id', 'e.maintenance_ticket_id')
      .select([
        'e.id',
        'e.machine_id',
        'e.slot_id',
        'ms.slot_number',
        'e.bottle_id',
        'b.identifier as bottle_identifier',
        'e.slot_rental_id',
        'e.brand_id',
        'e.kind',
        'e.occurred_at',
        'e.attribution',
        'e.responsible_user_id',
        'ru.full_name as responsible_name',
        'e.refill_session_id',
        'e.maintenance_ticket_id',
        't.ticket_number',
        'e.operations_staff_id',
        'ou.full_name as operations_staff_name',
        'e.inventory_staff_id',
        'iu.full_name as inventory_staff_name',
        sql<boolean>`e.seal_photo_key IS NOT NULL`.as('has_seal_photo'),
        'e.note',
        'e.self_confirmed',
      ])
      .select((eb) => [
        eb
          .selectFrom('footage_requests as fr')
          .select('fr.id')
          .whereRef('fr.slot_bottle_event_id', '=', 'e.id')
          .orderBy('fr.created_at', 'desc')
          .limit(1)
          .as('footage_request_id'),
        eb
          .selectFrom('footage_requests as fr')
          .select('fr.status')
          .whereRef('fr.slot_bottle_event_id', '=', 'e.id')
          .orderBy('fr.created_at', 'desc')
          .limit(1)
          .as('footage_request_status'),
      ]);
  }
}

function toRecord(row: {
  id: string;
  machine_id: string;
  slot_id: string;
  slot_number: number;
  bottle_id: string | null;
  bottle_identifier: string | null;
  slot_rental_id: string | null;
  brand_id: string | null;
  kind: SlotBottleEventKind;
  occurred_at: Date;
  attribution: BottleEventAttribution;
  responsible_user_id: string | null;
  responsible_name: string | null;
  refill_session_id: string | null;
  maintenance_ticket_id: string | null;
  ticket_number: string | null;
  operations_staff_id: string | null;
  operations_staff_name: string | null;
  inventory_staff_id: string | null;
  inventory_staff_name: string | null;
  has_seal_photo: boolean;
  note: string | null;
  self_confirmed: boolean | null;
  footage_request_id: string | null;
  footage_request_status: FootageRequestStatus | null;
}): BottleEventRecord {
  return {
    id: row.id,
    machineId: row.machine_id,
    slotId: row.slot_id,
    slotNumber: row.slot_number,
    bottleId: row.bottle_id,
    bottleIdentifier: row.bottle_identifier,
    slotRentalId: row.slot_rental_id,
    brandId: row.brand_id,
    kind: row.kind,
    occurredAt: row.occurred_at,
    attribution: row.attribution,
    responsibleUserId: row.responsible_user_id,
    responsibleName: row.responsible_name,
    refillSessionId: row.refill_session_id,
    maintenanceTicketId: row.maintenance_ticket_id,
    ticketNumber: row.ticket_number,
    operationsStaffId: row.operations_staff_id,
    operationsStaffName: row.operations_staff_name,
    inventoryStaffId: row.inventory_staff_id,
    inventoryStaffName: row.inventory_staff_name,
    hasSealPhoto: row.has_seal_photo,
    note: row.note,
    selfConfirmed: row.self_confirmed,
    footageRequestId: row.footage_request_id,
    footageRequestStatus: row.footage_request_status,
  };
}
