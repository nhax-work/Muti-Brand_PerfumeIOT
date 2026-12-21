/**
 * Thông báo và email tiền/hàng cho Brand Admin (FR-ALR-16, FR-SLT-43; ADR-0013, ADR-0017).
 *
 *   nghiệp vụ ─tx─▶ notifyBrandAdmins: IN_APP (SENT) + EMAIL (PENDING), cùng số phận với nghiệp vụ
 *   job ALR  ────▶ dispatchDueEmails: khóa từng email → gửi qua EMAIL_PROVIDER → ghi SENT/FAILED
 *
 * Email KHÔNG gửi trong transaction nghiệp vụ: gửi chậm thì khóa nghiệp vụ bị giữ, gửi lỗi thì không
 * được làm hỏng nghiệp vụ (FR-ALR-15 AC2). Job tự thử lại `EMAIL_MAX_ATTEMPTS` lần, cách nhau
 * `EMAIL_RETRY_INTERVAL_MIN` phút (FR-ALR-16 AC3).
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { EMAIL_PROVIDER, renderEmail, type EmailProvider } from '../../adapters/email/index.js';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import type { AlertSeverity } from '../../shared/db/types.generated.js';
import { AppError } from '../../shared/errors/index.js';
import { hasPermission, resolveMachineScope } from '../../shared/scoping/index.js';
import type { AuthenticatedUser, BrandSignupListener } from '../auth/index.js';
import {
  AlrQueries,
  type AlertDuplicatePolicy,
  type AlertFilter,
  type AlertRecord,
  type AlertViewer,
  type NotificationChannel,
  type NotificationFilter,
  type NotificationRecord,
  type NotificationTarget,
  type NotificationViewer,
  type QueuedNotification,
  type UserNotification,
} from './alr.queries.js';
import { lowStockAlert, slotEmptyAlert } from './stock-alerts.js';

export type Notification = Schema<'Notification'>;
export type Alert = Schema<'Alert'>;

/** Quyền xem bằng chứng gửi của mọi thương hiệu và gửi lại email lỗi (ADR-0017 mục 5). */
export const NOTIFICATION_MANAGE = 'notification.manage';
/** Quyền tiếp nhận, phân công, xử lý và đóng cảnh báo (FR-ALR-11). */
export const ALERT_HANDLE = 'alert.handle';
/** Quyền quản lý thương hiệu — người xác minh pháp nhân (FR-BND-10). */
const BRAND_MANAGE = 'brand.manage';
/**
 * Loại cảnh báo KHÔNG báo Brand Admin (FR-ALR-10): quá hạn xử lý phiếu khiếu nại là việc nội bộ
 * của nền tảng, phiếu bảo trì quá hạn cũng vậy (ADR-0037); dừng bán bắt buộc đã có thông báo
 * MACHINE_MAINTENANCE riêng (ADR-0015).
 */
const ALERT_TYPES_NOT_FOR_BRANDS: ReadonlySet<string> = new Set([
  'REFUND_CLAIM_SLA_BREACHED',
  'FORCED_MAINTENANCE',
  'MAINTENANCE_OVERDUE',
  // ADR-0038 mục 3: cảnh báo an ninh nội bộ.
  'DOOR_OPEN_UNAUTHORIZED',
]);

/** FR-ALR-18: cửa mở ngoài phiếu nạp và phiếu bảo trì (ADR-0038 mục 3). */
export const DOOR_OPEN_UNAUTHORIZED = 'DOOR_OPEN_UNAUTHORIZED';
/** FR-ALR-19: bình bị rút khỏi slot đang có chai, ngoài phiếu nạp (ADR-0062 mục 1). */
export const BOTTLE_REMOVED = 'BOTTLE_REMOVED';

/** Cảnh báo vừa được tạo mới — dữ liệu gửi cho `AlertRaisedHandler`. */
export interface RaisedAlert {
  readonly id: string;
  readonly type: string;
  readonly severity: AlertSeverity;
  readonly machineId: string;
  readonly slotId: string | null;
  readonly brandId: string | null;
  readonly title: string;
  readonly at: Date;
}

/**
 * Module khác nhận cảnh báo mới (FR-ALR-13, ADR-0038 mục 1). Chạy trong transaction đã tạo cảnh báo;
 * lỗi của handler làm hỏng cả việc tạo cảnh báo. Handler tự đăng ký qua
 * `AlrService.registerAlertRaisedHandler`, nên ALR không import module của handler.
 */
export interface AlertRaisedHandler {
  onAlertRaised(tx: Kysely<DB>, alert: RaisedAlert): Promise<void>;
}

/** FR-ALR-14: mỗi lần quá hạn tăng một bậc; CRITICAL là cao nhất nên chỉ gửi thông báo. */
const NEXT_SEVERITY: Record<AlertSeverity, AlertSeverity> = {
  INFO: 'WARNING',
  WARNING: 'HIGH',
  HIGH: 'CRITICAL',
  CRITICAL: 'CRITICAL',
};

/** Số email mỗi nhịp job — đủ cho một đợt chốt kỳ chi trả mà không giữ nhịp quá lâu. */
const DISPATCH_BATCH = 50;
/** Cắt phản hồi lỗi của dịch vụ email trước khi lưu — đủ để đối soát, không phình bảng. */
const MAX_ERROR_LENGTH = 1000;

type Executor = Kysely<DB>;

@Injectable()
export class AlrService implements BrandSignupListener {
  private readonly logger = new Logger(AlrService.name);
  private readonly raisedHandlers: AlertRaisedHandler[] = [];

  constructor(
    @Inject(AlrQueries) private readonly queries: AlrQueries,
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Gửi thông báo cho mọi Brand Admin ACTIVE của thương hiệu, trong `tx` của người gọi. Mặc định cả
   * trong ứng dụng lẫn email — dùng cho tám sự kiện tiền/hàng của FR-ALR-16 AC1.
   *
   * @returns số Brand Admin nhận
   */
  notifyBrandAdmins(
    tx: Executor,
    notification: QueuedNotification,
    channels: readonly NotificationChannel[] = ['IN_APP', 'EMAIL'],
  ): Promise<number> {
    return this.queries.queueForBrandAdmins(notification, channels, tx);
  }

  /**
   * Thông báo trong ứng dụng cho danh sách người nhận do nghiệp vụ chọn (Super Admin, Brand Admin của
   * các thương hiệu trên một máy…), trong `tx` của người gọi. Không gửi email.
   */
  notifyUsers(
    tx: Executor,
    notification: UserNotification,
    recipientUserIds: readonly string[],
  ): Promise<void> {
    return this.queries.insertInAppForUsers(notification, recipientUserIds, tx);
  }

  /**
   * Thông báo trong ứng dụng cho mọi tài khoản nền tảng ACTIVE có quyền `permission` — những người
   * xử lý được việc vừa phát sinh (duyệt giấy tờ, xác minh pháp nhân…), trong `tx` của người gọi.
   *
   * `target` (ADR-0070): việc gắn một máy thì chỉ Super Admin và người phụ trách máy đó được báo (`machineId`
   * null là việc không gắn máy nào: chỉ Super Admin); việc kho của một thương hiệu thì chỉ Super Admin và nhân viên
   * kho có thương hiệu đó trong phạm vi.
   *
   * @returns số người nhận
   */
  async notifyPermissionHolders(
    tx: Executor,
    notification: UserNotification,
    permission: string,
    target?: NotificationTarget,
  ): Promise<number> {
    const recipients = await this.queries.activePlatformUserIdsWithPermission(
      permission,
      tx,
      target,
    );
    await this.queries.insertInAppForUsers(notification, recipients, tx);
    return recipients.length;
  }

  /**
   * Cổng `BRAND_SIGNUP_LISTENER` của auth: thương hiệu tự đăng ký vừa xác minh email → báo người có
   * quyền quản lý thương hiệu để xác minh pháp nhân trước kỳ chi trả đầu tiên (ADR-0013).
   */
  async onBrandEmailVerified(userId: string, at: Date): Promise<void> {
    await this.queries.transaction(async (tx) => {
      const signup = await this.queries.findBrandOfUser(userId, tx);
      if (!signup) return;
      const params = { brand: signup.brandName, email: signup.email };
      await this.notifyPermissionHolders(
        tx,
        {
          brandId: signup.brandId,
          type: 'BRAND_REGISTERED',
          subject: translate(DEFAULT_LOCALE, 'bnd.newBrandRegisteredSubject', params),
          content: translate(DEFAULT_LOCALE, 'bnd.newBrandRegisteredContent', params),
          referenceId: signup.brandId,
          at,
        },
        BRAND_MANAGE,
      );
    });
  }

  /**
   * Gửi các email đến lượt — cho scheduler. Mỗi email một transaction ngắn: khóa, gửi, ghi kết quả.
   *
   * @returns số email đã gửi được và số lần gửi lỗi trong nhịp này
   */
  async dispatchDueEmails(): Promise<{ sent: number; failed: number }> {
    const maxAttempts = this.config.constraint('EMAIL_MAX_ATTEMPTS');
    const ids = await this.queries.listDueEmailIds(
      this.clock.now(),
      maxAttempts,
      this.config.constraint('EMAIL_RETRY_INTERVAL_MIN'),
      DISPATCH_BATCH,
    );
    let sent = 0;
    let failed = 0;
    for (const id of ids) {
      const outcome = await this.queries.transaction(async (tx) => {
        const email = await this.queries.lockEmailForDispatch(id, maxAttempts, tx);
        if (!email) return null;
        let error: string;
        try {
          const result = await this.provider.send({
            to: email.address,
            subject: email.subject,
            ...this.renderNotificationEmail(email.subject, email.content),
            ...(email.referenceId ? { referenceId: email.referenceId } : {}),
          });
          if (result.success) {
            await this.queries.recordDelivery(
              email.id,
              {
                ok: true,
                address: email.address,
                messageId: result.providerMessageId ?? null,
                at: this.clock.now(),
              },
              tx,
            );
            return 'sent' as const;
          }
          error = result.error ?? 'UNKNOWN_EMAIL_ERROR';
        } catch (thrown) {
          error = thrown instanceof Error ? thrown.message : String(thrown);
        }
        await this.queries.recordDelivery(
          email.id,
          {
            ok: false,
            address: email.address,
            error: error.slice(0, MAX_ERROR_LENGTH),
            at: this.clock.now(),
          },
          tx,
        );
        this.logger.warn(
          `Gửi email ${email.id} tới ${email.address} lỗi (lần ${email.deliveryAttempts + 1}): ${error}`,
        );
        return 'failed' as const;
      });
      if (outcome === 'sent') sent++;
      if (outcome === 'failed') failed++;
    }
    return { sent, failed };
  }

  /**
   * Bọc tiêu đề + nội dung đã lưu của thông báo vào khung email chung. Nội dung lưu bằng
   * `DEFAULT_LOCALE` lúc xếp hàng nên khung cũng dùng ngôn ngữ đó; đoạn cách nhau bằng dòng trống.
   */
  private renderNotificationEmail(subject: string, content: string) {
    const locale = DEFAULT_LOCALE;
    return renderEmail({
      locale,
      eyebrow: translate(locale, 'alr.notificationEmailEyebrow'),
      heading: subject,
      greeting: translate(locale, 'common.emailGreetingGeneric'),
      paragraphs: content
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean),
      action: {
        label: translate(locale, 'alr.notificationEmailAction'),
        url: `${this.config.adminWebBaseUrl}/notifications`,
      },
    });
  }

  async list(
    actor: AuthenticatedUser,
    filter: NotificationFilter,
  ): Promise<{ items: Notification[]; total: number }> {
    const viewer: NotificationViewer = filter.mine
      ? { kind: 'RECIPIENT', userId: actor.userId }
      : viewerOf(actor);
    const { items, total } = await this.queries.list(viewer, filter);
    return { items: items.map(toDto), total };
  }

  /** ADR-0028: chuông trên header — chỉ thông báo trong ứng dụng của chính người gọi. */
  async countUnread(actor: AuthenticatedUser): Promise<{ unread: number }> {
    return { unread: await this.queries.countUnread(actor.userId) };
  }

  async markRead(actor: AuthenticatedUser, id: string): Promise<Notification> {
    if (!(await this.queries.markRead(id, actor.userId, this.clock.now()))) {
      throw new AppError('NOT_FOUND', 'alr.notificationNotFound');
    }
    return this.get(actor, id);
  }

  async markAllRead(actor: AuthenticatedUser): Promise<{ unread: number }> {
    await this.queries.markAllRead(actor.userId, this.clock.now());
    return { unread: 0 };
  }

  async get(actor: AuthenticatedUser, id: string): Promise<Notification> {
    const record = await this.queries.find(id, viewerOf(actor));
    if (!record) throw new AppError('NOT_FOUND', 'alr.notificationNotFound');
    return toDto(record);
  }

  /** FR-ALR-16 AC3: gửi lại email FAILED theo yêu cầu, kể cả khi đã hết lượt tự thử. */
  async retry(actor: AuthenticatedUser, id: string): Promise<Notification> {
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lock(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'alr.notificationNotFound');
      if (record.channel !== 'EMAIL' || record.status !== 'FAILED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.retryOnlyFailed');
      }
      await this.queries.requeue(record.id, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId,
          action: 'alr.notification.retry_requested',
          targetType: 'Notification',
          targetId: record.id,
          before: { status: 'FAILED', deliveryAttempts: record.deliveryAttempts },
          after: { status: 'PENDING' },
        },
        tx,
      );
    });
    return this.get(actor, id);
  }

  // -----------------------------------------------------------------------------------
  // Cảnh báo vận hành (FR-ALR-01..12)
  // -----------------------------------------------------------------------------------

  async listAlerts(
    actor: AuthenticatedUser,
    filter: AlertFilter,
  ): Promise<{ items: Alert[]; total: number }> {
    const { viewer, isOperator } = alertViewerOf(actor);
    const { items, total } = await this.queries.listAlerts(viewer, {
      ...filter,
      machineScope: resolveMachineScope(actor),
    });
    const dtos = await Promise.all(
      items.map((r) => toAlertDto(r, isOperator, this.queries, this.queries.database)),
    );
    return { items: dtos, total };
  }

  async getAlert(actor: AuthenticatedUser, id: string): Promise<Alert> {
    const { viewer, isOperator } = alertViewerOf(actor);
    const record = await this.queries.findAlert(id, viewer);
    if (!record) throw new AppError('NOT_FOUND', 'alr.alertNotFound');
    return toAlertDto(record, isOperator, this.queries, this.queries.database);
  }

  async acknowledgeAlert(actor: AuthenticatedUser, id: string): Promise<Alert> {
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockAlert(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'alr.alertNotFound');
      if (record.status === 'ACKNOWLEDGED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.alreadyAcknowledged');
      }
      if (record.status === 'CLOSED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.alreadyClosed');
      }
      const now = this.clock.now();
      await this.queries.acknowledgeAlert(record.id, actor.userId, now, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId ?? undefined,
          action: 'alr.alert.acknowledged',
          targetType: 'Alert',
          targetId: record.id,
          before: { status: record.status },
          after: {
            status: 'ACKNOWLEDGED',
            acknowledgedBy: actor.userId,
            acknowledgedAt: now.toISOString(),
          },
        },
        tx,
      );
    });
    return this.getAlert(actor, id);
  }

  /**
   * ADR-0066 mục 2: cảnh báo tự giao cho người phụ trách máy lúc tạo, nên endpoint chỉ còn cho **tự nhận**
   * cảnh báo chưa giao ai (app nhân viên dùng nút này).
   */
  async assignAlert(actor: AuthenticatedUser, id: string, assignedTo: string): Promise<Alert> {
    if (assignedTo !== actor.userId) throw new AppError('FORBIDDEN_SCOPE', 'common.assignSelfOnly');
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockAlert(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'alr.alertNotFound');
      if (record.status === 'CLOSED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.cannotAssignClosed');
      }
      if (record.assignedTo && record.assignedTo !== actor.userId) {
        throw new AppError('ALREADY_ASSIGNED', 'common.alreadyAssigned');
      }
      const now = this.clock.now();
      const needsAck = record.status === 'OPEN';
      await this.queries.assignAlert(
        record.id,
        assignedTo,
        now,
        needsAck ? actor.userId : null,
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId ?? undefined,
          action: 'alr.alert.assigned',
          targetType: 'Alert',
          targetId: record.id,
          before: { status: record.status, assignedTo: record.assignedTo },
          after: {
            status: needsAck ? 'ACKNOWLEDGED' : record.status,
            assignedTo,
          },
        },
        tx,
      );
      // ADR-0029: báo người được giao. Cảnh báo mức máy không có thương hiệu → thông báo nội bộ.
      if (assignedTo !== actor.userId && assignedTo !== record.assignedTo) {
        const params = {
          title: record.title,
          machine: await this.queries.machineName(record.machineId, tx),
          severity: translate(DEFAULT_LOCALE, `alertSeverity.${record.severity}`),
        };
        await this.notifyUsers(
          tx,
          {
            brandId: record.brandId,
            type: 'ALERT_ASSIGNED',
            subject: translate(DEFAULT_LOCALE, 'alr.alertAssignedSubject', params),
            content: translate(DEFAULT_LOCALE, 'alr.alertAssignedContent', params),
            referenceId: record.id,
            at: now,
          },
          [assignedTo],
        );
      }
    });
    return this.getAlert(actor, id);
  }

  async resolveAlert(actor: AuthenticatedUser, id: string, resolution: string): Promise<Alert> {
    if (!resolution || !resolution.trim()) {
      throw new AppError('REASON_REQUIRED', 'alr.resolutionRequired');
    }
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockAlert(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'alr.alertNotFound');
      if (record.status === 'CLOSED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.cannotResolveClosed');
      }
      const now = this.clock.now();
      await this.queries.resolveAlert(record.id, actor.userId, resolution.trim(), now, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId ?? undefined,
          action: 'alr.alert.resolved',
          targetType: 'Alert',
          targetId: record.id,
          before: { status: record.status },
          after: { status: 'RESOLVED', resolution: resolution.trim(), resolvedBy: actor.userId },
        },
        tx,
      );
    });
    return this.getAlert(actor, id);
  }

  async closeAlert(actor: AuthenticatedUser, id: string): Promise<Alert> {
    await this.queries.transaction(async (tx) => {
      const record = await this.queries.lockAlert(id, tx);
      if (!record) throw new AppError('NOT_FOUND', 'alr.alertNotFound');
      if (record.status === 'CLOSED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.alreadyClosed');
      }
      if (record.status !== 'RESOLVED') {
        throw new AppError('NOTIFICATION_NOT_RETRYABLE', 'alr.cannotCloseUnresolved');
      }
      await this.queries.closeAlert(record.id, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: record.brandId ?? undefined,
          action: 'alr.alert.closed',
          targetType: 'Alert',
          targetId: record.id,
          before: { status: record.status },
          after: { status: 'CLOSED' },
        },
        tx,
      );
    });
    return this.getAlert(actor, id);
  }

  /**
   * Cửa duy nhất để sinh cảnh báo (FR-ALR-01 ÷ 05) — module khác không ghi bảng `alerts`. Chống trùng
   * theo `deduplicationKey` (FR-ALR-07), cách xử lý bản trùng theo `onDuplicate`.
   *
   * @returns true nếu tạo cảnh báo mới
   */
  async raiseAlert(
    data: {
      readonly brandId?: string | null;
      readonly machineId: string;
      readonly slotId?: string | null;
      readonly type: string;
      readonly severity: AlertSeverity;
      readonly deduplicationKey: string;
      readonly title: string;
      readonly description?: string | null;
      readonly at?: Date;
    },
    tx?: Executor,
    onDuplicate: AlertDuplicatePolicy = 'COUNT',
  ): Promise<boolean> {
    // Cảnh báo và việc handler làm theo (tự tạo phiếu) phải cùng thành công hoặc cùng thất bại.
    if (!tx) return this.queries.transaction((t) => this.raiseAlert(data, t, onDuplicate));
    const at = data.at ?? this.clock.now();
    const id = await this.queries.insertAlert(
      {
        ...data,
        firstOccurredAt: at,
        lastOccurredAt: at,
      },
      tx,
      onDuplicate,
    );
    // Chỉ cảnh báo mới — lần xảy ra lặp lại đã gộp vào cảnh báo đang mở (FR-ALR-07) thì không báo.
    if (id === null) return false;
    if (!ALERT_TYPES_NOT_FOR_BRANDS.has(data.type)) {
      await this.notifyAffectedBrands(tx, data, at);
    }
    await this.notifyAutoAssignee(tx, id, data, at);
    const raised: RaisedAlert = {
      id,
      type: data.type,
      severity: data.severity,
      machineId: data.machineId,
      slotId: data.slotId ?? null,
      brandId: data.brandId ?? null,
      title: data.title,
      at,
    };
    for (const handler of this.raisedHandlers) await handler.onAlertRaised(tx, raised);
    return true;
  }

  /** ADR-0066 mục 2: cảnh báo vừa tự giao cho người phụ trách máy thì báo người đó. */
  private async notifyAutoAssignee(
    tx: Executor,
    alertId: string,
    data: {
      readonly brandId?: string | null;
      readonly machineId: string;
      readonly title: string;
      readonly severity: AlertSeverity;
    },
    at: Date,
  ): Promise<void> {
    const assignee = await this.queries.assigneeOfAlert(alertId, tx);
    if (!assignee) return;
    const params = {
      title: data.title,
      machine: await this.queries.machineName(data.machineId, tx),
      severity: translate(DEFAULT_LOCALE, `alertSeverity.${data.severity}`),
    };
    await this.notifyUsers(
      tx,
      {
        brandId: data.brandId ?? null,
        type: 'ALERT_ASSIGNED',
        subject: translate(DEFAULT_LOCALE, 'alr.alertAssignedSubject', params),
        content: translate(DEFAULT_LOCALE, 'alr.alertAssignedContent', params),
        referenceId: alertId,
        at,
      },
      [assignee],
    );
  }

  /** Đăng ký nhận cảnh báo mới (FR-ALR-13). Gọi lúc khởi động module, mỗi handler một lần. */
  registerAlertRaisedHandler(handler: AlertRaisedHandler): void {
    if (!this.raisedHandlers.includes(handler)) this.raisedHandlers.push(handler);
  }

  /**
   * FR-ALR-18 (ADR-0038 mục 3): máy vừa báo cửa mở lúc `openedAt` (bản tin telemetry đã lưu trong `tx`).
   * Lần mở mới mà máy không ở MAINTENANCE, không có phiếu nạp đang mở và không có phiếu bảo trì đang xử
   * lý thì cảnh báo ngay, không chờ `DOOR_OPEN_ALERT_MIN`. Mỗi lần mở một cảnh báo.
   *
   * @returns true nếu tạo cảnh báo mới
   */
  async checkDoorOpened(tx: Executor, machineId: string, openedAt: Date): Promise<boolean> {
    if (!(await this.queries.isDoorOpenTransition(machineId, openedAt, tx))) return false;
    if (await this.queries.doorOpenAuthorized(machineId, tx)) return false;
    return this.raiseAlert(
      {
        machineId,
        type: DOOR_OPEN_UNAUTHORIZED,
        severity: 'HIGH',
        deduplicationKey: `door-unauthorized:${machineId}:${openedAt.toISOString()}`,
        title: translate(DEFAULT_LOCALE, 'alr.doorUnauthorizedTitle'),
        description: translate(DEFAULT_LOCALE, 'alr.doorUnauthorizedContent'),
        at: openedAt,
      },
      tx,
      'IGNORE',
    );
  }

  /**
   * FR-ALR-10: báo Brand Admin các thương hiệu bị ảnh hưởng. Chỉ đưa tên máy, mức độ và tiêu đề —
   * cảnh báo mức máy không mang dữ liệu slot của thương hiệu khác.
   */
  private async notifyAffectedBrands(
    executor: Executor,
    alert: {
      readonly brandId?: string | null;
      readonly machineId: string;
      readonly severity: AlertSeverity;
      readonly title: string;
      readonly deduplicationKey: string;
    },
    at: Date,
  ): Promise<void> {
    const { alertId, machineName, brandIds } = await this.queries.brandsAffectedByAlert(
      {
        machineId: alert.machineId,
        brandId: alert.brandId ?? null,
        deduplicationKey: alert.deduplicationKey,
      },
      executor,
    );
    const params = {
      machine: machineName,
      title: alert.title,
      severity: translate(DEFAULT_LOCALE, `alertSeverity.${alert.severity}`),
    };
    for (const brandId of brandIds) {
      await this.notifyBrandAdmins(
        executor,
        {
          brandId,
          type: 'ALERT_RAISED',
          subject: translate(DEFAULT_LOCALE, 'alr.alertForBrandSubject', params),
          content: translate(DEFAULT_LOCALE, 'alr.alertForBrandContent', params),
          referenceId: alertId ?? alert.deduplicationKey,
          at,
        },
        ['IN_APP'],
      );
    }
  }

  /**
   * Quét và sinh cảnh báo cửa mở quá hạn (FR-ALR-03).
   * Loại trừ máy ở MAINTENANCE, máy có phiếu nạp đang mở (STARTED) và máy mất kết nối.
   *
   * Một lần mở cửa liên tục chỉ tính một lần xảy ra: cảnh báo chưa xử lý đã ghi nhận lần mở này thì bỏ
   * qua, để số lần không tăng theo mỗi nhịp quét. Đóng rồi mở lại quá hạn mới tính thêm một lần.
   *
   * @returns số lần cửa mở quá hạn vừa ghi nhận
   */
  async sweepDoorOpenAlerts(): Promise<number> {
    const alertMin = this.config.constraint('DOOR_OPEN_ALERT_MIN');
    const candidates = await this.queries.listDoorOpenCheckCandidates(this.queries.database);
    let count = 0;
    const now = this.clock.now();
    for (const machineId of candidates) {
      const effectiveOpenSince = await this.queries.getEffectiveDoorOpenSince(
        machineId,
        this.queries.database,
      );
      if (!effectiveOpenSince) continue;
      const elapsedMinutes = (now.getTime() - effectiveOpenSince.getTime()) / (60 * 1000);
      if (elapsedMinutes >= alertMin) {
        const deduplicationKey = `door-open:${machineId}`;
        const recordedAt = await this.queries.unresolvedLastOccurrenceAt(
          deduplicationKey,
          this.queries.database,
        );
        if (recordedAt && recordedAt >= effectiveOpenSince) continue;
        await this.queries.insertOrUpdateAlert(
          {
            machineId,
            type: 'DOOR_OPEN_TOO_LONG',
            severity: 'HIGH',
            deduplicationKey,
            title: translate(DEFAULT_LOCALE, 'alr.doorOpenAlertTitle', { minutes: alertMin }),
            description: translate(DEFAULT_LOCALE, 'alr.doorOpenAlertContent', {
              minutes: alertMin,
            }),
            firstOccurredAt: effectiveOpenSince,
            lastOccurredAt: now,
          },
          this.queries.database,
        );
        count++;
      }
    }
    return count;
  }

  /**
   * Quét slot sắp hết / rỗng theo ngưỡng của từng slot (FR-ALR-02) — lớp dự phòng khi lượng hoặc
   * ngưỡng đổi mà không qua lượt xịt (điều chỉnh tồn, sửa ngưỡng, lắp chai còn ít). Còn cảnh báo chưa
   * xử lý thì giữ nguyên (FR-ALR-07) — 'IGNORE', để số lần xảy ra không tăng theo mỗi nhịp quét.
   *
   * @returns số cảnh báo tạo mới
   */
  async sweepLowStockAlerts(): Promise<number> {
    const slots = await this.queries.listLowStockSlots(this.queries.database);
    const now = this.clock.now();
    let created = 0;
    for (const s of slots) {
      const isNew = await this.queries.insertOrUpdateAlert(
        {
          brandId: s.brandId,
          machineId: s.machineId,
          slotId: s.slotId,
          ...(s.empty ? slotEmptyAlert(s) : lowStockAlert(s)),
          firstOccurredAt: now,
          lastOccurredAt: now,
        },
        this.queries.database,
        'IGNORE',
      );
      if (isNew) {
        created++;
        const stockRow = await this.queries.database
          .selectFrom('bottles')
          .select((eb) => eb.fn.count<string>('id').as('count'))
          .where('fragrance_product_id', '=', s.productId)
          .where('status', '=', 'IN_STOCK')
          .where('kind', '=', 'PLATFORM')
          .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', now)]))
          .executeTakeFirst();
        if (Number(stockRow?.count ?? 0) === 0) {
          await this.notifyBrandAdmins(this.queries.database, {
            brandId: s.brandId,
            type: 'WAREHOUSE_OUT_OF_STOCK',
            subject: 'Hết nước hoa trong kho để thay vào máy',
            content: `Slot ${s.slotNumber} sắp hết/đã hết nước hoa và trong kho không còn chai dự trữ. Vui lòng gửi hàng bổ sung về kho.`,
            referenceId: s.slotId,
            at: now,
          });
        }
      }
    }
    return created;
  }

  /** Lần xảy ra gần nhất của cảnh báo theo khóa — để module khác giãn cách lần nhắc lại. */
  lastOccurrenceAt(tx: Executor, deduplicationKey: string): Promise<Date | null> {
    return this.queries.lastOccurrenceAt(deduplicationKey, tx);
  }

  /**
   * Nguyên nhân đã hết thì kết thúc cảnh báo chưa xử lý, trong `tx` của người gọi. Người kết thúc là
   * người vừa xử lý xong nguyên nhân.
   */
  async resolveByKey(
    tx: Executor,
    deduplicationKey: string,
    actorId: string,
    resolution: string,
  ): Promise<void> {
    const resolved = await this.queries.resolveByDeduplicationKey(
      deduplicationKey,
      actorId,
      resolution,
      this.clock.now(),
      tx,
    );
    for (const { id } of resolved) {
      await this.audit.log(
        {
          actorType: 'USER',
          actorId,
          action: 'alr.alert.resolved',
          targetType: 'Alert',
          targetId: id,
          after: { status: 'RESOLVED', resolution, resolvedBy: actorId },
        },
        tx,
      );
    }
  }

  /**
   * FR-ALR-14 (ADR-0037 mục 1.5): cảnh báo chưa xử lý quá `ALERT_ESCALATE_AFTER_HOURS` thì tăng một bậc
   * và báo Platform Super Admin, đúng một lần cho mỗi cảnh báo.
   *
   * @returns số cảnh báo đã nâng mức
   */
  async escalateOverdueAlerts(): Promise<number> {
    const hours = this.config.constraint('ALERT_ESCALATE_AFTER_HOURS');
    const cutoff = new Date(this.clock.now().getTime() - hours * 60 * 60 * 1000);
    let escalated = 0;
    for (const id of await this.queries.listAlertIdsToEscalate(cutoff, this.queries.database)) {
      const done = await this.queries.transaction(async (tx) => {
        const alert = await this.queries.lockAlertToEscalate(id, tx);
        if (!alert) return false;
        const now = this.clock.now();
        const severity = NEXT_SEVERITY[alert.severity];
        await this.queries.markEscalated(id, severity, now, tx);
        await this.audit.log(
          {
            actorType: 'SYSTEM',
            brandId: alert.brandId ?? undefined,
            action: 'alr.alert.escalated',
            targetType: 'Alert',
            targetId: id,
            severity: 'WARNING',
            before: { severity: alert.severity },
            after: { severity },
            metadata: { afterHours: hours },
          },
          tx,
        );
        const params = {
          title: alert.title,
          machine: await this.queries.machineName(alert.machineId, tx),
          severity: translate(DEFAULT_LOCALE, `alertSeverity.${severity}`),
          hours,
        };
        await this.notifyUsers(
          tx,
          {
            brandId: alert.brandId,
            type: 'ALERT_ESCALATED',
            subject: translate(DEFAULT_LOCALE, 'alr.alertEscalatedSubject', params),
            content: translate(DEFAULT_LOCALE, 'alr.alertEscalatedContent', params),
            referenceId: id,
            at: now,
          },
          await this.queries.activeSuperAdminIds(tx),
        );
        return true;
      });
      if (done) escalated++;
    }
    return escalated;
  }

  /**
   * Quét tất cả cảnh báo định kỳ (cửa mở quá hạn, dung tích cạn/hết)
   */
  async sweepAlerts(): Promise<void> {
    await Promise.all([this.sweepDoorOpenAlerts(), this.sweepLowStockAlerts()]);
  }

  /**
   * Quét và gửi thông báo hết hạn hóa đơn mốc 7 ngày (FR-EXP-01) và 3 ngày (FR-EXP-02).
   * Gộp thông báo các slot cùng thương hiệu hết hạn cùng ngày (FR-EXP-03).
   * Ghi AuditLog EXPIRY_NOTICE_SENT (FR-EXP-04).
   */
  async sweepExpiringRentals(
    now: Date = this.clock.now(),
  ): Promise<{ notified7: number; notified3: number }> {
    const expiringDays = this.config.constraint('RENTAL_EXPIRING_DAYS'); // 7
    const noticeDaysConfig = this.config.constraint('RENTAL_NOTICE_DAYS'); // [7, 3]
    const notice3Days = noticeDaysConfig[1] ?? 3;

    const checkDays = async (
      days: number,
      type: 'RENTAL_EXPIRING_7_DAYS' | 'RENTAL_EXPIRING_3_DAYS',
    ) => {
      const target = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      const targetStart = new Date(
        Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), 0, 0, 0, 0),
      );
      const targetEnd = new Date(targetStart.getTime() + 24 * 60 * 60 * 1000);
      const dateStr = targetStart.toISOString().slice(0, 10);

      const rentals = await this.queries.findExpiringRentals(
        targetStart,
        targetEnd,
        this.queries.database,
      );
      if (rentals.length === 0) return 0;

      // Gom theo thương hiệu (FR-EXP-03 AC1)
      const byBrand = new Map<string, typeof rentals>();
      for (const r of rentals) {
        const list = byBrand.get(r.brandId) ?? [];
        list.push(r);
        byBrand.set(r.brandId, list);
      }

      let count = 0;
      for (const [brandId, brandRentals] of byBrand) {
        const refId = `expiring-${days}-days:${brandId}:${dateStr}`;
        const alreadyNotified = await this.queries.hasNotificationWithReference(
          brandId,
          refId,
          this.queries.database,
        );
        if (alreadyNotified) continue;

        const slotLines = brandRentals
          .map((r) => `- Slot ${r.slotNumber} (Máy: ${r.machineName}) — Hóa đơn: ${r.rentalId}`)
          .join('\n');

        const isFinalNotice = days <= notice3Days;
        const subject = isFinalNotice
          ? `[Khẩn cấp] Hóa đơn thuê slot sắp hết hạn trong ${days} ngày (${dateStr})`
          : `Thông báo: Hóa đơn thuê slot sắp hết hạn trong ${days} ngày (${dateStr})`;

        const content = isFinalNotice
          ? `Kính gửi Quý đối tác,\n\nĐây là thông báo nhắc nhở lần hai (mốc ${days} ngày trước hạn). Các hợp đồng thuê slot sau sẽ kết thúc vào ngày ${dateStr}:\n${slotLines}\n\nSau thời hạn này, slot sẽ chuyển sang trạng thái ân hạn GRACE và có nguy cơ phát sinh phí hoặc thanh lý hàng tồn. Vui lòng gia hạn sớm tại /rentals.`
          : `Kính gửi Quý đối tác,\n\nCác hợp đồng thuê slot sau sẽ kết thúc vào ngày ${dateStr} (còn ${days} ngày):\n${slotLines}\n\nVui lòng truy cập hệ thống tại /rentals để thực hiện gia hạn hợp đồng kịp thời.`;

        await this.queries.transaction(async (tx) => {
          await this.notifyBrandAdmins(
            tx,
            {
              brandId,
              type,
              subject,
              content,
              referenceId: refId,
              at: now,
            },
            ['IN_APP', 'EMAIL'],
          );

          // Ghi AuditLog cho từng rental được thông báo (FR-EXP-04)
          for (const r of brandRentals) {
            await this.audit.log(
              {
                actorType: 'SYSTEM',
                brandId,
                action: 'EXPIRY_NOTICE_SENT',
                targetType: 'SlotRental',
                targetId: r.rentalId,
                after: { daysNotice: days, targetDate: dateStr, rentalId: r.rentalId },
              },
              tx,
            );
          }
        });
        count++;
      }
      return count;
    };

    const notified7 = await checkDays(expiringDays, 'RENTAL_EXPIRING_7_DAYS');
    const notified3 = await checkDays(notice3Days, 'RENTAL_EXPIRING_3_DAYS');
    return { notified7, notified3 };
  }
}

function viewerOf(actor: AuthenticatedUser): NotificationViewer {
  return hasPermission(actor, NOTIFICATION_MANAGE)
    ? { kind: 'AUDITOR' }
    : { kind: 'RECIPIENT', userId: actor.userId };
}

function iso(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

export function toDto(r: NotificationRecord): Notification {
  return {
    id: r.id,
    brandId: r.brandId,
    recipientUserId: r.recipientUserId,
    type: r.type,
    channel: r.channel,
    subject: r.subject,
    content: r.content,
    status: r.status,
    sentAt: iso(r.sentAt),
    readAt: iso(r.readAt),
    createdAt: r.createdAt.toISOString(),
    recipientAddress: r.recipientAddress,
    referenceId: r.referenceId,
    providerMessageId: r.providerMessageId,
    deliveryAttempts: r.deliveryAttempts,
    lastAttemptAt: iso(r.lastAttemptAt),
    lastError: r.lastError,
  };
}

function alertViewerOf(actor: AuthenticatedUser): { viewer: AlertViewer; isOperator: boolean } {
  const isOperator =
    actor.roles.includes('PLATFORM_SUPER_ADMIN') || actor.roles.includes('OPERATIONS_STAFF');
  if (isOperator || !actor.brandId) {
    return { viewer: { kind: 'OPERATOR' }, isOperator: true };
  }
  return { viewer: { kind: 'BRAND', brandId: actor.brandId }, isOperator: false };
}

async function toAlertDto(
  r: AlertRecord,
  isOperator: boolean,
  queries: AlrQueries,
  executor?: Executor,
): Promise<Alert> {
  let affectedBrandIds: string[] | undefined;
  if (isOperator) {
    if (r.brandId) {
      affectedBrandIds = [r.brandId];
    } else {
      affectedBrandIds = await queries.listAffectedBrandIds(
        r.machineId,
        executor ?? queries.database,
      );
    }
  }

  return {
    id: r.id,
    brandId: r.brandId,
    machineId: r.machineId,
    slotId: r.slotId,
    locationId: r.locationId,
    type: r.type,
    severity: r.severity,
    status: r.status,
    title: r.title,
    description: r.description,
    firstOccurredAt: r.firstOccurredAt.toISOString(),
    lastOccurredAt: r.lastOccurredAt.toISOString(),
    occurrenceCount: r.occurrenceCount,
    acknowledgedBy: r.acknowledgedBy,
    acknowledgedAt: iso(r.acknowledgedAt),
    assignedTo: r.assignedTo,
    resolvedBy: r.resolvedBy,
    resolvedAt: iso(r.resolvedAt),
    resolution: r.resolution,
    ...(affectedBrandIds !== undefined ? { affectedBrandIds } : {}),
  };
}
