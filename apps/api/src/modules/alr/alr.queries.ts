/**
 * SQL của thông báo và hàng đợi email (FR-ALR-16, ADR-0017). Chỉ module alr được import file này
 * (QT3, ADR-0003).
 *
 * Hàng đợi email chính là bảng `notifications`: bản ghi `channel = 'EMAIL'` ở `PENDING` (chưa gửi)
 * hoặc `FAILED` còn lượt thử. Nghiệp vụ chèn bản ghi trong transaction của nó; job gửi sau khi commit.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { DoorAccessStore } from '../../shared/device/door-access.js';
import { sql, type Kysely, type SqlBool, type Transaction } from 'kysely';
import { alertStaffRole, machineStaffOf } from '../../shared/db/machine-staff.js';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import {
  brandHasInventoryOwner,
  machineScopedById,
  OCCUPYING_RENTAL_STATUSES,
  type MachineScope,
} from '../../shared/scoping/index.js';
import type {
  AlertSeverity,
  AlertStatus,
  NotificationStatus,
} from '../../shared/db/types.generated.js';

type Executor = Kysely<DB>;

export type NotificationChannel = 'IN_APP' | 'EMAIL';

export interface AlertRecord {
  readonly id: string;
  readonly brandId: string | null;
  readonly machineId: string;
  readonly slotId: string | null;
  readonly locationId: string;
  readonly type: string;
  readonly severity: AlertSeverity;
  readonly status: AlertStatus;
  readonly deduplicationKey: string;
  readonly title: string;
  readonly description: string | null;
  readonly firstOccurredAt: Date;
  readonly lastOccurredAt: Date;
  readonly occurrenceCount: number;
  readonly acknowledgedBy: string | null;
  readonly acknowledgedAt: Date | null;
  readonly assignedTo: string | null;
  readonly resolvedBy: string | null;
  readonly resolvedAt: Date | null;
  readonly resolution: string | null;
  readonly createdAt: Date;
}

export type AlertViewer =
  { readonly kind: 'OPERATOR' } | { readonly kind: 'BRAND'; readonly brandId: string };

export interface AlertFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly from?: Date | undefined;
  readonly to?: Date | undefined;
  readonly machineId?: string | undefined;
  readonly severity?: AlertSeverity | undefined;
  readonly status?: AlertStatus | undefined;
  /** Nhân sự chỉ thấy cảnh báo của máy mình phụ trách (ADR-0070). */
  readonly machineScope?: MachineScope | undefined;
}

export interface NotificationRecord {
  readonly id: string;
  /** null = thông báo nội bộ nền tảng (ADR-0029). */
  readonly brandId: string | null;
  readonly recipientUserId: string;
  readonly type: string;
  readonly channel: NotificationChannel;
  readonly subject: string | null;
  readonly content: string;
  readonly status: NotificationStatus;
  readonly sentAt: Date | null;
  readonly readAt: Date | null;
  readonly createdAt: Date;
  readonly recipientAddress: string | null;
  readonly referenceId: string | null;
  readonly providerMessageId: string | null;
  readonly deliveryAttempts: number;
  readonly lastAttemptAt: Date | null;
  readonly lastError: string | null;
}

/**
 * Ai đang xem: người dùng thường chỉ thấy thông báo gửi cho mình; người có `notification.manage`
 * thấy tất cả để đối soát bằng chứng gửi (ADR-0017 mục 5).
 */
export type NotificationViewer =
  { readonly kind: 'RECIPIENT'; readonly userId: string } | { readonly kind: 'AUDITOR' };

export interface NotificationFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: NotificationStatus | undefined;
  readonly channel?: NotificationChannel | undefined;
  readonly type?: string | undefined;
  readonly brandId?: string | undefined;
  /** ADR-0028: chỉ thông báo gửi cho người gọi, kể cả với người có `notification.manage`. */
  readonly mine?: boolean | undefined;
}

export interface QueuedNotification {
  readonly brandId: string;
  readonly type: string;
  readonly subject: string;
  readonly content: string;
  readonly referenceId: string;
  readonly at: Date;
}

/** Thông báo trong ứng dụng gửi tới người nhận do module gọi tự chọn (không chỉ Brand Admin). */
export interface UserNotification {
  /** null = thông báo nội bộ nền tảng, không gắn thương hiệu (ADR-0029). */
  readonly brandId: string | null;
  readonly type: string;
  readonly subject: string;
  readonly content: string;
  readonly referenceId?: string | null;
  readonly at: Date;
}

/**
 * Khi đã có cảnh báo chưa xử lý cùng `deduplication_key` (FR-ALR-07): `COUNT` ghi nhận thêm một lần
 * xảy ra, `IGNORE` để nguyên — cho cảnh báo chỉ sinh lúc vượt ngưỡng.
 */
export type AlertDuplicatePolicy = 'COUNT' | 'IGNORE';

/** Email đã khóa để gửi: địa chỉ chụp lúc xếp hàng, thiếu thì lấy email hiện tại của người nhận. */
export interface EmailToDispatch {
  readonly id: string;
  readonly address: string;
  readonly subject: string;
  readonly content: string;
  readonly referenceId: string | null;
  readonly deliveryAttempts: number;
}

export interface LowStockSlot {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly machineId: string;
  readonly brandId: string;
  readonly productId: string;
  readonly remainingMl: number;
  readonly thresholdMl: number;
  readonly dosageMl: number | null;
  readonly sprays: number | null;
  /** Rỗng; ngược lại là sắp hết. */
  readonly empty: boolean;
}

/** Cảnh báo chưa xử lý (FR-ALR-14). */
const UNRESOLVED_ALERT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'] as const;

/** Chai `b` đang lắp ở slot `ms` không đủ một lượt xịt. Slot chưa hiệu chuẩn thì chỉ xét hết sạch. */
const SLOT_STOCK_EMPTY = sql<boolean>`(
  b.status = 'EMPTY'
  OR b.current_estimated_ml <= 0
  OR b.current_estimated_ml < coalesce(ms.calibrated_dosage_ml, 0)
)`;

@Injectable()
export class AlrQueries {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Optional() @Inject(DoorAccessStore) private readonly doorAccess?: DoorAccessStore,
  ) {}

  get database(): Database {
    return this.db;
  }

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  /**
   * Thông báo cho mỗi Brand Admin ACTIVE của thương hiệu: trong ứng dụng thì đã giao (`SENT`), email
   * thì chờ gửi (`PENDING`). Địa chỉ email chụp tại đây (FR-ALR-16 AC2).
   *
   * @returns số Brand Admin nhận
   */
  async queueForBrandAdmins(
    notification: QueuedNotification,
    channels: readonly NotificationChannel[],
    executor: Executor,
  ): Promise<number> {
    const admins = await executor
      .selectFrom('users as u')
      .select(['u.id', 'u.email'])
      .where('u.brand_id', '=', notification.brandId)
      .where('u.status', '=', 'ACTIVE')
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('user_roles as ur')
            .innerJoin('roles as r', 'r.id', 'ur.role_id')
            .select('ur.id')
            .whereRef('ur.user_id', '=', 'u.id')
            .where('r.code', '=', 'BRAND_ADMIN'),
        ),
      )
      .execute();
    if (admins.length === 0 || channels.length === 0) return admins.length;

    const rows = admins.flatMap((admin) =>
      channels.map((channel) => ({
        brand_id: notification.brandId,
        recipient_user_id: admin.id,
        type: notification.type,
        channel,
        subject: notification.subject,
        content: notification.content,
        reference_id: notification.referenceId,
        created_at: notification.at,
        ...(channel === 'EMAIL'
          ? { status: 'PENDING' as const, recipient_address: String(admin.email) }
          : { status: 'SENT' as const, sent_at: notification.at }),
      })),
    );
    await executor.insertInto('notifications').values(rows).execute();
    return admins.length;
  }

  /**
   * Email đến lượt gửi: mọi `PENDING`, và `FAILED` còn lượt thử mà lần thử trước đã cách đủ
   * `retryIntervalMin` phút (FR-ALR-16 AC3).
   */
  async listDueEmailIds(
    now: Date,
    maxAttempts: number,
    retryIntervalMin: number,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.db
      .selectFrom('notifications')
      .select('id')
      .where('channel', '=', 'EMAIL')
      .where((eb) =>
        eb.or([
          eb('status', '=', 'PENDING'),
          eb.and([
            eb('status', '=', 'FAILED'),
            eb('delivery_attempts', '<', maxAttempts),
            eb.or([
              eb('last_attempt_at', 'is', null),
              eb(
                sql<Date>`last_attempt_at + make_interval(mins => ${retryIntervalMin})`,
                '<=',
                now,
              ),
            ]),
          ]),
        ]),
      )
      .orderBy('created_at')
      .limit(limit)
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * Khóa một email để gửi; `SKIP LOCKED` để hai tiến trình không gửi trùng. Trả `null` nếu bản ghi
   * đã được gửi hoặc đang bị tiến trình khác giữ.
   */
  async lockEmailForDispatch(
    id: string,
    maxAttempts: number,
    tx: Executor,
  ): Promise<EmailToDispatch | null> {
    const row = await tx
      .selectFrom('notifications as n')
      .innerJoin('users as u', 'u.id', 'n.recipient_user_id')
      .select([
        'n.id',
        'n.recipient_address',
        'u.email',
        'n.subject',
        'n.content',
        'n.reference_id',
        'n.status',
        'n.delivery_attempts',
      ])
      .where('n.id', '=', id)
      .where('n.channel', '=', 'EMAIL')
      .forUpdate('n')
      .skipLocked()
      .executeTakeFirst();
    if (!row) return null;
    const due =
      row.status === 'PENDING' || (row.status === 'FAILED' && row.delivery_attempts < maxAttempts);
    if (!due) return null;
    return {
      id: row.id,
      address: row.recipient_address ?? String(row.email),
      subject: row.subject ?? '',
      content: row.content,
      referenceId: row.reference_id,
      deliveryAttempts: row.delivery_attempts,
    };
  }

  /** Ghi kết quả một lần gửi làm bằng chứng (FR-ALR-16 AC2). */
  async recordDelivery(
    id: string,
    result:
      | {
          readonly ok: true;
          readonly address: string;
          readonly messageId: string | null;
          readonly at: Date;
        }
      | { readonly ok: false; readonly address: string; readonly error: string; readonly at: Date },
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('notifications')
      .set((eb) => ({
        recipient_address: result.address,
        delivery_attempts: eb('delivery_attempts', '+', 1),
        last_attempt_at: result.at,
        ...(result.ok
          ? {
              status: 'SENT' as const,
              sent_at: result.at,
              provider_message_id: result.messageId,
              last_error: null,
            }
          : { status: 'FAILED' as const, last_error: result.error }),
      }))
      .where('id', '=', id)
      .execute();
  }

  async list(
    viewer: NotificationViewer,
    filter: NotificationFilter,
  ): Promise<{ items: NotificationRecord[]; total: number }> {
    let base = this.db.selectFrom('notifications as n');
    if (viewer.kind === 'RECIPIENT') {
      base = base.where('n.recipient_user_id', '=', viewer.userId);
    } else {
      if (filter.brandId) base = base.where('n.brand_id', '=', filter.brandId);
      if (filter.channel) base = base.where('n.channel', '=', filter.channel);
      if (filter.type) base = base.where('n.type', '=', filter.type);
    }
    if (filter.status) base = base.where('n.status', '=', filter.status);

    const { total } = await base
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    const rows = await base
      .selectAll('n')
      .orderBy('n.created_at', 'desc')
      .orderBy('n.id', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();
    return { items: rows.map(toRecord), total: Number(total) };
  }

  async find(id: string, viewer: NotificationViewer): Promise<NotificationRecord | null> {
    let query = this.db.selectFrom('notifications as n').selectAll('n').where('n.id', '=', id);
    if (viewer.kind === 'RECIPIENT') query = query.where('n.recipient_user_id', '=', viewer.userId);
    const row = await query.executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  async lock(id: string, tx: Executor): Promise<NotificationRecord | null> {
    const row = await tx
      .selectFrom('notifications')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  // -----------------------------------------------------------------------------------
  // Chuông thông báo (ADR-0028) — luôn chỉ thông báo IN_APP của chính người gọi
  // -----------------------------------------------------------------------------------

  async countUnread(userId: string): Promise<number> {
    const row = await this.db
      .selectFrom('notifications')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('recipient_user_id', '=', userId)
      .where('channel', '=', 'IN_APP')
      .where('read_at', 'is', null)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  /** Đọc rồi thì giữ thời điểm đọc đầu tiên. `false` khi không phải thông báo IN_APP của người gọi. */
  async markRead(id: string, userId: string, at: Date): Promise<boolean> {
    const row = await this.db
      .updateTable('notifications')
      .set((eb) => ({ status: 'READ', read_at: eb.fn.coalesce('read_at', eb.val(at)) }))
      .where('id', '=', id)
      .where('recipient_user_id', '=', userId)
      .where('channel', '=', 'IN_APP')
      .returning('id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async markAllRead(userId: string, at: Date): Promise<void> {
    await this.db
      .updateTable('notifications')
      .set({ status: 'READ', read_at: at })
      .where('recipient_user_id', '=', userId)
      .where('channel', '=', 'IN_APP')
      .where('read_at', 'is', null)
      .execute();
  }

  /** Gửi lại do người bấm: về `PENDING` thì job nhặt ngay, kể cả khi đã hết lượt tự thử. */
  async requeue(id: string, tx: Executor): Promise<void> {
    await tx.updateTable('notifications').set({ status: 'PENDING' }).where('id', '=', id).execute();
  }

  // -----------------------------------------------------------------------------------
  // Cảnh báo vận hành (FR-ALR-01..12)
  // -----------------------------------------------------------------------------------

  async listAlerts(
    viewer: AlertViewer,
    filter: AlertFilter,
  ): Promise<{ items: AlertRecord[]; total: number }> {
    let base = this.db.selectFrom('alerts as a').innerJoin('machines as m', 'm.id', 'a.machine_id');

    if (viewer.kind === 'BRAND') {
      const bId = viewer.brandId;
      base = base.where((eb) =>
        eb.or([
          eb('a.brand_id', '=', bId),
          eb.and([
            eb('a.brand_id', 'is', null),
            eb.exists(
              eb
                .selectFrom('machine_slots as ms')
                .innerJoin('slot_rentals as sr', 'sr.slot_id', 'ms.id')
                .select('sr.id')
                .whereRef('ms.machine_id', '=', 'a.machine_id')
                .where('sr.brand_id', '=', bId)
                .where('sr.status', 'in', ['ACTIVE', 'EXPIRING', 'GRACE']),
            ),
          ]),
        ]),
      );
    }

    if (filter.machineScope)
      base = base.where(machineScopedById(filter.machineScope, 'a.machine_id'));
    if (filter.machineId) base = base.where('a.machine_id', '=', filter.machineId);
    if (filter.severity) base = base.where('a.severity', '=', filter.severity);
    if (filter.status) base = base.where('a.status', '=', filter.status);
    if (filter.from) base = base.where('a.first_occurred_at', '>=', filter.from);
    if (filter.to) base = base.where('a.last_occurred_at', '<=', filter.to);

    const { total } = await base
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();

    const rows = await base
      .select([
        'a.id',
        'a.brand_id',
        'a.machine_id',
        'a.slot_id',
        'm.location_id',
        'a.type',
        'a.severity',
        'a.status',
        'a.deduplication_key',
        'a.title',
        'a.description',
        'a.first_occurred_at',
        'a.last_occurred_at',
        'a.occurrence_count',
        'a.acknowledged_by',
        'a.acknowledged_at',
        'a.assigned_to',
        'a.resolved_by',
        'a.resolved_at',
        'a.resolution',
        'a.created_at',
      ])
      .orderBy('a.last_occurred_at', 'desc')
      .orderBy('a.id', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize)
      .execute();

    return { items: rows.map(toAlertRecord), total: Number(total) };
  }

  async findAlert(id: string, viewer: AlertViewer): Promise<AlertRecord | null> {
    let query = this.db
      .selectFrom('alerts as a')
      .innerJoin('machines as m', 'm.id', 'a.machine_id')
      .select([
        'a.id',
        'a.brand_id',
        'a.machine_id',
        'a.slot_id',
        'm.location_id',
        'a.type',
        'a.severity',
        'a.status',
        'a.deduplication_key',
        'a.title',
        'a.description',
        'a.first_occurred_at',
        'a.last_occurred_at',
        'a.occurrence_count',
        'a.acknowledged_by',
        'a.acknowledged_at',
        'a.assigned_to',
        'a.resolved_by',
        'a.resolved_at',
        'a.resolution',
        'a.created_at',
      ])
      .where('a.id', '=', id);

    if (viewer.kind === 'BRAND') {
      const bId = viewer.brandId;
      query = query.where((eb) =>
        eb.or([
          eb('a.brand_id', '=', bId),
          eb.and([
            eb('a.brand_id', 'is', null),
            eb.exists(
              eb
                .selectFrom('machine_slots as ms')
                .innerJoin('slot_rentals as sr', 'sr.slot_id', 'ms.id')
                .select('sr.id')
                .whereRef('ms.machine_id', '=', 'a.machine_id')
                .where('sr.brand_id', '=', bId)
                .where('sr.status', 'in', ['ACTIVE', 'EXPIRING', 'GRACE']),
            ),
          ]),
        ]),
      );
    }

    const row = await query.executeTakeFirst();
    return row ? toAlertRecord(row) : null;
  }

  async lockAlert(id: string, tx: Executor): Promise<AlertRecord | null> {
    const row = await tx
      .selectFrom('alerts as a')
      .innerJoin('machines as m', 'm.id', 'a.machine_id')
      .select([
        'a.id',
        'a.brand_id',
        'a.machine_id',
        'a.slot_id',
        'm.location_id',
        'a.type',
        'a.severity',
        'a.status',
        'a.deduplication_key',
        'a.title',
        'a.description',
        'a.first_occurred_at',
        'a.last_occurred_at',
        'a.occurrence_count',
        'a.acknowledged_by',
        'a.acknowledged_at',
        'a.assigned_to',
        'a.resolved_by',
        'a.resolved_at',
        'a.resolution',
        'a.created_at',
      ])
      .where('a.id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    return row ? toAlertRecord(row) : null;
  }

  async listAffectedBrandIds(machineId: string, executor: Executor): Promise<string[]> {
    const rows = await executor
      .selectFrom('machine_slots as ms')
      .innerJoin('slot_rentals as sr', 'sr.slot_id', 'ms.id')
      .select('sr.brand_id')
      .distinct()
      .where('ms.machine_id', '=', machineId)
      .where('sr.status', 'in', ['ACTIVE', 'EXPIRING', 'GRACE'])
      .execute();
    return rows.map((r) => r.brand_id);
  }

  async acknowledgeAlert(
    id: string,
    acknowledgedBy: string,
    at: Date,
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('alerts')
      .set({
        status: 'ACKNOWLEDGED',
        acknowledged_by: acknowledgedBy,
        acknowledged_at: at,
      })
      .where('id', '=', id)
      .execute();
  }

  async assigneeOfAlert(id: string, executor: Executor): Promise<string | null> {
    const row = await executor
      .selectFrom('alerts')
      .select('assigned_to')
      .where('id', '=', id)
      .executeTakeFirst();
    return row?.assigned_to ?? null;
  }

  async assignAlert(
    id: string,
    assignedTo: string,
    at: Date,
    acknowledgedBy: string | null,
    tx: Executor,
  ): Promise<void> {
    const update: Record<string, unknown> = {
      assigned_to: assignedTo,
    };
    if (acknowledgedBy) {
      update.status = 'ACKNOWLEDGED';
      update.acknowledged_by = acknowledgedBy;
      update.acknowledged_at = at;
    }
    await tx.updateTable('alerts').set(update).where('id', '=', id).execute();
  }

  async resolveAlert(
    id: string,
    resolvedBy: string,
    resolution: string,
    at: Date,
    tx: Executor,
  ): Promise<void> {
    await tx
      .updateTable('alerts')
      .set({
        status: 'RESOLVED',
        resolved_by: resolvedBy,
        resolved_at: at,
        resolution,
      })
      .where('id', '=', id)
      .execute();
  }

  async closeAlert(id: string, tx: Executor): Promise<void> {
    await tx.updateTable('alerts').set({ status: 'CLOSED' }).where('id', '=', id).execute();
  }

  /** Lần xảy ra gần nhất của cảnh báo theo khóa, kể cả cảnh báo đã xử lý. */
  async lastOccurrenceAt(deduplicationKey: string, tx: Executor): Promise<Date | null> {
    const row = await tx
      .selectFrom('alerts')
      .select((eb) => eb.fn.max('last_occurred_at').as('at'))
      .where('deduplication_key', '=', deduplicationKey)
      .executeTakeFirst();
    return row?.at ?? null;
  }

  /** Lần xảy ra gần nhất của cảnh báo CHƯA xử lý theo khóa; null khi không có cảnh báo nào đang mở. */
  async unresolvedLastOccurrenceAt(
    deduplicationKey: string,
    executor: Executor,
  ): Promise<Date | null> {
    const row = await executor
      .selectFrom('alerts')
      .select('last_occurred_at')
      .where('deduplication_key', '=', deduplicationKey)
      .where('status', 'in', ['OPEN', 'ACKNOWLEDGED'])
      .executeTakeFirst();
    return row?.last_occurred_at ?? null;
  }

  /** Kết thúc cảnh báo chưa xử lý theo khóa khi nguyên nhân đã hết. */
  async resolveByDeduplicationKey(
    deduplicationKey: string,
    resolvedBy: string,
    resolution: string,
    at: Date,
    tx: Executor,
  ): Promise<{ readonly id: string }[]> {
    return tx
      .updateTable('alerts')
      .set({ status: 'RESOLVED', resolved_by: resolvedBy, resolved_at: at, resolution })
      .where('deduplication_key', '=', deduplicationKey)
      .where('status', 'in', [...UNRESOLVED_ALERT_STATUSES])
      .returning('id')
      .execute();
  }

  /** Cảnh báo chưa xử lý phát sinh trước `cutoff` mà chưa từng nâng mức (FR-ALR-14). */
  async listAlertIdsToEscalate(cutoff: Date, executor: Executor): Promise<string[]> {
    const rows = await executor
      .selectFrom('alerts')
      .select('id')
      .where('escalated_at', 'is', null)
      .where('status', 'in', [...UNRESOLVED_ALERT_STATUSES])
      .where('first_occurred_at', '<=', cutoff)
      .execute();
    return rows.map((r) => r.id);
  }

  /** Khóa cảnh báo và kiểm lại dưới khóa; `null` khi vừa được xử lý hoặc job khác vừa nâng mức. */
  async lockAlertToEscalate(
    id: string,
    tx: Executor,
  ): Promise<{
    readonly brandId: string | null;
    readonly machineId: string;
    readonly title: string;
    readonly severity: AlertSeverity;
  } | null> {
    const row = await tx
      .selectFrom('alerts')
      .select(['brand_id', 'machine_id', 'title', 'severity'])
      .where('id', '=', id)
      .where('escalated_at', 'is', null)
      .where('status', 'in', [...UNRESOLVED_ALERT_STATUSES])
      .forUpdate()
      .executeTakeFirst();
    return row
      ? {
          brandId: row.brand_id,
          machineId: row.machine_id,
          title: row.title,
          severity: row.severity,
        }
      : null;
  }

  async markEscalated(id: string, severity: AlertSeverity, at: Date, tx: Executor): Promise<void> {
    await tx
      .updateTable('alerts')
      .set({ severity, escalated_at: at })
      .where('id', '=', id)
      .execute();
  }

  /** Platform Super Admin đang hoạt động. */
  async activeSuperAdminIds(executor: Executor): Promise<string[]> {
    const rows = await executor
      .selectFrom('users as u')
      .innerJoin('user_roles as ur', 'ur.user_id', 'u.id')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .select('u.id')
      .distinct()
      .where('r.code', '=', 'PLATFORM_SUPER_ADMIN')
      .where('u.status', '=', 'ACTIVE')
      .where('u.brand_id', 'is', null)
      .execute();
    return rows.map((r) => r.id);
  }

  async insertOrUpdateAlert(
    data: {
      readonly brandId?: string | null;
      readonly machineId: string;
      readonly slotId?: string | null;
      readonly type: string;
      readonly severity: AlertSeverity;
      readonly deduplicationKey: string;
      readonly title: string;
      readonly description?: string | null;
      readonly firstOccurredAt?: Date;
      readonly lastOccurredAt?: Date;
    },
    executor: Executor,
    onDuplicate: AlertDuplicatePolicy = 'COUNT',
  ): Promise<boolean> {
    return (await this.insertAlert(data, executor, onDuplicate)) !== null;
  }

  /**
   * Như `insertOrUpdateAlert`, nhưng trả id của cảnh báo **vừa tạo**; null khi lần này chỉ gộp vào cảnh báo
   * đang mở hoặc bị bỏ qua (FR-ALR-07).
   */
  async insertAlert(
    data: Parameters<AlrQueries['insertOrUpdateAlert']>[0],
    executor: Executor,
    onDuplicate: AlertDuplicatePolicy = 'COUNT',
  ): Promise<string | null> {
    const firstAt = data.firstOccurredAt ?? new Date();
    const lastAt = data.lastOccurredAt ?? firstAt;
    // ADR-0066 mục 2: cảnh báo mới tự giao cho người phụ trách máy đúng vai trò.
    const assignee = await machineStaffOf(executor, data.machineId, alertStaffRole(data.type));
    const insert = sql`
      INSERT INTO alerts (
        brand_id, machine_id, slot_id, type, severity, deduplication_key,
        title, description, first_occurred_at, last_occurred_at, occurrence_count, assigned_to
      ) VALUES (
        ${data.brandId ?? null}, ${data.machineId}, ${data.slotId ?? null},
        ${data.type}, ${data.severity}, ${data.deduplicationKey},
        ${data.title}, ${data.description ?? null}, ${firstAt}, ${lastAt}, 1, ${assignee}
      )`;
    if (onDuplicate === 'IGNORE') {
      const { rows } = await sql<{ id: string }>`${insert}
        ON CONFLICT (deduplication_key) WHERE status IN ('OPEN', 'ACKNOWLEDGED')
        DO NOTHING
        RETURNING id`.execute(executor);
      return rows[0]?.id ?? null;
    }
    // xmax = 0 chỉ đúng với dòng vừa INSERT; dòng đi nhánh DO UPDATE mang xmax của transaction này.
    const { rows } = await sql<{ id: string; inserted: boolean }>`${insert}
      ON CONFLICT (deduplication_key) WHERE status IN ('OPEN', 'ACKNOWLEDGED')
      DO UPDATE SET
        last_occurred_at = EXCLUDED.last_occurred_at,
        occurrence_count = alerts.occurrence_count + 1
      RETURNING id, (xmax = 0) AS inserted`.execute(executor);
    return rows[0]?.inserted === true ? rows[0].id : null;
  }

  /**
   * Tài khoản nền tảng ACTIVE đang giữ quyền `permission` qua bất kỳ vai trò nào. Quyền cấp theo dữ
   * liệu (`role_permissions`), nên người nhận đi theo việc ai được phép xử lý — không gắn cứng mã
   * vai trò.
   */
  async activePlatformUserIdsWithPermission(
    permission: string,
    executor: Executor,
    target?: NotificationTarget,
  ): Promise<string[]> {
    let query = executor
      .selectFrom('users as u')
      .select('u.id')
      .where('u.status', '=', 'ACTIVE')
      .where('u.brand_id', 'is', null);
    if (target) query = query.where(inNotificationTarget(target));
    const rows = await query
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('user_roles as ur')
            .innerJoin('role_permissions as rp', 'rp.role_id', 'ur.role_id')
            .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
            .select('ur.id')
            .whereRef('ur.user_id', '=', 'u.id')
            .where('p.code', '=', permission),
        ),
      )
      .execute();
    return rows.map((r) => r.id);
  }

  /** Thương hiệu của tài khoản vừa xác minh email — null nếu không phải tài khoản thương hiệu. */
  async findBrandOfUser(
    userId: string,
    executor: Executor,
  ): Promise<{ brandId: string; brandName: string; email: string } | null> {
    const row = await executor
      .selectFrom('users as u')
      .innerJoin('brands as b', 'b.id', 'u.brand_id')
      .select(['b.id', 'b.name', 'u.email'])
      .where('u.id', '=', userId)
      .executeTakeFirst();
    return row ? { brandId: row.id, brandName: row.name, email: String(row.email) } : null;
  }

  /**
   * Thương hiệu bị ảnh hưởng bởi một cảnh báo (FR-ALR-09) — cùng quy tắc với danh sách cảnh báo của
   * Brand Admin: cảnh báo gắn thương hiệu thì chỉ thương hiệu đó; cảnh báo mức máy thì mọi thương
   * hiệu đang có hóa đơn hiệu lực trên máy. Kèm tên máy để soạn thông báo.
   */
  async brandsAffectedByAlert(
    alert: {
      readonly machineId: string;
      readonly brandId: string | null;
      readonly deduplicationKey: string;
    },
    executor: Executor,
  ): Promise<{ alertId: string | null; machineName: string; brandIds: string[] }> {
    const open = await executor
      .selectFrom('alerts')
      .select('id')
      .where('deduplication_key', '=', alert.deduplicationKey)
      .where('status', 'in', ['OPEN', 'ACKNOWLEDGED'])
      .executeTakeFirst();
    const alertId = open?.id ?? null;
    const machineName = await this.machineName(alert.machineId, executor);
    if (alert.brandId) return { alertId, machineName, brandIds: [alert.brandId] };

    const rows = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .select('sr.brand_id')
      .distinct()
      .where('ms.machine_id', '=', alert.machineId)
      .where('sr.status', 'in', ['ACTIVE', 'EXPIRING', 'GRACE'])
      .execute();
    return { alertId, machineName, brandIds: rows.map((r) => r.brand_id) };
  }

  /** Tên hiển thị của máy cho nội dung thông báo; không thấy máy thì dùng mã máy. */
  async machineName(machineId: string, executor: Executor): Promise<string> {
    const machine = await executor
      .selectFrom('machines')
      .select('display_name')
      .where('id', '=', machineId)
      .executeTakeFirst();
    return machine?.display_name ?? machineId;
  }

  /** Thông báo trong ứng dụng cho từng người nhận — hiện ngay nên ghi SENT luôn. */
  async insertInAppForUsers(
    notification: UserNotification,
    recipientUserIds: readonly string[],
    executor: Executor,
  ): Promise<void> {
    if (recipientUserIds.length === 0) return;
    await executor
      .insertInto('notifications')
      .values(
        recipientUserIds.map((recipient) => ({
          brand_id: notification.brandId,
          recipient_user_id: recipient,
          type: notification.type,
          channel: 'IN_APP' as const,
          subject: notification.subject,
          content: notification.content,
          status: 'SENT' as const,
          sent_at: notification.at,
          reference_id: notification.referenceId ?? null,
          created_at: notification.at,
        })),
      )
      .execute();
  }

  /**
   * Quét các máy thỏa điều kiện kiểm tra cửa mở (FR-ALR-03):
   *   1. Không ở MAINTENANCE (AC2)
   *   2. Không có phiếu nạp nào đang mở (status = 'STARTED') trên máy (AC3)
   *   3. Không mất kết nối — số đo cửa cuối cùng không nói được cửa hiện còn mở hay không (AC5)
   */
  async listDoorOpenCheckCandidates(executor: Executor): Promise<string[]> {
    const rows = await executor
      .selectFrom('machines as m')
      .select('m.id')
      .where('m.operating_mode', '!=', 'MAINTENANCE')
      .where('m.status', '!=', 'OFFLINE')
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('refill_sessions as rs')
              .select('rs.id')
              .whereRef('rs.machine_id', '=', 'm.id')
              .where('rs.status', '=', 'STARTED'),
          ),
        ),
      )
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * Xác định thời điểm cửa mở liên tục ngoài phiên nạp (FR-ALR-03 AC1, AC4):
   * Trả về effectiveOpenSince nếu cửa đang mở, hoặc null nếu cửa đóng.
   */
  async getEffectiveDoorOpenSince(machineId: string, executor: Executor): Promise<Date | null> {
    // 1. Kiểm tra bản tin DOOR_OPEN gần nhất
    const latestReading = await executor
      .selectFrom('sensor_readings')
      .select(['numeric_value', 'measured_at'])
      .where('machine_id', '=', machineId)
      .where('reading_type', '=', 'DOOR_OPEN')
      .orderBy('measured_at', 'desc')
      .limit(1)
      .executeTakeFirst();

    if (!latestReading || Number(latestReading.numeric_value) !== 1) {
      return null; // Cửa đang đóng hoặc chưa có số đo
    }

    // 2. Tìm thời điểm đóng gần nhất
    const lastClosed = await executor
      .selectFrom('sensor_readings')
      .select('measured_at')
      .where('machine_id', '=', machineId)
      .where('reading_type', '=', 'DOOR_OPEN')
      .where('numeric_value', '=', '0')
      .orderBy('measured_at', 'desc')
      .limit(1)
      .executeTakeFirst();

    // 3. Tìm thời điểm bắt đầu mở (bản tin 1 sớm nhất sau lần đóng gần nhất)
    let openSinceQuery = executor
      .selectFrom('sensor_readings')
      .select('measured_at')
      .where('machine_id', '=', machineId)
      .where('reading_type', '=', 'DOOR_OPEN')
      .where('numeric_value', '=', '1');

    if (lastClosed) {
      openSinceQuery = openSinceQuery.where('measured_at', '>', lastClosed.measured_at);
    }

    const openSinceRow = await openSinceQuery
      .orderBy('measured_at', 'asc')
      .limit(1)
      .executeTakeFirst();
    if (!openSinceRow) return null;

    let effectiveOpenSince = openSinceRow.measured_at;

    // 4. Ngoại lệ AC4: Nếu vừa có phiếu nạp hoàn thành gần đây, tính từ sau khi đóng phiếu
    const lastCompletedRefill = await executor
      .selectFrom('refill_sessions')
      .select('completed_at')
      .where('machine_id', '=', machineId)
      .where('status', '=', 'COMPLETED')
      .where('completed_at', 'is not', null)
      .orderBy('completed_at', 'desc')
      .limit(1)
      .executeTakeFirst();

    if (
      lastCompletedRefill?.completed_at &&
      lastCompletedRefill.completed_at > effectiveOpenSince
    ) {
      effectiveOpenSince = lastCompletedRefill.completed_at;
    }

    return effectiveOpenSince;
  }

  /**
   * FR-ALR-18: bản tin cửa mở lúc `measuredAt` là lần mở mới — bản tin trước đó của máy báo cửa đóng,
   * hoặc chưa có. Cửa mở liên tục qua nhiều chu kỳ telemetry chỉ tính một lần.
   */
  async isDoorOpenTransition(
    machineId: string,
    measuredAt: Date,
    executor: Executor,
  ): Promise<boolean> {
    const previous = await executor
      .selectFrom('sensor_readings')
      .select('numeric_value')
      .where('machine_id', '=', machineId)
      .where('reading_type', '=', 'DOOR_OPEN')
      .where('measured_at', '<', measuredAt)
      .orderBy('measured_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return !previous || Number(previous.numeric_value) !== 1;
  }

  /**
   * FR-ALR-18: cửa mở có lý do khi máy ở MAINTENANCE, có phiếu nạp đang mở, hoặc có phiếu bảo trì
   * IN_PROGRESS (ADR-0038 mục 3).
   */
  async doorOpenAuthorized(machineId: string, executor: Executor): Promise<boolean> {
    if (this.doorAccess?.until(machineId)) return true;
    const row = await executor
      .selectFrom('machines as m')
      .select((eb) => [
        'm.operating_mode',
        eb
          .exists(
            eb
              .selectFrom('refill_sessions as rs')
              .select('rs.id')
              .whereRef('rs.machine_id', '=', 'm.id')
              .where('rs.status', '=', 'STARTED'),
          )
          .as('refilling'),
        eb
          .exists(
            eb
              .selectFrom('maintenance_tickets as t')
              .select('t.id')
              .whereRef('t.machine_id', '=', 'm.id')
              .where('t.status', '=', 'IN_PROGRESS'),
          )
          .as('repairing'),
      ])
      .where('m.id', '=', machineId)
      .executeTakeFirst();
    if (!row) return true;
    return row.operating_mode === 'MAINTENANCE' || Boolean(row.refilling) || Boolean(row.repairing);
  }

  /**
   * Slot đang lắp chai sắp hết hoặc rỗng (FR-ALR-02), cùng điều kiện với lúc trừ liều (ADR-0019):
   *   - rỗng: chai EMPTY, hết sạch, hoặc không đủ một liều đã hiệu chuẩn (FR-INV-12);
   *   - sắp hết: lượng còn lại **nhỏ hơn** ngưỡng của chính slot. Slot chưa đặt ngưỡng thì không xét
   *     (FR-INV-11).
   */
  async listLowStockSlots(executor: Executor): Promise<LowStockSlot[]> {
    const rows = await executor
      .selectFrom('machine_slots as ms')
      .innerJoin('bottles as b', 'b.id', 'ms.active_bottle_id')
      .select([
        'ms.id',
        'ms.slot_number',
        'ms.machine_id',
        'ms.calibrated_dosage_ml',
        'ms.low_stock_threshold_ml',
        'b.brand_id',
        'b.fragrance_product_id',
        'b.current_estimated_ml',
      ])
      .select(
        sql<
          number | null
        >`floor(b.current_estimated_ml / nullif(ms.calibrated_dosage_ml, 0))::int`.as('sprays'),
      )
      .select(SLOT_STOCK_EMPTY.as('empty'))
      .where((eb) =>
        eb.or([
          SLOT_STOCK_EMPTY,
          eb('b.current_estimated_ml', '<', eb.ref('ms.low_stock_threshold_ml')),
        ]),
      )
      .execute();

    return rows.map((r) => ({
      slotId: r.id,
      slotNumber: r.slot_number,
      machineId: r.machine_id,
      brandId: r.brand_id,
      productId: r.fragrance_product_id,
      remainingMl: Number(r.current_estimated_ml),
      thresholdMl: Number(r.low_stock_threshold_ml ?? 0),
      dosageMl: Number(r.calibrated_dosage_ml ?? 0) || null,
      sprays: r.sprays,
      empty: r.empty,
    }));
  }

  /**
   * Quét các hóa đơn thuê slot sắp hết hạn trong khoảng [targetDateStart, targetDateEnd) (FR-EXP-01..03).
   */
  async findExpiringRentals(
    targetDateStart: Date,
    targetDateEnd: Date,
    executor: Executor,
  ): Promise<
    {
      rentalId: string;
      brandId: string;
      slotId: string;
      slotNumber: number;
      machineId: string;
      machineName: string;
      endsAt: Date;
      status: string;
    }[]
  > {
    const rows = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .innerJoin('machines as m', 'm.id', 'ms.machine_id')
      .select([
        'sr.id as rentalId',
        'sr.brand_id as brandId',
        'sr.slot_id as slotId',
        'ms.slot_number as slotNumber',
        'm.id as machineId',
        'm.display_name as machineName',
        'sr.ends_at as endsAt',
        'sr.status as status',
      ])
      .where('sr.status', 'in', ['ACTIVE', 'EXPIRING'])
      .where('sr.ends_at', '>=', targetDateStart)
      .where('sr.ends_at', '<', targetDateEnd)
      .execute();

    return rows.map((r) => ({
      rentalId: r.rentalId,
      brandId: r.brandId,
      slotId: r.slotId,
      slotNumber: r.slotNumber,
      machineId: r.machineId,
      machineName: r.machineName,
      endsAt: r.endsAt,
      status: r.status,
    }));
  }

  async hasNotificationWithReference(
    brandId: string,
    referenceId: string,
    executor: Executor,
  ): Promise<boolean> {
    const row = await executor
      .selectFrom('notifications')
      .select('id')
      .where('brand_id', '=', brandId)
      .where('reference_id', '=', referenceId)
      .limit(1)
      .executeTakeFirst();
    return Boolean(row);
  }
}

function toRecord(r: {
  id: string;
  brand_id: string | null;
  recipient_user_id: string;
  type: string;
  channel: string;
  subject: string | null;
  content: string;
  status: NotificationStatus;
  sent_at: Date | null;
  read_at: Date | null;
  created_at: Date;
  recipient_address: string | null;
  reference_id: string | null;
  provider_message_id: string | null;
  delivery_attempts: number;
  last_attempt_at: Date | null;
  last_error: string | null;
}): NotificationRecord {
  return {
    id: r.id,
    brandId: r.brand_id,
    recipientUserId: r.recipient_user_id,
    type: r.type,
    channel: r.channel as NotificationChannel,
    subject: r.subject,
    content: r.content,
    status: r.status,
    sentAt: r.sent_at,
    readAt: r.read_at,
    createdAt: r.created_at,
    recipientAddress: r.recipient_address,
    referenceId: r.reference_id,
    providerMessageId: r.provider_message_id,
    deliveryAttempts: r.delivery_attempts,
    lastAttemptAt: r.last_attempt_at,
    lastError: r.last_error,
  };
}

function toAlertRecord(r: {
  id: string;
  brand_id: string | null;
  machine_id: string;
  slot_id: string | null;
  location_id: string;
  type: string;
  severity: AlertSeverity;
  status: AlertStatus;
  deduplication_key: string;
  title: string;
  description: string | null;
  first_occurred_at: Date;
  last_occurred_at: Date;
  occurrence_count: number;
  acknowledged_by: string | null;
  acknowledged_at: Date | null;
  assigned_to: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  resolution: string | null;
  created_at: Date;
}): AlertRecord {
  return {
    id: r.id,
    brandId: r.brand_id,
    machineId: r.machine_id,
    slotId: r.slot_id,
    locationId: r.location_id,
    type: r.type,
    severity: r.severity,
    status: r.status,
    deduplicationKey: r.deduplication_key,
    title: r.title,
    description: r.description,
    firstOccurredAt: r.first_occurred_at,
    lastOccurredAt: r.last_occurred_at,
    occurrenceCount: r.occurrence_count,
    acknowledgedBy: r.acknowledged_by,
    acknowledgedAt: r.acknowledged_at,
    assignedTo: r.assigned_to,
    resolvedBy: r.resolved_by,
    resolvedAt: r.resolved_at,
    resolution: r.resolution,
    createdAt: r.created_at,
  };
}

/**
 * Người nhận của việc gắn máy hoặc gắn hàng kho của một thương hiệu (ADR-0070 mục 5). `machineId` null: việc không
 * gắn máy nào, chỉ Super Admin.
 */
export type NotificationTarget =
  { readonly machineId: string | null } | { readonly inventoryBrandId: string };

/** Super Admin, hoặc nhân sự mà `target` nằm trong phạm vi máy của họ (cùng quy tắc `machine-scope.ts`). */
function inNotificationTarget(target: NotificationTarget) {
  const superAdmin = sql<SqlBool>`exists (
    select 1 from user_roles ur_sa join roles r_sa on r_sa.id = ur_sa.role_id
     where ur_sa.user_id = u.id and r_sa.code = 'PLATFORM_SUPER_ADMIN')`;
  if ('machineId' in target) {
    if (target.machineId === null) return superAdmin;
    return sql<SqlBool>`(${superAdmin} or exists (
      select 1 from machines m_nt
       where m_nt.id = ${target.machineId}
         and (m_nt.operations_staff_id = u.id or m_nt.inventory_staff_id = u.id)))`;
  }
  const inventoryStaff = sql<SqlBool>`exists (
    select 1 from user_roles ur_inv join roles r_inv on r_inv.id = ur_inv.role_id
     where ur_inv.user_id = u.id and r_inv.code = 'INVENTORY_STAFF')`;
  return sql<SqlBool>`(${superAdmin} or exists (
    select 1 from slot_rentals sr_nt
      join machine_slots s_nt on s_nt.id = sr_nt.slot_id
      join machines m_nt on m_nt.id = s_nt.machine_id
     where sr_nt.brand_id = ${target.inventoryBrandId}
       and sr_nt.status = any(${sql.val(OCCUPYING_RENTAL_STATUSES)}::slot_rental_status[])
       and m_nt.inventory_staff_id = u.id) or (${inventoryStaff} and not ${brandHasInventoryOwner(sql.val(target.inventoryBrandId))}))`;
}
