/**
 * Nhật ký chai của slot (FR-MCH-23, ADR-0066 mục 3). MCH ghi lúc công tắc bình đổi trạng thái và lúc mở khóa
 * bằng mã tem; INV ghi lúc đóng phiếu nạp. Cùng một hàm để mọi dòng có đủ ngữ cảnh như nhau: máy, chai hệ
 * thống ghi lúc đó, hóa đơn đang giữ slot, hai người phụ trách máy.
 *
 * Người chịu trách nhiệm của một lần rút hay cắm lại: phiếu nạp đang mở của slot, rồi phiếu bảo trì đang làm
 * của máy; không có cả hai thì để trống (`UNATTRIBUTED`).
 */

import type { Kysely, Transaction } from 'kysely';
import { OCCUPYING_RENTAL_STATUSES } from '../scoping/index.js';
import type { BottleEventAttribution, SlotBottleEventKind } from './types.generated.js';
import type { DB } from './types.generated.js';

type Executor = Kysely<DB> | Transaction<DB>;

export interface HandlingAttribution {
  readonly attribution: BottleEventAttribution;
  readonly responsibleUserId: string | null;
  readonly refillSessionId: string | null;
  readonly maintenanceTicketId: string | null;
}

export interface NewSlotBottleEvent {
  readonly slotId: string;
  readonly kind: SlotBottleEventKind;
  readonly occurredAt: Date;
  readonly attribution: HandlingAttribution;
  readonly sealPhotoKey?: string | null;
  readonly note?: string | null;
  readonly selfConfirmed?: boolean | null;
}

export interface RecordedSlotBottleEvent {
  readonly id: string;
  readonly machineId: string;
  readonly slotNumber: number;
  readonly bottleId: string | null;
  readonly slotRentalId: string | null;
  readonly brandId: string | null;
}

/** Ai đang được phép đụng vào chai của slot lúc này. */
export async function attributeBottleHandling(
  executor: Executor,
  machineId: string,
  slotId: string,
): Promise<HandlingAttribution> {
  const refill = await executor
    .selectFrom('refill_sessions')
    .select(['id', 'performed_by'])
    .where('slot_id', '=', slotId)
    .where('status', '=', 'STARTED')
    .orderBy('started_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (refill) {
    return {
      attribution: 'REFILL_SESSION',
      responsibleUserId: refill.performed_by,
      refillSessionId: refill.id,
      maintenanceTicketId: null,
    };
  }
  const ticket = await executor
    .selectFrom('maintenance_tickets')
    .select(['id', 'assigned_to'])
    .where('machine_id', '=', machineId)
    .where('status', '=', 'IN_PROGRESS')
    .where('assigned_to', 'is not', null)
    .orderBy('updated_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (ticket?.assigned_to) {
    return {
      attribution: 'MAINTENANCE_TICKET',
      responsibleUserId: ticket.assigned_to,
      refillSessionId: null,
      maintenanceTicketId: ticket.id,
    };
  }
  return unattributed();
}

export function unattributed(): HandlingAttribution {
  return {
    attribution: 'UNATTRIBUTED',
    responsibleUserId: null,
    refillSessionId: null,
    maintenanceTicketId: null,
  };
}

export function attributedToUser(userId: string): HandlingAttribution {
  return {
    attribution: 'USER',
    responsibleUserId: userId,
    refillSessionId: null,
    maintenanceTicketId: null,
  };
}

export async function recordSlotBottleEvent(
  executor: Executor,
  event: NewSlotBottleEvent,
): Promise<RecordedSlotBottleEvent> {
  const slot = await executor
    .selectFrom('machine_slots as s')
    .innerJoin('machines as m', 'm.id', 's.machine_id')
    .select([
      's.machine_id',
      's.slot_number',
      's.active_bottle_id',
      'm.operations_staff_id',
      'm.inventory_staff_id',
    ])
    .where('s.id', '=', event.slotId)
    .executeTakeFirstOrThrow();
  const rental = await executor
    .selectFrom('slot_rentals')
    .select(['id', 'brand_id'])
    .where('slot_id', '=', event.slotId)
    .where('status', 'in', OCCUPYING_RENTAL_STATUSES)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  const row = await executor
    .insertInto('slot_bottle_events')
    .values({
      machine_id: slot.machine_id,
      slot_id: event.slotId,
      bottle_id: slot.active_bottle_id,
      slot_rental_id: rental?.id ?? null,
      brand_id: rental?.brand_id ?? null,
      kind: event.kind,
      occurred_at: event.occurredAt,
      attribution: event.attribution.attribution,
      responsible_user_id: event.attribution.responsibleUserId,
      refill_session_id: event.attribution.refillSessionId,
      maintenance_ticket_id: event.attribution.maintenanceTicketId,
      operations_staff_id: slot.operations_staff_id,
      inventory_staff_id: slot.inventory_staff_id,
      seal_photo_key: event.sealPhotoKey ?? null,
      note: event.note ?? null,
      self_confirmed: event.selfConfirmed ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return {
    id: row.id,
    machineId: slot.machine_id,
    slotNumber: slot.slot_number,
    bottleId: slot.active_bottle_id,
    slotRentalId: rental?.id ?? null,
    brandId: rental?.brand_id ?? null,
  };
}
