/**
 * SQL và Kysely queries cho Module MNT (Bảo trì) — FR-MNT-01 ÷ 14.
 */

import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { currentBottlePresence } from '../../shared/device/bottle-presence.js';
import { machineStaffOf } from '../../shared/db/machine-staff.js';
import { machineScopedById, type MachineScope } from '../../shared/scoping/index.js';
import type {
  AlertSeverity,
  TicketPriority,
  TicketStatus,
} from '../../shared/db/types.generated.js';

type Executor = Kysely<DB>;

export interface MaintenanceTicketRecord {
  readonly id: string;
  readonly brandId: string | null;
  readonly machineId: string;
  readonly sourceAlertId: string | null;
  readonly ticketNumber: string;
  readonly category: string;
  readonly severity: AlertSeverity;
  readonly priority: TicketPriority;
  readonly status: TicketStatus;
  readonly assignedTo: string | null;
  readonly dueAt: Date | null;
  readonly startedAt: Date | null;
  readonly resolvedAt: Date | null;
  readonly closedAt: Date | null;
  readonly diagnosis: string | null;
  readonly correctiveAction: string | null;
  readonly replacementParts: string[] | null;
  readonly cost: string | null;
  readonly postTestResult: string | null;
  readonly postTestedBy: string | null;
  readonly postTestedAt: Date | null;
  readonly downtimeMinutes: number | null;
  readonly warrantyProvider: string | null;
  readonly warrantyReference: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface MaintenanceActivityRecord {
  readonly id: string;
  readonly ticketId: string;
  readonly actorId: string;
  readonly activityType: string;
  readonly fromStatus: TicketStatus | null;
  readonly toStatus: TicketStatus | null;
  readonly notes: string | null;
  readonly attachments: unknown;
  readonly createdAt: Date;
}

export interface TicketFilter {
  readonly page?: number;
  readonly pageSize?: number;
  readonly machineId?: string;
  readonly status?: TicketStatus;
  readonly assignedTo?: string;
  /** Nhân sự chỉ thấy phiếu của máy mình phụ trách (ADR-0068). */
  readonly scope?: MachineScope;
}

export interface CreateTicketParams {
  readonly machineId: string;
  readonly category: string;
  readonly severity: AlertSeverity;
  readonly priority: TicketPriority;
  readonly dueAt?: Date | null;
  readonly description?: string | null;
  readonly sourceAlertId?: string | null;
  /** Người được giao ngay lúc tạo — phiếu bắt đầu ở ASSIGNED thay vì OPEN. */
  readonly assignedTo?: string | null;
  /** Chỉ phiếu WARRANTY (FR-MNT-20). */
  readonly warrantyProvider?: string | null;
  readonly warrantyReference?: string | null;
}

function mapTicket(row: Record<string, unknown>): MaintenanceTicketRecord {
  let replacementParts: string[] | null = null;
  if (Array.isArray(row.replacement_parts)) {
    replacementParts = row.replacement_parts as string[];
  } else if (typeof row.replacement_parts === 'string') {
    try {
      replacementParts = JSON.parse(row.replacement_parts) as string[];
    } catch {
      replacementParts = null;
    }
  }

  return {
    id: String(row.id),
    brandId: row.brand_id ? String(row.brand_id) : null,
    machineId: String(row.machine_id),
    sourceAlertId: row.source_alert_id ? String(row.source_alert_id) : null,
    ticketNumber: String(row.ticket_number),
    category: String(row.category),
    severity: row.severity as AlertSeverity,
    priority: row.priority as TicketPriority,
    status: row.status as TicketStatus,
    assignedTo: row.assigned_to ? String(row.assigned_to) : null,
    dueAt: row.due_at ? new Date(row.due_at as string | number | Date) : null,
    startedAt: row.started_at ? new Date(row.started_at as string | number | Date) : null,
    resolvedAt: row.resolved_at ? new Date(row.resolved_at as string | number | Date) : null,
    closedAt: row.closed_at ? new Date(row.closed_at as string | number | Date) : null,
    diagnosis: row.diagnosis ? String(row.diagnosis) : null,
    correctiveAction: row.corrective_action ? String(row.corrective_action) : null,
    replacementParts,
    cost: row.cost !== null && row.cost !== undefined ? String(row.cost) : null,
    postTestResult: row.post_test_result ? String(row.post_test_result) : null,
    postTestedBy: row.post_tested_by ? String(row.post_tested_by) : null,
    postTestedAt: row.post_tested_at
      ? new Date(row.post_tested_at as string | number | Date)
      : null,
    downtimeMinutes: row.downtime_minutes != null ? Number(row.downtime_minutes) : null,
    warrantyProvider: row.warranty_provider ? String(row.warranty_provider) : null,
    warrantyReference: row.warranty_reference ? String(row.warranty_reference) : null,
    createdAt: new Date(row.created_at as string | number | Date),
    updatedAt: new Date(row.updated_at as string | number | Date),
  };
}

/** Nhóm phiếu của kiểm tra định kỳ (FR-MNT-18, 19). */
export const PERIODIC_INSPECTION = 'PERIODIC_INSPECTION';

/** Loại cảnh báo máy mất kết nối (FR-ALR-01) — phiếu tự tạo theo job, không ngay khi có cảnh báo. */
export const MACHINE_OFFLINE_ALERT = 'MACHINE_OFFLINE';

/** Nhóm phiếu tự tạo khi nhân viên tự chuyển máy sang bảo trì hoặc ép bảo trì (ADR-0050). */
export const OPERATOR_MAINTENANCE = 'OPERATOR_MAINTENANCE';

/** Loại cảnh báo tạo phiếu ngay khi cảnh báo được tạo (ADR-0038 mục 1.1). */
export const AUTO_TICKET_ALERT_TYPES: ReadonlySet<string> = new Set([
  'CONSECUTIVE_DISPENSE_FAILURES',
  'ACTUATOR_FAULT',
]);

/** Nhóm phiếu chỉ hệ thống tạo — người dùng tạo phiếu với các nhóm này bị từ chối (ADR-0038 mục 2). */
export const SYSTEM_TICKET_CATEGORIES: ReadonlySet<string> = new Set([
  PERIODIC_INSPECTION,
  MACHINE_OFFLINE_ALERT,
  OPERATOR_MAINTENANCE,
  ...AUTO_TICKET_ALERT_TYPES,
]);

/** Nhóm phiếu bảo hành: máy hoặc linh kiện gửi nhà cung cấp sửa (FR-MNT-20). */
export const WARRANTY = 'WARRANTY';

const OVERDUE_KEY_PREFIX = 'MAINTENANCE_OVERDUE:';
/** Khóa chống trùng của cảnh báo phiếu quá hạn — một cảnh báo cho mỗi phiếu. */
export const overdueAlertKey = (ticketId: string) => `${OVERDUE_KEY_PREFIX}${ticketId}`;

/** Phiếu chưa xong: chưa đóng và chưa đạt PASS (khớp index `idx_tickets_unfinished_due`). */
const UNFINISHED = sql<boolean>`(status <> 'CLOSED' AND post_test_result IS DISTINCT FROM 'PASS')`;

/** Cùng điều kiện với `UNFINISHED`, trên phiếu đã đọc. */
export function isFinished(ticket: MaintenanceTicketRecord): boolean {
  return ticket.status === 'CLOSED' || ticket.postTestResult === 'PASS';
}

@Injectable()
export class MntQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async transaction<T>(callback: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(callback);
  }

  /**
   * FR-MNT-21 (ADR-0065 mục 4): số các slot hệ thống ghi đang có chai lắp (như lúc đóng phiếu nạp) mà
   * công tắc bình báo không có bình. Cùng quy tắc tin số đo với FR-INV-43; UNKNOWN không tính là thiếu.
   */
  async slotsMissingBottle(
    machineId: string,
    window: { readonly now: Date; readonly maxAgeMs: number },
    tx: Executor,
  ): Promise<number[]> {
    const slots = await tx
      .selectFrom('machine_slots')
      .select(['id', 'slot_number'])
      .where('machine_id', '=', machineId)
      .where('active_bottle_id', 'is not', null)
      .orderBy('slot_number')
      .execute();
    const missing: number[] = [];
    for (const slot of slots) {
      const presence = await currentBottlePresence(tx, slot.id, window.now, window.maxAgeMs);
      if (presence === 'ABSENT') missing.push(slot.slot_number);
    }
    return missing;
  }

  // -----------------------------------------------------------------------------------
  // Phiếu tự tạo từ cảnh báo (FR-ALR-13, ADR-0038 mục 1)
  // -----------------------------------------------------------------------------------

  /**
   * Tạo phiếu gắn với cảnh báo. Cảnh báo đã có phiếu thì không tạo (`uq_ticket_source_alert`) và trả
   * undefined. Phiếu do hệ thống tạo nên không ghi `maintenance_activities`, như phiếu định kỳ.
   */
  async createAlertTicket(
    params: CreateTicketParams & { readonly sourceAlertId: string },
    ticketNumber: string,
    tx: Executor,
  ): Promise<MaintenanceTicketRecord | undefined> {
    const row = await tx
      .insertInto('maintenance_tickets')
      .values({
        machine_id: params.machineId,
        ticket_number: ticketNumber,
        category: params.category,
        severity: params.severity,
        priority: params.priority,
        status: params.assignedTo ? 'ASSIGNED' : 'OPEN',
        assigned_to: params.assignedTo ?? null,
        due_at: params.dueAt ?? null,
        source_alert_id: params.sourceAlertId,
        diagnosis: params.description ?? null,
      })
      .onConflict((oc) =>
        oc.column('source_alert_id').where('source_alert_id', 'is not', null).doNothing(),
      )
      .returningAll()
      .executeTakeFirst();
    return row ? mapTicket(row) : undefined;
  }

  /**
   * Máy đã có phiếu chưa xong tạo từ cảnh báo cùng loại trên cùng slot (hoặc cùng mức máy khi `slotId`
   * null) — lỗi còn đang được xử lý thì cảnh báo mới không sinh thêm phiếu.
   */
  async hasUnfinishedAlertTicket(
    machineId: string,
    alertType: string,
    slotId: string | null,
    tx: Executor,
  ): Promise<boolean> {
    const row = await tx
      .selectFrom('maintenance_tickets as t')
      .innerJoin('alerts as a', 'a.id', 't.source_alert_id')
      .select('t.id')
      .where('t.machine_id', '=', machineId)
      .where('a.type', '=', alertType)
      .where((eb) => (slotId ? eb('a.slot_id', '=', slotId) : eb('a.slot_id', 'is', null)))
      .where('t.status', '<>', 'CLOSED')
      .where(sql<boolean>`t.post_test_result IS DISTINCT FROM 'PASS'`)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Nhân viên vận hành phụ trách máy — người nhận mọi phiếu bảo trì của máy (ADR-0066 mục 2). */
  operationsStaffOf(machineId: string, tx: Executor): Promise<string | null> {
    return machineStaffOf(tx, machineId, 'OPERATIONS');
  }

  /**
   * Máy mất kết nối từ trước `cutoff`, chưa tắt hay gỡ, đang có cảnh báo MACHINE_OFFLINE chưa xử lý mà
   * cảnh báo đó chưa có phiếu.
   */
  async listOfflineTicketCandidates(cutoff: Date): Promise<string[]> {
    const rows = await this.offlineCandidates(this.db, cutoff).select('m.id').execute();
    return rows.map((r) => r.id);
  }

  /** Khóa máy rồi đọc lại điều kiện của `listOfflineTicketCandidates`; trả cảnh báo cần gắn phiếu. */
  async lockOfflineTicketCandidate(
    machineId: string,
    cutoff: Date,
    tx: Executor,
  ): Promise<{ alertId: string; severity: AlertSeverity; title: string } | undefined> {
    await tx.selectFrom('machines').select('id').where('id', '=', machineId).forUpdate().execute();
    const row = await this.offlineCandidates(tx, cutoff)
      .innerJoin('alerts as a', (join) =>
        join
          .onRef('a.machine_id', '=', 'm.id')
          .on('a.type', '=', MACHINE_OFFLINE_ALERT)
          .on('a.status', 'in', ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS']),
      )
      .select(['a.id as alertId', 'a.severity', 'a.title'])
      .where('m.id', '=', machineId)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('maintenance_tickets as t')
              .select('t.id')
              .whereRef('t.source_alert_id', '=', 'a.id'),
          ),
        ),
      )
      .orderBy('a.first_occurred_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row;
  }

  private offlineCandidates(executor: Executor, cutoff: Date) {
    return executor
      .selectFrom('machines as m')
      .where('m.status', '=', 'OFFLINE')
      .where((eb) => eb.or([eb('m.last_seen_at', 'is', null), eb('m.last_seen_at', '<', cutoff)]))
      .where('m.operating_mode', '<>', 'DISABLED')
      .where('m.decommissioned_at', 'is', null)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('alerts as oa')
            .select('oa.id')
            .whereRef('oa.machine_id', '=', 'm.id')
            .where('oa.type', '=', MACHINE_OFFLINE_ALERT)
            .where('oa.status', 'in', ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'])
            .where((inner) =>
              inner.not(
                inner.exists(
                  inner
                    .selectFrom('maintenance_tickets as ot')
                    .select('ot.id')
                    .whereRef('ot.source_alert_id', '=', 'oa.id'),
                ),
              ),
            ),
        ),
      );
  }

  async findTicketById(
    id: string,
    executor: Executor = this.db,
  ): Promise<MaintenanceTicketRecord | undefined> {
    const row = await executor
      .selectFrom('maintenance_tickets')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();

    return row ? mapTicket(row) : undefined;
  }

  /** Khóa dòng phiếu. Gọi SAU khi đã khóa dòng máy (thứ tự máy → phiếu) nếu luồng cần cả hai. */
  async lockTicket(id: string, tx: Executor): Promise<MaintenanceTicketRecord | undefined> {
    const row = await tx
      .selectFrom('maintenance_tickets')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    return row ? mapTicket(row) : undefined;
  }

  /** Họ tên người dùng (bảng của USR, chỉ đọc); không thấy thì dùng mã. */
  async userName(userId: string, executor: Executor): Promise<string> {
    const row = await executor
      .selectFrom('users')
      .select('full_name')
      .where('id', '=', userId)
      .executeTakeFirst();
    return row?.full_name ?? userId;
  }

  /** Tên hiển thị của máy (bảng của MCH, chỉ đọc). */
  async machineName(machineId: string, executor: Executor): Promise<string | null> {
    const row = await executor
      .selectFrom('machines')
      .select('display_name')
      .where('id', '=', machineId)
      .executeTakeFirst();
    return row?.display_name ?? null;
  }

  /** FR-MNT-19: phiếu kiểm tra định kỳ chưa xong của máy, ở bất kỳ trạng thái nào. */
  async findUnfinishedPeriodicTicket(
    machineId: string,
    tx: Executor,
  ): Promise<MaintenanceTicketRecord | undefined> {
    const row = await tx
      .selectFrom('maintenance_tickets')
      .selectAll()
      .where('machine_id', '=', machineId)
      .where('category', '=', PERIODIC_INSPECTION)
      .where(UNFINISHED)
      .orderBy('created_at')
      .limit(1)
      .executeTakeFirst();
    return row ? mapTicket(row) : undefined;
  }

  /** Phiếu chưa xong của máy, cũ trước. */
  async listUnfinishedTickets(
    machineId: string,
    tx: Executor,
  ): Promise<{ id: string; category: string }[]> {
    return tx
      .selectFrom('maintenance_tickets')
      .select(['id', 'category'])
      .where('machine_id', '=', machineId)
      .where(UNFINISHED)
      .orderBy('created_at')
      .execute();
  }

  /**
   * Đóng phiếu `OPERATOR_MAINTENANCE` chưa ai bắt đầu của máy và ghi nhật ký (ADR-0050).
   *
   * @returns phiếu đã đóng, kèm trạng thái trước khi đóng
   */
  async closeUnstartedOperatorTickets(
    machineId: string,
    actorId: string,
    at: Date,
    tx: Executor,
  ): Promise<{ id: string; status: TicketStatus }[]> {
    const tickets = await tx
      .selectFrom('maintenance_tickets')
      .select(['id', 'status'])
      .where('machine_id', '=', machineId)
      .where('category', '=', OPERATOR_MAINTENANCE)
      .where('status', 'in', ['OPEN', 'ASSIGNED'])
      .where(UNFINISHED)
      .forUpdate()
      .execute();
    for (const ticket of tickets) {
      await tx
        .updateTable('maintenance_tickets')
        .set({ status: 'CLOSED', closed_at: at, updated_at: at })
        .where('id', '=', ticket.id)
        .execute();
      await tx
        .insertInto('maintenance_activities')
        .values({
          ticket_id: ticket.id,
          actor_id: actorId,
          activity_type: 'CANCELLED',
          from_status: ticket.status,
          to_status: 'CLOSED',
          notes: translate(DEFAULT_LOCALE, 'mnt.activityCancelled'),
        })
        .execute();
    }
    return tickets;
  }

  /**
   * Phiếu chưa xong đã quá hạn mà chưa nhắc kể từ `remindedBefore`. Mốc nhắc là lần xảy ra gần nhất của
   * cảnh báo MAINTENANCE_OVERDUE (bảng của ALR, chỉ đọc).
   */
  async listOverdueTicketIds(now: Date, remindedBefore: Date): Promise<string[]> {
    const rows = await this.db
      .selectFrom('maintenance_tickets')
      .select('maintenance_tickets.id')
      .where('due_at', '<', now)
      .where(UNFINISHED)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('alerts as a')
              .select('a.id')
              .where(
                'a.deduplication_key',
                '=',
                sql<string>`${OVERDUE_KEY_PREFIX}::text || maintenance_tickets.id::text`,
              )
              .where('a.last_occurred_at', '>', remindedBefore),
          ),
        ),
      )
      .execute();
    return rows.map((r) => r.id);
  }

  async listTickets(
    filter: TicketFilter,
    executor: Executor = this.db,
  ): Promise<{ items: MaintenanceTicketRecord[]; total: number }> {
    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
    const offset = (page - 1) * pageSize;

    let base = executor
      .selectFrom('maintenance_tickets')
      .where(
        machineScopedById(
          filter.scope ?? { kind: 'UNRESTRICTED' },
          'maintenance_tickets.machine_id',
        ),
      );
    if (filter.machineId) {
      base = base.where('machine_id', '=', filter.machineId);
    }
    if (filter.status) {
      base = base.where('status', '=', filter.status);
    }
    if (filter.assignedTo) {
      base = base.where('assigned_to', '=', filter.assignedTo);
    }

    const countRes = await base
      .select((eb) => eb.fn.count<string>('id').as('count'))
      .executeTakeFirst();
    const total = Number(countRes?.count ?? 0);

    const rows = await base
      .selectAll()
      .orderBy('created_at', 'desc')
      .limit(pageSize)
      .offset(offset)
      .execute();

    return {
      items: rows.map(mapTicket),
      total,
    };
  }

  /** @param actorId `null` khi hệ thống tạo — nhật ký phiếu chỉ ghi thao tác của người dùng. */
  async createTicket(
    params: CreateTicketParams,
    actorId: string | null,
    ticketNumber: string,
    executor: Executor = this.db,
  ): Promise<MaintenanceTicketRecord> {
    const inserted = await executor
      .insertInto('maintenance_tickets')
      .values({
        machine_id: params.machineId,
        ticket_number: ticketNumber,
        category: params.category,
        severity: params.severity,
        priority: params.priority,
        status: params.assignedTo ? 'ASSIGNED' : 'OPEN',
        assigned_to: params.assignedTo ?? null,
        due_at: params.dueAt ?? null,
        source_alert_id: params.sourceAlertId ?? null,
        diagnosis: params.description ?? null,
        warranty_provider: params.warrantyProvider ?? null,
        warranty_reference: params.warrantyReference ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    if (actorId === null) return mapTicket(inserted);

    await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: inserted.id,
        actor_id: actorId,
        activity_type: 'CREATED',
        from_status: null,
        to_status: inserted.status,
        notes: params.description ?? 'Tạo phiếu bảo trì',
      })
      .execute();

    return mapTicket(inserted);
  }

  async assignTicket(
    ticketId: string,
    assignedTo: string,
    actorId: string,
    notes?: string | null,
    executor: Executor = this.db,
  ): Promise<MaintenanceTicketRecord> {
    const current = await this.findTicketById(ticketId, executor);
    const nextStatus: TicketStatus =
      current && current.status === 'OPEN' ? 'ASSIGNED' : (current?.status ?? 'ASSIGNED');

    const updated = await executor
      .updateTable('maintenance_tickets')
      .set({
        assigned_to: assignedTo,
        status: nextStatus,
        updated_at: sql`now()`,
      })
      .where('id', '=', ticketId)
      .returningAll()
      .executeTakeFirstOrThrow();

    await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: ticketId,
        actor_id: actorId,
        activity_type: 'ASSIGNED',
        from_status: current?.status ?? null,
        to_status: nextStatus,
        notes:
          notes?.trim() ||
          translate(DEFAULT_LOCALE, 'mnt.activityAssigned', {
            staff: await this.userName(assignedTo, executor),
          }),
      })
      .execute();

    return mapTicket(updated);
  }

  async startTicket(
    ticketId: string,
    actorId: string,
    executor: Executor = this.db,
  ): Promise<MaintenanceTicketRecord> {
    const current = await this.findTicketById(ticketId, executor);
    const nextStatus: TicketStatus = 'IN_PROGRESS';

    const updated = await executor
      .updateTable('maintenance_tickets')
      .set({
        status: nextStatus,
        started_at: sql`COALESCE(started_at, now())`,
        // ADR-0057: mở phiếu không tự phân công; người mở được ghi trong activity STARTED.
        updated_at: sql`now()`,
      })
      .where('id', '=', ticketId)
      .returningAll()
      .executeTakeFirstOrThrow();

    await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: ticketId,
        actor_id: actorId,
        activity_type: 'STARTED',
        from_status: current?.status ?? null,
        to_status: nextStatus,
        notes: translate(DEFAULT_LOCALE, 'mnt.activityStarted'),
      })
      .execute();

    return mapTicket(updated);
  }

  async resolveTicket(
    ticketId: string,
    actorId: string,
    diagnosis: string,
    correctiveAction: string,
    replacementParts?: string[],
    cost?: string | number | null,
    executor: Executor = this.db,
  ): Promise<MaintenanceTicketRecord> {
    const current = await this.findTicketById(ticketId, executor);
    const nextStatus: TicketStatus = 'POST_TEST';

    const updated = await executor
      .updateTable('maintenance_tickets')
      .set({
        diagnosis,
        corrective_action: correctiveAction,
        replacement_parts: replacementParts ? JSON.stringify(replacementParts) : null,
        cost: cost !== undefined && cost !== null ? String(cost) : null,
        status: nextStatus,
        resolved_at: sql`now()`,
        updated_at: sql`now()`,
      })
      .where('id', '=', ticketId)
      .returningAll()
      .executeTakeFirstOrThrow();

    await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: ticketId,
        actor_id: actorId,
        activity_type: 'RESOLVED',
        from_status: current?.status ?? null,
        to_status: nextStatus,
        notes: correctiveAction,
      })
      .execute();

    return mapTicket(updated);
  }

  /**
   * Gửi bảo hành (FR-MNT-20): ghi thông tin nhà cung cấp, phiếu sang WAITING_PART. Trường `undefined` giữ
   * giá trị cũ.
   */
  async sendToWarranty(
    current: MaintenanceTicketRecord,
    actorId: string,
    input: {
      readonly warrantyProvider?: string;
      readonly warrantyReference?: string;
      readonly notes?: string;
    },
    executor: Executor,
  ): Promise<MaintenanceTicketRecord> {
    const nextStatus: TicketStatus = 'WAITING_PART';
    const provider = input.warrantyProvider ?? current.warrantyProvider;
    const reference = input.warrantyReference ?? current.warrantyReference;

    const updated = await executor
      .updateTable('maintenance_tickets')
      .set({
        warranty_provider: provider,
        warranty_reference: reference,
        status: nextStatus,
        updated_at: sql`now()`,
      })
      .where('id', '=', current.id)
      .returningAll()
      .executeTakeFirstOrThrow();

    await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: current.id,
        actor_id: actorId,
        activity_type: 'WARRANTY_SENT',
        from_status: current.status,
        to_status: nextStatus,
        notes:
          input.notes?.trim() ||
          translate(DEFAULT_LOCALE, 'mnt.activityWarrantySent', {
            provider: provider ?? '—',
            reference: reference ?? '—',
          }),
      })
      .execute();

    return mapTicket(updated);
  }

  async submitPostTest(
    ticketId: string,
    actorId: string,
    result: 'PASS' | 'FAIL',
    at: Date,
    notes: string | null | undefined,
    executor: Executor,
  ): Promise<MaintenanceTicketRecord> {
    const current = await this.findTicketById(ticketId, executor);
    const nextStatus: TicketStatus = result === 'PASS' ? 'RESOLVED' : 'IN_PROGRESS';

    const updated = await executor
      .updateTable('maintenance_tickets')
      .set({
        post_test_result: result,
        post_tested_by: actorId,
        // Cùng đồng hồ với lịch sử chế độ máy, vì FR-MNT-12 so hai mốc này với nhau.
        post_tested_at: at,
        status: nextStatus,
        closed_at: result === 'PASS' ? at : null,
        updated_at: sql`now()`,
      })
      .where('id', '=', ticketId)
      .returningAll()
      .executeTakeFirstOrThrow();

    await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: ticketId,
        actor_id: actorId,
        activity_type: 'POST_TEST',
        from_status: current?.status ?? null,
        to_status: nextStatus,
        notes: notes ? `Checklist ${result}: ${notes}` : `Checklist ${result}`,
      })
      .execute();

    return mapTicket(updated);
  }

  async addEvidenceActivity(
    ticketId: string,
    actorId: string,
    status: TicketStatus,
    url: string,
    notes?: string | null,
    executor: Executor = this.db,
  ): Promise<MaintenanceActivityRecord> {
    const attachments = [
      {
        url,
        contentType: 'image/webp',
        uploadedAt: new Date().toISOString(),
      },
    ];

    const inserted = await executor
      .insertInto('maintenance_activities')
      .values({
        ticket_id: ticketId,
        actor_id: actorId,
        activity_type: 'EVIDENCE_UPLOADED',
        from_status: status,
        to_status: status,
        notes: notes?.trim() || translate(DEFAULT_LOCALE, 'mnt.activityEvidence'),
        attachments: JSON.stringify(attachments),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await executor
      .updateTable('maintenance_tickets')
      .set({ updated_at: sql`now()` })
      .where('id', '=', ticketId)
      .execute();

    return {
      id: inserted.id,
      ticketId: inserted.ticket_id,
      actorId: inserted.actor_id,
      activityType: inserted.activity_type,
      fromStatus: inserted.from_status,
      toStatus: inserted.to_status,
      notes: inserted.notes,
      attachments: inserted.attachments,
      createdAt: new Date(inserted.created_at),
    };
  }

  async listActivities(
    ticketId: string,
    executor: Executor = this.db,
  ): Promise<MaintenanceActivityRecord[]> {
    const rows = await executor
      .selectFrom('maintenance_activities')
      .selectAll()
      .where('ticket_id', '=', ticketId)
      .orderBy('created_at', 'desc')
      .execute();

    return rows.map((r) => ({
      id: r.id,
      ticketId: r.ticket_id,
      actorId: r.actor_id,
      activityType: r.activity_type,
      fromStatus: r.from_status,
      toStatus: r.to_status,
      notes: r.notes,
      attachments: r.attachments,
      createdAt: new Date(r.created_at),
    }));
  }
}
