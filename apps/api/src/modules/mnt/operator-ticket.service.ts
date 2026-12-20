/**
 * Phiếu bảo trì tự tạo khi nhân viên tự chuyển máy sang bảo trì hoặc ép bảo trì (FR-MNT-05 AC7, ADR-0050).
 *
 *   MCH.setMode(MAINTENANCE) ─tx─▶ openForOperator   phiếu mới, hoặc phiếu cùng loại còn dở
 *   MCH.setMode(NORMAL) khi còn DRAINING ─tx─▶ cancelUnstarted   máy chưa vào bảo trì, phiếu không còn việc
 *
 * MNT đã import MCH, nên MCH không gọi ngược MNT: service này tự đăng ký với MCH lúc khởi động.
 */

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { DB } from '../../shared/db/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MachineModeService, type OperatorMaintenanceTickets } from '../mch/index.js';
import { MntQueries, OPERATOR_MAINTENANCE, type MaintenanceTicketRecord } from './mnt.queries.js';
import { newTicketNumber } from './ticket-number.js';

@Injectable()
export class OperatorTicketService implements OperatorMaintenanceTickets, OnModuleInit {
  constructor(
    @Inject(MntQueries) private readonly queries: MntQueries,
    @Inject(MachineModeService) private readonly machineMode: MachineModeService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.machineMode.registerOperatorTickets(this);
  }

  async openForOperator(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    input: {
      readonly machineId: string;
      readonly reason: string | null;
      readonly forced: boolean;
    },
  ): Promise<string | null> {
    const unfinished = await this.queries.listUnfinishedTickets(input.machineId, tx);
    // Bấm bảo trì lần nữa, hoặc ép bảo trì sau khi đã yêu cầu: vẫn là phiếu cũ.
    const own = unfinished.find((ticket) => ticket.category === OPERATOR_MAINTENANCE);
    if (own) return own.id;
    // Máy đã có phiếu khác để xử lý thì không mở thêm; phiếu đó không phải lý do máy vào bảo trì.
    if (unfinished.length > 0) return null;

    const now = this.clock.now();
    const assignedTo = await this.queries.operationsStaffOf(input.machineId, tx);
    const ticket = await this.queries.createTicket(
      {
        machineId: input.machineId,
        category: OPERATOR_MAINTENANCE,
        severity: input.forced ? 'HIGH' : 'WARNING',
        priority: input.forced ? 'HIGH' : 'MEDIUM',
        description: input.reason ?? translate(DEFAULT_LOCALE, 'mnt.operatorTicketDescription'),
        assignedTo,
      },
      actor.userId,
      newTicketNumber(now),
      tx,
    );
    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        action: 'mnt.ticket.created',
        targetType: 'MaintenanceTicket',
        targetId: ticket.id,
        after: {
          ticketNumber: ticket.ticketNumber,
          machineId: ticket.machineId,
          category: ticket.category,
          assignedTo,
        },
        metadata: { forced: input.forced },
      },
      tx,
    );
    if (assignedTo && assignedTo !== actor.userId)
      await this.notifyAssignee(tx, ticket, assignedTo);
    return ticket.id;
  }

  async cancelUnstarted(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    machineId: string,
  ): Promise<void> {
    const closed = await this.queries.closeUnstartedOperatorTickets(
      machineId,
      actor.userId,
      this.clock.now(),
      tx,
    );
    for (const ticket of closed) {
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mnt.ticket.cancelled',
          targetType: 'MaintenanceTicket',
          targetId: ticket.id,
          before: { status: ticket.status },
          after: { status: 'CLOSED' },
        },
        tx,
      );
    }
  }

  private async notifyAssignee(
    tx: Kysely<DB>,
    ticket: MaintenanceTicketRecord,
    assignedTo: string,
  ): Promise<void> {
    const params = {
      ticket: ticket.ticketNumber,
      machine: (await this.queries.machineName(ticket.machineId, tx)) ?? ticket.machineId,
      priority: translate(DEFAULT_LOCALE, `ticketPriority.${ticket.priority}`),
      deadline: '—',
    };
    await this.alr.notifyUsers(
      tx,
      {
        brandId: null,
        type: 'MAINTENANCE_TICKET_ASSIGNED',
        subject: translate(DEFAULT_LOCALE, 'mnt.ticketAssignedSubject', params),
        content: translate(DEFAULT_LOCALE, 'mnt.ticketAssignedContent', params),
        referenceId: ticket.id,
        at: this.clock.now(),
      },
      [assignedTo],
    );
  }
}
