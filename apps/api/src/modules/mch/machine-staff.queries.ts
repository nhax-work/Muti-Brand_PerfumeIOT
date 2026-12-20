/**
 * Người phụ trách máy và chuyển việc đang dở khi đổi người (ADR-0066 mục 1, 2).
 *
 * MCH giữ hai cột trên `machines`; việc cần chuyển nằm ở bảng của MNT, ALR, ORD, EVD. Chuyển bằng SQL trong
 * cùng transaction với lần đổi người, để không có lúc máy đã đổi người mà việc cũ còn nằm ở người trước.
 */

import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type { MachineStaffRole } from '../../shared/db/machine-staff.js';

type Executor = Kysely<DB>;

/** Phiếu chưa bắt đầu xử lý. Phiếu đang làm tại máy (IN_PROGRESS, POST_TEST) ở lại với người đang làm. */
const REASSIGNABLE_TICKET_STATUSES = ['OPEN', 'ASSIGNED', 'REOPENED', 'WAITING_PART'] as const;
/** Cảnh báo chưa ai bắt tay xử lý. */
const REASSIGNABLE_ALERT_STATUSES = ['OPEN', 'ACKNOWLEDGED'] as const;
const INVENTORY_ALERT_TYPES = ['LOW_STOCK', 'SLOT_EMPTY'] as const;

const ROLE_CODE: Record<MachineStaffRole, string> = {
  OPERATIONS: 'OPERATIONS_STAFF',
  INVENTORY: 'INVENTORY_STAFF',
};

export interface MachineStaff {
  readonly operationsStaffId: string | null;
  readonly inventoryStaffId: string | null;
}

export type StaffEligibility = 'OK' | 'WRONG_ROLE' | 'NO_IDENTITY';

export interface ReassignedWork {
  readonly tickets: string[];
  readonly alerts: string[];
  readonly refundClaims: string[];
  readonly footageRequests: string[];
}

@Injectable()
export class MachineStaffQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  /** Tài khoản nền tảng ACTIVE giữ đúng vai trò, và đã có CCCD chưa bị xóa (ADR-0066 mục 7). */
  async eligibility(
    userId: string,
    role: MachineStaffRole,
    executor: Executor = this.db,
  ): Promise<StaffEligibility> {
    const row = await executor
      .selectFrom('users as u')
      .select((eb) => [
        eb
          .exists(
            eb
              .selectFrom('staff_identity_documents as d')
              .select('d.user_id')
              .whereRef('d.user_id', '=', 'u.id')
              .where('d.purged_at', 'is', null),
          )
          .as('has_identity'),
      ])
      .where('u.id', '=', userId)
      .where('u.status', '=', 'ACTIVE')
      .where('u.brand_id', 'is', null)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('user_roles as ur')
            .innerJoin('roles as r', 'r.id', 'ur.role_id')
            .select('ur.id')
            .whereRef('ur.user_id', '=', 'u.id')
            .where('r.code', '=', ROLE_CODE[role]),
        ),
      )
      .executeTakeFirst();
    if (!row) return 'WRONG_ROLE';
    return row.has_identity ? 'OK' : 'NO_IDENTITY';
  }

  async lockStaff(machineId: string, tx: Executor): Promise<MachineStaff | undefined> {
    const row = await tx
      .selectFrom('machines')
      .select(['operations_staff_id', 'inventory_staff_id'])
      .where('id', '=', machineId)
      .forUpdate()
      .executeTakeFirst();
    return row
      ? { operationsStaffId: row.operations_staff_id, inventoryStaffId: row.inventory_staff_id }
      : undefined;
  }

  async updateStaff(
    machineId: string,
    staff: MachineStaff,
    operationsChanged: boolean,
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('machines')
      .set({
        operations_staff_id: staff.operationsStaffId,
        inventory_staff_id: staff.inventoryStaffId,
        // Người vận hành mới chưa được nhắc mốc kiểm tra định kỳ hiện tại (FR-MNT-19).
        ...(operationsChanged ? { last_periodic_reminder_for: null } : {}),
        updated_at: new Date(),
      })
      .where('id', '=', machineId)
      .execute();
  }

  /**
   * Chuyển việc chưa xong của máy sang người phụ trách mới của vai trò `role`. `assignee = null` là bỏ giao.
   * Yêu cầu trích hình không giao cho chính người chịu trách nhiệm của sự kiện chai (không tự làm chứng).
   */
  async reassignOpenWork(
    machineId: string,
    role: MachineStaffRole,
    assignee: string | null,
    actorId: string,
    at: Date,
    tx: Executor,
  ): Promise<ReassignedWork> {
    const alerts = await tx
      .updateTable('alerts')
      .set({ assigned_to: assignee })
      .where('machine_id', '=', machineId)
      .where('status', 'in', REASSIGNABLE_ALERT_STATUSES)
      .where('type', role === 'INVENTORY' ? 'in' : 'not in', INVENTORY_ALERT_TYPES)
      .where(sql<boolean>`assigned_to IS DISTINCT FROM ${assignee}`)
      .returning('id')
      .execute();
    if (role === 'INVENTORY') {
      return {
        tickets: [],
        alerts: alerts.map((r) => r.id),
        refundClaims: [],
        footageRequests: [],
      };
    }

    const tickets = await tx
      .selectFrom('maintenance_tickets')
      .select(['id', 'status'])
      .where('machine_id', '=', machineId)
      .where('status', 'in', REASSIGNABLE_TICKET_STATUSES)
      .where(sql<boolean>`assigned_to IS DISTINCT FROM ${assignee}`)
      .forUpdate()
      .execute();
    const staffName = assignee
      ? ((
          await tx
            .selectFrom('users')
            .select('full_name')
            .where('id', '=', assignee)
            .executeTakeFirst()
        )?.full_name ?? assignee)
      : null;
    for (const ticket of tickets) {
      const nextStatus =
        assignee === null && ticket.status === 'ASSIGNED'
          ? 'OPEN'
          : assignee !== null && ticket.status === 'OPEN'
            ? 'ASSIGNED'
            : ticket.status;
      await tx
        .updateTable('maintenance_tickets')
        .set({ assigned_to: assignee, status: nextStatus, updated_at: at })
        .where('id', '=', ticket.id)
        .execute();
      await tx
        .insertInto('maintenance_activities')
        .values({
          ticket_id: ticket.id,
          actor_id: actorId,
          activity_type: 'ASSIGNED',
          from_status: ticket.status,
          to_status: nextStatus,
          notes: staffName
            ? translate(DEFAULT_LOCALE, 'mch.staffTicketReassigned', { staff: staffName })
            : translate(DEFAULT_LOCALE, 'mch.staffTicketUnassigned'),
        })
        .execute();
    }

    const claims = await tx
      .updateTable('refund_claims as rc')
      .set({ assigned_to: assignee, assigned_at: assignee ? at : null })
      .where('rc.status', '=', 'OPEN')
      .where(sql<boolean>`rc.assigned_to IS DISTINCT FROM ${assignee}`)
      .where((eb) =>
        eb.or([
          eb('rc.reported_machine_id', '=', machineId),
          eb(
            'rc.order_id',
            'in',
            eb.selectFrom('orders').select('id').where('machine_id', '=', machineId),
          ),
        ]),
      )
      .returning('rc.id')
      .execute();

    const footage = await sql<{ id: string }>`
      UPDATE footage_requests fr
         SET assigned_to = CASE WHEN e.responsible_user_id = ${assignee} THEN NULL ELSE ${assignee}::uuid END
        FROM footage_requests f
        LEFT JOIN refill_sessions rs ON rs.id = f.refill_session_id
        LEFT JOIN slot_bottle_events e ON e.id = f.slot_bottle_event_id
       WHERE fr.id = f.id
         AND f.status = 'OPEN'
         AND coalesce(rs.machine_id, e.machine_id) = ${machineId}
         AND f.assigned_to IS DISTINCT FROM
             (CASE WHEN e.responsible_user_id = ${assignee} THEN NULL ELSE ${assignee}::uuid END)
      RETURNING fr.id`.execute(tx);

    return {
      tickets: tickets.map((t) => t.id),
      alerts: alerts.map((r) => r.id),
      refundClaims: claims.map((r) => r.id),
      footageRequests: footage.rows.map((r) => r.id),
    };
  }

  async machineName(machineId: string, executor: Executor = this.db): Promise<string> {
    const row = await executor
      .selectFrom('machines')
      .select('display_name')
      .where('id', '=', machineId)
      .executeTakeFirst();
    return row?.display_name ?? machineId;
  }
}
