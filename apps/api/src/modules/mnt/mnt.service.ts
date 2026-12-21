/**
 * Service nghiệp vụ Module MNT (Bảo trì) — FR-MNT-01 ÷ 19, ADR-0036, ADR-0037 mục 1.
 *
 * Dữ liệu trên `machines` (chế độ, lịch kiểm tra định kỳ) thuộc MCH: MNT chỉ gọi service của MCH.
 *
 *   mở phiếu  ─tx─▶ IN_PROGRESS + MCH.enterForTicket ──▶ MCH.completeDraining (máy rảnh thì vào bảo trì)
 *   PASS      ─tx─▶ RESOLVED + MCH.restoreAfterPass + kết thúc cảnh báo quá hạn của phiếu
 *   job       ────▶ runPeriodicMaintenance (phiếu, nhắc trước hạn) · remindOverdueTickets (quá hạn)
 *
 * Luồng cần cả máy lẫn phiếu luôn khóa máy trước, phiếu sau.
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Transaction } from 'kysely';
import {
  IMMUTABLE_CACHE_CONTROL,
  MEDIA_STORAGE,
  normalizeImage,
  type MediaStorage,
} from '../../adapters/media/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { AppError } from '../../shared/errors/index.js';
import { formatVnDateTime } from '../../shared/format/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MachineModeService, MchService } from '../mch/index.js';
import {
  isFinished,
  MntQueries,
  overdueAlertKey,
  PERIODIC_INSPECTION,
  SYSTEM_TICKET_CATEGORIES,
  WARRANTY,
  type CreateTicketParams,
  type MaintenanceActivityRecord,
  type MaintenanceTicketRecord,
  type TicketFilter,
} from './mnt.queries.js';
import { newTicketNumber } from './ticket-number.js';

export type MaintenanceTicket = Schema<'MaintenanceTicket'>;
export type MaintenanceActivity = Schema<'MaintenanceActivity'>;
export type MaintenanceTicketCreate = Schema<'MaintenanceTicketCreate'>;
export type MaintenanceTicketResolve = Schema<'MaintenanceTicketResolve'>;
export type PostTestSubmit = Schema<'PostTestSubmit'>;
export type MaintenanceTicketWarranty = Schema<'MaintenanceTicketWarranty'>;
export type AlertAssign = Schema<'AlertAssign'>;

export const MAINTENANCE_HANDLE = 'maintenance.handle';

function toTicketDto(r: MaintenanceTicketRecord): MaintenanceTicket {
  return {
    id: r.id,
    machineId: r.machineId,
    sourceAlertId: r.sourceAlertId ?? undefined,
    ticketNumber: r.ticketNumber,
    category: r.category,
    severity: r.severity,
    priority: r.priority,
    status: r.status,
    assignedTo: r.assignedTo ?? undefined,
    dueAt: r.dueAt ? r.dueAt.toISOString() : undefined,
    diagnosis: r.diagnosis ?? undefined,
    correctiveAction: r.correctiveAction ?? undefined,
    replacementParts: r.replacementParts ?? undefined,
    postTestResult: (r.postTestResult as 'PASS' | 'FAIL' | null) ?? undefined,
    postTestedAt: r.postTestedAt ? r.postTestedAt.toISOString() : undefined,
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : undefined,
    closedAt: r.closedAt ? r.closedAt.toISOString() : undefined,
    warrantyProvider: r.warrantyProvider ?? undefined,
    warrantyReference: r.warrantyReference ?? undefined,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Chuỗi đã cắt khoảng trắng, rỗng thì `undefined`. */
function trimmed(value: string | undefined): string | undefined {
  const t = value?.trim();
  return t ? t : undefined;
}

function parseAttachments(
  raw: unknown,
): Array<{ url: string; contentType?: string; uploadedAt?: string }> | undefined {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(list) || list.length === 0) return undefined;
  const result: Array<{ url: string; contentType?: string; uploadedAt?: string }> = [];
  for (const item of list) {
    if (item && typeof item === 'object' && 'url' in item && typeof item.url === 'string') {
      const rec = item as Record<string, unknown>;
      result.push({
        url: rec.url as string,
        contentType: typeof rec.contentType === 'string' ? rec.contentType : undefined,
        uploadedAt: typeof rec.uploadedAt === 'string' ? rec.uploadedAt : undefined,
      });
    }
  }
  return result.length > 0 ? result : undefined;
}

function toActivityDto(a: MaintenanceActivityRecord): MaintenanceActivity {
  const attachments = parseAttachments(a.attachments);
  return {
    id: a.id,
    ticketId: a.ticketId,
    actorId: a.actorId,
    activityType: a.activityType,
    fromStatus: a.fromStatus ?? undefined,
    toStatus: a.toStatus ?? undefined,
    notes: a.notes ?? undefined,
    ...(attachments ? { attachments } : {}),
    createdAt: a.createdAt.toISOString(),
  };
}

@Injectable()
export class MntService {
  private readonly logger = new Logger(MntService.name);

  constructor(
    @Inject(MntQueries) private readonly queries: MntQueries,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(MchService) private readonly machines: MchService,
    @Inject(MachineModeService) private readonly machineMode: MachineModeService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  async listTickets(filter: TicketFilter): Promise<{
    items: MaintenanceTicket[];
    meta: { total: number; page: number; pageSize: number };
  }> {
    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
    const { items, total } = await this.queries.listTickets({ ...filter, page, pageSize });

    return {
      items: items.map(toTicketDto),
      meta: { total, page, pageSize },
    };
  }

  async getTicket(id: string): Promise<MaintenanceTicket> {
    const record = await this.queries.findTicketById(id);
    if (!record) {
      throw new AppError('NOT_FOUND', 'mnt.ticketNotFound');
    }
    return toTicketDto(record);
  }

  async createTicket(
    actor: AuthenticatedUser,
    input: MaintenanceTicketCreate,
  ): Promise<MaintenanceTicket> {
    const category = input.category.trim();
    // ADR-0038 mục 2: các nhóm này mang ý nghĩa riêng (phiếu định kỳ dời lịch kiểm tra khi PASS), chỉ hệ
    // thống tạo.
    if (!category || SYSTEM_TICKET_CATEGORIES.has(category)) {
      throw new AppError('VALIDATION_ERROR', 'mnt.systemCategory');
    }
    // Nhà cung cấp/mã bảo hành là thông tin bổ sung khi gửi đi, không bắt buộc lúc tạo phiếu.
    const warrantyProvider = trimmed(input.warrantyProvider);
    const warrantyReference = trimmed(input.warrantyReference);
    if (
      category !== WARRANTY &&
      (input.warrantyProvider !== undefined || input.warrantyReference !== undefined)
    ) {
      throw new AppError('VALIDATION_ERROR', 'mnt.warrantyFieldsNotAllowed');
    }

    // FR-MNT-01 AC2: Xác định máy
    const machine = await this.db
      .selectFrom('machines')
      .select(['id', 'serial_number'])
      .where('id', '=', input.machineId)
      .executeTakeFirst();
    if (!machine) {
      throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    }

    const ticketNumber = newTicketNumber(this.clock.now());

    const params: CreateTicketParams = {
      machineId: input.machineId,
      category,
      severity: input.severity,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      description: input.description ?? null,
      warrantyProvider: warrantyProvider ?? null,
      warrantyReference: warrantyReference ?? null,
    };

    // ADR-0066 mục 2: phiếu tự giao cho nhân viên vận hành phụ trách máy.
    const assignedTo = await this.queries.operationsStaffOf(input.machineId, this.db);
    const record = await this.queries.createTicket(
      { ...params, ...(assignedTo ? { assignedTo } : {}) },
      actor.userId,
      ticketNumber,
    );

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mnt.ticket.created',
      targetType: 'MaintenanceTicket',
      targetId: record.id,
      after: {
        ticketNumber: record.ticketNumber,
        machineId: record.machineId,
        category: record.category,
        priority: record.priority,
        severity: record.severity,
        ...(record.warrantyProvider ? { warrantyProvider: record.warrantyProvider } : {}),
        ...(record.warrantyReference ? { warrantyReference: record.warrantyReference } : {}),
        assignedTo: record.assignedTo,
      },
    });
    if (record.assignedTo && record.assignedTo !== actor.userId) {
      await this.notifyAssigned(record);
    }

    return toTicketDto(record);
  }

  /**
   * Gửi bảo hành (FR-MNT-20, ADR-0038 mục 2): phiếu sang WAITING_PART trong lúc chờ nhà cung cấp. Không
   * đổi chế độ máy — hàng về thì nhân viên mở phiếu tại máy hoặc ghi kết quả xử lý như phiếu thường.
   */
  async sendToWarranty(
    actor: AuthenticatedUser,
    id: string,
    input: MaintenanceTicketWarranty,
  ): Promise<MaintenanceTicket> {
    const updated = await this.queries.transaction(async (tx) => {
      const ticket = await this.requireLocked(tx, id);
      if (ticket.category !== WARRANTY) {
        throw new AppError('VALIDATION_ERROR', 'mnt.notWarrantyTicket');
      }
      if (isFinished(ticket)) {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.ticketClosed');
      }
      if (ticket.status === 'POST_TEST') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.cannotWarrantyResolved');
      }
      const sent = await this.queries.sendToWarranty(
        ticket,
        actor.userId,
        {
          warrantyProvider: trimmed(input.warrantyProvider),
          warrantyReference: trimmed(input.warrantyReference),
          notes: input.notes,
        },
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mnt.ticket.warranty_sent',
          targetType: 'MaintenanceTicket',
          targetId: id,
          before: {
            status: ticket.status,
            warrantyProvider: ticket.warrantyProvider,
            warrantyReference: ticket.warrantyReference,
          },
          after: {
            status: sent.status,
            warrantyProvider: sent.warrantyProvider,
            warrantyReference: sent.warrantyReference,
          },
        },
        tx,
      );
      return sent;
    });

    return toTicketDto(updated);
  }

  /**
   * ADR-0066 mục 2: phiếu tự giao cho người vận hành phụ trách máy, nên endpoint chỉ còn cho **tự nhận**
   * phiếu chưa giao ai (thay quy tắc chỉ Super Admin phân công của ADR-0057).
   */
  async assignTicket(
    actor: AuthenticatedUser,
    id: string,
    input: AlertAssign & { notes?: string },
  ): Promise<MaintenanceTicket> {
    if (input.assignedTo !== actor.userId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.assignSelfOnly');
    }
    const ticket = await this.queries.findTicketById(id);
    if (!ticket) {
      throw new AppError('NOT_FOUND', 'mnt.ticketNotFound');
    }
    if (ticket.status === 'CLOSED') {
      throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.cannotAssignClosed');
    }
    if (ticket.assignedTo && ticket.assignedTo !== actor.userId) {
      throw new AppError('ALREADY_ASSIGNED', 'common.alreadyAssigned');
    }

    // FR-MNT-02 AC2: người được giao phải là nhân sự nền tảng xử lý được bảo trì.
    if (!(await this.machines.isMaintenanceStaff(input.assignedTo))) {
      throw new AppError('VALIDATION_ERROR', 'mnt.invalidStaff');
    }

    const updated = await this.queries.assignTicket(
      id,
      input.assignedTo,
      actor.userId,
      input.notes,
    );

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mnt.ticket.assigned',
      targetType: 'MaintenanceTicket',
      targetId: id,
      before: { assignedTo: ticket.assignedTo, status: ticket.status },
      after: { assignedTo: updated.assignedTo, status: updated.status },
    });

    return toTicketDto(updated);
  }

  /** ADR-0029: báo người được giao — phiếu bảo trì thuộc máy, không gắn thương hiệu. */
  private async notifyAssigned(ticket: MaintenanceTicketRecord): Promise<void> {
    if (!ticket.assignedTo) return;
    const machine = await this.db
      .selectFrom('machines')
      .select('display_name')
      .where('id', '=', ticket.machineId)
      .executeTakeFirst();
    const params = {
      ticket: ticket.ticketNumber,
      machine: machine?.display_name ?? ticket.machineId,
      priority: translate(DEFAULT_LOCALE, `ticketPriority.${ticket.priority}`),
      deadline: ticket.dueAt ? formatVnDateTime(ticket.dueAt) : '—',
    };
    await this.alr.notifyUsers(
      this.db,
      {
        brandId: ticket.brandId,
        type: 'MAINTENANCE_TICKET_ASSIGNED',
        subject: translate(DEFAULT_LOCALE, 'mnt.ticketAssignedSubject', params),
        content: translate(DEFAULT_LOCALE, 'mnt.ticketAssignedContent', params),
        referenceId: ticket.id,
        at: this.clock.now(),
      },
      [ticket.assignedTo],
    );
  }

  /**
   * Operations Staff mở phiếu tại máy (ADR-0037 mục 1.1): phiếu sang IN_PROGRESS, máy NORMAL vào bảo trì
   * qua DRAINING (FR-MNT-05) để khách đã trả tiền được phục vụ nốt.
   */
  async startTicket(actor: AuthenticatedUser, id: string): Promise<MaintenanceTicket> {
    const { machineId } = await this.requireTicket(id);
    const updated = await this.queries.transaction(async (tx) => {
      await this.machineMode.lockMachine(tx, machineId);
      const ticket = await this.requireLocked(tx, id);
      if (isFinished(ticket)) {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.ticketClosed');
      }
      if (ticket.status === 'POST_TEST') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.cannotStartResolved');
      }
      const started = await this.queries.startTicket(id, actor.userId, tx);
      await this.machineMode.enterForTicket(tx, actor, started);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mnt.ticket.started',
          targetType: 'MaintenanceTicket',
          targetId: id,
          before: { status: ticket.status },
          after: { status: started.status },
        },
        tx,
      );
      return started;
    });

    await this.machineMode.completeDraining();
    return toTicketDto(updated);
  }

  async resolveTicket(
    actor: AuthenticatedUser,
    id: string,
    input: MaintenanceTicketResolve,
  ): Promise<MaintenanceTicket> {
    if (!input.diagnosis?.trim()) {
      throw new AppError('VALIDATION_ERROR', 'mnt.diagnosisRequired');
    }
    if (!input.correctiveAction?.trim()) {
      throw new AppError('VALIDATION_ERROR', 'mnt.correctiveActionRequired');
    }

    const updated = await this.queries.transaction(async (tx) => {
      const ticket = await this.requireLocked(tx, id);
      // Phiếu đã PASS mà ghi kết quả lại sẽ quay về POST_TEST. Kiểm dưới khóa phiếu vì người khác có thể
      // vừa gửi PASS (FR-MNT-12).
      if (isFinished(ticket)) {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.cannotResolveClosed');
      }
      if (ticket.status !== 'IN_PROGRESS' && ticket.status !== 'POST_TEST') {
        throw new AppError('VALIDATION_ERROR', 'mnt.startRequired');
      }
      const resolved = await this.queries.resolveTicket(
        id,
        actor.userId,
        input.diagnosis.trim(),
        input.correctiveAction.trim(),
        input.replacementParts,
        input.cost ?? null,
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mnt.ticket.resolved',
          targetType: 'MaintenanceTicket',
          targetId: id,
          before: { status: ticket.status },
          after: { status: resolved.status, diagnosis: resolved.diagnosis },
        },
        tx,
      );
      return resolved;
    });

    return toTicketDto(updated);
  }

  async submitPostTest(
    actor: AuthenticatedUser,
    id: string,
    input: PostTestSubmit,
  ): Promise<MaintenanceTicket> {
    const { machineId } = await this.requireTicket(id);
    if (input.machineTestConfirmed !== true)
      throw new AppError('VALIDATION_ERROR', 'ui.serviceTestRequired');
    // FR-MNT-11 AC2: Checklist phải hoàn thành
    if (!input.checklistCompleted) {
      throw new AppError('VALIDATION_ERROR', 'mnt.checklistIncomplete');
    }

    const updated = await this.queries.transaction(async (tx) => {
      await this.machineMode.lockMachine(tx, machineId);
      const ticket = await this.requireLocked(tx, id);
      // Gửi lại PASS cho phiếu cũ sẽ làm mới mốc PASS và mở được máy ở lần bảo trì sau (FR-MNT-12).
      if (isFinished(ticket)) {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.ticketClosed');
      }
      // ADR-0051: lưu kết quả xử lý trước khi test và gửi checklist PASS/FAIL.
      if (!ticket.correctiveAction?.trim()) {
        throw new AppError('VALIDATION_ERROR', 'mnt.resultRequiredBeforePass');
      }

      const now = this.clock.now();
      // FR-MNT-21 (ADR-0065 mục 4): người sửa được rút bình trong lúc bảo trì, nhưng PASS là mở bán lại —
      // mọi slot đang có chai phải được công tắc thấy bình như lúc đóng phiếu nạp (FR-INV-43).
      if (input.result === 'PASS') {
        const missing = await this.queries.slotsMissingBottle(
          machineId,
          { now, maxAgeMs: this.config.constraint('MACHINE_OFFLINE_SEC') * 1000 },
          tx,
        );
        if (missing.length > 0) {
          throw new AppError('BOTTLE_NOT_DETECTED', 'mnt.bottlesMissingAtPass', {
            slots: missing.map((n) => `#${n}`).join(', '),
          });
        }
      }
      const tested = await this.queries.submitPostTest(
        id,
        actor.userId,
        input.result,
        now,
        input.notes,
        tx,
      );
      if (input.result === 'PASS') {
        await this.machineMode.restoreAfterPass(tx, actor, tested, {
          periodic: ticket.category === PERIODIC_INSPECTION,
          at: now,
        });
        await this.alr.resolveByKey(
          tx,
          overdueAlertKey(id),
          actor.userId,
          translate(DEFAULT_LOCALE, 'mnt.overdueResolved', { ticket: ticket.ticketNumber }),
        );
      }
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mnt.ticket.post_tested',
          targetType: 'MaintenanceTicket',
          targetId: id,
          before: { status: ticket.status },
          after: {
            status: tested.status,
            postTestResult: tested.postTestResult,
            machineTestConfirmed: true,
          },
        },
        tx,
      );
      return tested;
    });

    return toTicketDto(updated);
  }

  async uploadEvidence(
    actor: AuthenticatedUser,
    id: string,
    data: Buffer,
    notes?: string,
  ): Promise<MaintenanceActivity> {
    const ticket = await this.queries.findTicketById(id);
    if (!ticket) {
      throw new AppError('NOT_FOUND', 'mnt.ticketNotFound');
    }
    if (ticket.status === 'CLOSED') {
      throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'mnt.ticketClosed');
    }

    const image = await normalizeImage(
      data,
      this.config.constraint('SHIPMENT_PHOTO_MAX_EDGE_PX'),
      'mnt.evidenceUnsupported',
    );
    const key = `maintenance/${ticket.id}-${image.hash}.webp`;
    const url = await this.storage.put({
      key,
      body: image.body,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });

    const activity = await this.queries.addEvidenceActivity(
      id,
      actor.userId,
      ticket.status,
      url,
      notes,
    );

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'mnt.ticket.evidence_uploaded',
      targetType: 'MaintenanceTicket',
      targetId: id,
      after: { activityId: activity.id, url },
    });

    return toActivityDto(activity);
  }

  async listActivities(id: string): Promise<MaintenanceActivity[]> {
    const ticket = await this.queries.findTicketById(id);
    if (!ticket) {
      throw new AppError('NOT_FOUND', 'mnt.ticketNotFound');
    }
    const activities = await this.queries.listActivities(id);
    return activities.map(toActivityDto);
  }

  /**
   * FR-MNT-18, FR-MNT-19: máy đến hạn kiểm tra trong `PERIODIC_MAINTENANCE_REMIND_DAYS` ngày thì có phiếu
   * và được nhắc một lần cho mỗi mốc. Máy chưa gán nhân viên vẫn có phiếu, và mọi người xử lý được bảo
   * trì đều nhận thông báo. Khóa dòng máy nên nhiều job chạy song song chỉ tạo một phiếu.
   *
   * @returns số máy đã nhắc
   */
  async runPeriodicMaintenance(): Promise<number> {
    const remindDays = this.config.constraint('PERIODIC_MAINTENANCE_REMIND_DAYS');
    const horizon = new Date(this.clock.now().getTime() + remindDays * 24 * 60 * 60 * 1000);
    const ids = await this.machines.listPeriodicDueMachineIds(horizon);
    return this.countDone(ids, 'kiểm tra định kỳ của máy', (id) =>
      this.remindPeriodic(id, horizon),
    );
  }

  private remindPeriodic(machineId: string, horizon: Date): Promise<boolean> {
    return this.queries.transaction(async (tx) => {
      const machine = await this.machines.lockPeriodicDueMachine(tx, machineId, horizon);
      if (!machine) return false;
      const now = this.clock.now();
      const ticket =
        (await this.queries.findUnfinishedPeriodicTicket(machineId, tx)) ??
        (await this.createPeriodicTicket(tx, machineId, machine.dueAt, machine.staffId, now));

      const params = {
        machine: `${machine.displayName} (${machine.serialNumber})`,
        ticket: ticket.ticketNumber,
        deadline: formatVnDateTime(machine.dueAt),
      };
      const overdue = machine.dueAt < now;
      await this.notifyHandlers(tx, machine.staffId, {
        brandId: null,
        type: 'PERIODIC_MAINTENANCE_REMINDER',
        subject: translate(
          DEFAULT_LOCALE,
          overdue ? 'mnt.periodicOverdueSubject' : 'mnt.periodicReminderSubject',
          params,
        ),
        content: translate(DEFAULT_LOCALE, 'mnt.periodicReminderContent', params),
        referenceId: ticket.id,
        at: now,
      });
      await this.machines.markPeriodicReminded(tx, machineId);
      return true;
    });
  }

  private async createPeriodicTicket(
    tx: Transaction<DB>,
    machineId: string,
    dueAt: Date,
    staffId: string | null,
    now: Date,
  ): Promise<MaintenanceTicketRecord> {
    const ticket = await this.queries.createTicket(
      {
        machineId,
        category: PERIODIC_INSPECTION,
        severity: 'INFO',
        priority: 'MEDIUM',
        dueAt,
        description: translate(DEFAULT_LOCALE, 'mnt.periodicDescription'),
        assignedTo: staffId,
      },
      null,
      newTicketNumber(now),
      tx,
    );
    await this.audit.log(
      {
        actorType: 'SYSTEM',
        action: 'mnt.ticket.created',
        targetType: 'MaintenanceTicket',
        targetId: ticket.id,
        after: {
          ticketNumber: ticket.ticketNumber,
          machineId,
          category: ticket.category,
          dueAt: dueAt.toISOString(),
          assignedTo: staffId,
        },
      },
      tx,
    );
    return ticket;
  }

  /**
   * FR-ALR-14 (ADR-0037 mục 1.5): phiếu quá hạn chưa xong sinh cảnh báo `MAINTENANCE_OVERDUE`, rồi nhắc lại
   * mỗi `MAINTENANCE_OVERDUE_REMIND_HOURS` giờ. Mỗi lần nhắc cộng một lần xảy ra vào cảnh báo đang mở.
   *
   * @returns số phiếu đã nhắc
   */
  async remindOverdueTickets(): Promise<number> {
    const now = this.clock.now();
    const hours = this.config.constraint('MAINTENANCE_OVERDUE_REMIND_HOURS');
    const remindedBefore = new Date(now.getTime() - hours * 60 * 60 * 1000);
    const ids = await this.queries.listOverdueTicketIds(now, remindedBefore);
    return this.countDone(ids, 'nhắc phiếu quá hạn', (id) =>
      this.remindOverdue(id, remindedBefore),
    );
  }

  private remindOverdue(ticketId: string, remindedBefore: Date): Promise<boolean> {
    return this.queries.transaction(async (tx) => {
      const ticket = await this.queries.lockTicket(ticketId, tx);
      const now = this.clock.now();
      if (!ticket || isFinished(ticket) || !ticket.dueAt || ticket.dueAt >= now) return false;
      // Đọc sau khi khóa phiếu: job khác vừa nhắc xong thì thôi.
      const key = overdueAlertKey(ticketId);
      const last = await this.alr.lastOccurrenceAt(tx, key);
      if (last && last > remindedBefore) return false;

      const params = {
        ticket: ticket.ticketNumber,
        machine: (await this.queries.machineName(ticket.machineId, tx)) ?? ticket.machineId,
        deadline: formatVnDateTime(ticket.dueAt),
      };
      const title = translate(DEFAULT_LOCALE, 'mnt.overdueTitle', params);
      const content = translate(DEFAULT_LOCALE, 'mnt.overdueContent', params);
      await this.alr.raiseAlert(
        {
          machineId: ticket.machineId,
          type: 'MAINTENANCE_OVERDUE',
          severity: 'WARNING',
          deduplicationKey: key,
          title,
          description: content,
          at: now,
        },
        tx,
      );
      await this.notifyHandlers(tx, ticket.assignedTo, {
        brandId: null,
        type: 'MAINTENANCE_OVERDUE',
        subject: title,
        content,
        referenceId: ticket.id,
        at: now,
      });
      return true;
    });
  }

  /** Báo người phụ trách; chưa có ai phụ trách thì chỉ Super Admin (ADR-0070 mục 5). */
  private async notifyHandlers(
    tx: Transaction<DB>,
    assigneeId: string | null,
    notification: Parameters<AlrService['notifyUsers']>[1],
  ): Promise<void> {
    if (assigneeId) await this.alr.notifyUsers(tx, notification, [assigneeId]);
    else {
      await this.alr.notifyPermissionHolders(tx, notification, MAINTENANCE_HANDLE, {
        machineId: null,
      });
    }
  }

  /** Chạy từng mục một; một mục lỗi không chặn các mục sau — nhịp job kế tiếp thử lại. */
  private async countDone(
    ids: readonly string[],
    label: string,
    run: (id: string) => Promise<boolean>,
  ): Promise<number> {
    let done = 0;
    for (const id of ids) {
      try {
        if (await run(id)) done++;
      } catch (e: unknown) {
        this.logger.error(`Lỗi ${label} ${id}: ${String(e)}`);
      }
    }
    return done;
  }

  private async requireTicket(id: string): Promise<MaintenanceTicketRecord> {
    const ticket = await this.queries.findTicketById(id);
    if (!ticket) throw new AppError('NOT_FOUND', 'mnt.ticketNotFound');
    return ticket;
  }

  private async requireLocked(tx: Transaction<DB>, id: string): Promise<MaintenanceTicketRecord> {
    const ticket = await this.queries.lockTicket(id, tx);
    if (!ticket) throw new AppError('NOT_FOUND', 'mnt.ticketNotFound');
    return ticket;
  }
}
