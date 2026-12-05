/**
 * Tự tạo phiếu bảo trì từ cảnh báo nghiêm trọng (FR-ALR-13, ADR-0038 mục 1).
 *
 *   ALR.raiseAlert ─tx─▶ onAlertRaised: loại trong AUTO_TICKET_ALERT_TYPES → phiếu ngay
 *   job            ────▶ openOfflineTickets: máy OFFLINE quá OFFLINE_TICKET_AFTER_MIN → phiếu
 *
 * MNT đã import ALR, nên ALR không gọi ngược MNT: service này tự đăng ký handler lúc khởi động.
 * Tạo phiếu không đổi chế độ máy; máy chỉ vào DRAINING khi nhân viên bắt đầu phiếu (FR-MNT-05).
 */

import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import type { DB } from '../../shared/db/index.js';
import { formatVnDateTime } from '../../shared/format/index.js';
import { AlrService, type AlertRaisedHandler, type RaisedAlert } from '../alr/index.js';
import { MACHINE_OFFLINE_ALERT, MntQueries } from './mnt.queries.js';
import { MAINTENANCE_HANDLE } from './mnt.service.js';
import { newTicketNumber } from './ticket-number.js';

/** Loại cảnh báo tạo phiếu ngay khi cảnh báo được tạo (ADR-0038 mục 1.1). */
export const AUTO_TICKET_ALERT_TYPES: ReadonlySet<string> = new Set([
  'CONSECUTIVE_DISPENSE_FAILURES',
  'ACTUATOR_FAULT',
]);

@Injectable()
export class AutoTicketService implements AlertRaisedHandler, OnModuleInit {
  private readonly logger = new Logger(AutoTicketService.name);

  constructor(
    @Inject(MntQueries) private readonly queries: MntQueries,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'constraint'>,
  ) {}

  onModuleInit(): void {
    this.alr.registerAlertRaisedHandler(this);
  }

  /** FR-ALR-13 AC1, AC2: chỉ loại đã cấu hình là nghiêm trọng mới có phiếu. */
  async onAlertRaised(tx: Kysely<DB>, alert: RaisedAlert): Promise<void> {
    if (!AUTO_TICKET_ALERT_TYPES.has(alert.type)) return;
    // Lỗi cùng loại trên cùng slot còn đang có phiếu xử lý thì không mở thêm phiếu.
    if (await this.queries.hasUnfinishedAlertTicket(alert.machineId, alert.type, alert.slotId, tx)) {
      return;
    }
    await this.openTicket(tx, {
      alertId: alert.id,
      alertType: alert.type,
      machineId: alert.machineId,
      severity: alert.severity,
      title: alert.title,
    });
  }

  /**
   * Máy mất kết nối quá `OFFLINE_TICKET_AFTER_MIN` phút mà cảnh báo MACHINE_OFFLINE còn mở chưa có phiếu
   * thì tạo phiếu. Khóa dòng máy nên nhiều job chạy song song chỉ tạo một phiếu.
   *
   * @returns số phiếu đã tạo
   */
  async openOfflineTickets(): Promise<number> {
    const minutes = this.config.constraint('OFFLINE_TICKET_AFTER_MIN');
    const cutoff = new Date(this.clock.now().getTime() - minutes * 60 * 1000);
    let opened = 0;
    for (const machineId of await this.queries.listOfflineTicketCandidates(cutoff)) {
      try {
        const done = await this.queries.transaction(async (tx) => {
          const alert = await this.queries.lockOfflineTicketCandidate(machineId, cutoff, tx);
          if (!alert) return false;
          return this.openTicket(tx, {
            alertId: alert.alertId,
            alertType: MACHINE_OFFLINE_ALERT,
            machineId,
            severity: alert.severity,
            title: alert.title,
          });
        });
        if (done) opened++;
      } catch (e: unknown) {
        // Một máy lỗi không chặn các máy sau — nhịp job kế tiếp thử lại.
        this.logger.error(`Lỗi tạo phiếu cho máy mất kết nối ${machineId}: ${String(e)}`);
      }
    }
    return opened;
  }

  private async openTicket(
    tx: Kysely<DB>,
    source: {
      readonly alertId: string;
      readonly alertType: string;
      readonly machineId: string;
      readonly severity: RaisedAlert['severity'];
      readonly title: string;
    },
  ): Promise<boolean> {
    const now = this.clock.now();
    const hours = this.config.constraint('AUTO_TICKET_DUE_HOURS');
    const dueAt = new Date(now.getTime() + hours * 60 * 60 * 1000);
    const assignedTo = await this.queries.periodicStaffOf(source.machineId, tx);
    const ticket = await this.queries.createAlertTicket(
      {
        machineId: source.machineId,
        category: source.alertType,
        severity: source.severity,
        priority: 'HIGH',
        dueAt,
        description: translate(DEFAULT_LOCALE, 'mnt.autoTicketDescription', {
          title: source.title,
        }),
        sourceAlertId: source.alertId,
        assignedTo,
      },
      newTicketNumber(now),
      tx,
    );
    if (!ticket) return false;

    await this.audit.log(
      {
        actorType: 'SYSTEM',
        action: 'mnt.ticket.created',
        targetType: 'MaintenanceTicket',
        targetId: ticket.id,
        after: {
          ticketNumber: ticket.ticketNumber,
          machineId: ticket.machineId,
          category: ticket.category,
          sourceAlertId: source.alertId,
          dueAt: dueAt.toISOString(),
          assignedTo,
        },
      },
      tx,
    );

    const params = {
      ticket: ticket.ticketNumber,
      machine: (await this.queries.machineName(source.machineId, tx)) ?? source.machineId,
      title: source.title,
      deadline: formatVnDateTime(dueAt),
    };
    const notification = {
      brandId: null,
      type: 'MAINTENANCE_TICKET_AUTO_CREATED',
      subject: translate(DEFAULT_LOCALE, 'mnt.autoTicketSubject', params),
      content: translate(DEFAULT_LOCALE, 'mnt.autoTicketContent', params),
      referenceId: ticket.id,
      at: now,
    };
    // Như phiếu định kỳ: báo người phụ trách, chưa có ai thì báo mọi người xử lý được bảo trì.
    if (assignedTo) await this.alr.notifyUsers(tx, notification, [assignedTo]);
    else await this.alr.notifyPermissionHolders(tx, notification, MAINTENANCE_HANDLE);
    return true;
  }
}
