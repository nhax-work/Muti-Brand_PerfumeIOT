/**
 * Đổi chế độ hoạt động của máy (FR-MCH-11, FR-MNT-05, FR-MNT-17; ADR-0015, ADR-0017 mục 6).
 *
 * Tách khỏi `MchService` vì phải điều phối ba module khác: DSP (máy DRAINING hết việc thì sang
 * MAINTENANCE), ORD (đơn bị ảnh hưởng khi ép bảo trì) và ALR (thông báo thương hiệu). MCH không tự
 * ghi bảng `orders` — mọi đổi trạng thái đơn đi qua state machine của ORD.
 *
 *   yêu cầu MAINTENANCE ─tx─▶ DRAINING ──▶ DSP.completeDraining: máy rảnh thì sang MAINTENANCE ngay
 *   ép MAINTENANCE      ─tx─▶ MAINTENANCE + đơn PAID chờ lượt FAILED + cảnh báo + thông báo
 *                       ────▶ hủy link các đơn chờ thanh toán (ngoài tx, gọi cổng)
 *   mở phiếu bảo trì    ─tx─▶ NORMAL → DRAINING, ghi nhớ phiếu (ADR-0037 mục 1.1)
 *   nút/ép bảo trì      ─tx─▶ tự tạo phiếu và ghi nhớ phiếu đó (ADR-0050)
 *   phiếu PASS          ─tx─▶ NORMAL, nếu phiếu đã đưa máy vào bảo trì đã PASS và máy không còn
 *                             phiếu nào chưa xong (ADR-0042)
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { DB } from '../../shared/db/index.js';
import { AppError } from '../../shared/errors/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { DspService } from '../dsp/index.js';
import { OrdService } from '../ord/index.js';
import { MchQueries } from './mch.queries.js';
import { MchService, type MachineDto } from './mch.service.js';

export type MachineModeUpdateInput = Schema<'MachineModeUpdate'>;

/** Phiếu bảo trì đang được mở hoặc vừa đạt PASS, do MNT truyền vào. */
export interface MaintenanceTicketRef {
  readonly id: string;
  readonly ticketNumber: string;
  readonly machineId: string;
}

/**
 * Phiếu của lần bảo trì do nhân viên tự chuyển (ADR-0050). MNT cài đặt và tự đăng ký qua
 * `MachineModeService.registerOperatorTickets`, nên MCH không import MNT. Gọi trong `tx` đã khóa máy.
 */
export interface OperatorMaintenanceTickets {
  /** @returns phiếu đưa máy vào bảo trì, hoặc `null` khi máy đang có phiếu khác chưa xong. */
  openForOperator(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    input: {
      readonly machineId: string;
      readonly reason: string | null;
      readonly forced: boolean;
    },
  ): Promise<string | null>;
  /** Đóng phiếu tự tạo mà chưa ai bắt đầu, khi nhân viên rút yêu cầu bảo trì. */
  cancelUnstarted(tx: Kysely<DB>, actor: AuthenticatedUser, machineId: string): Promise<void>;
}

@Injectable()
export class MachineModeService {
  private readonly logger = new Logger(MachineModeService.name);
  private operatorTickets: OperatorMaintenanceTickets | null = null;

  constructor(
    @Inject(MchQueries) private readonly queries: MchQueries,
    @Inject(MchService) private readonly machines: MchService,
    @Inject(OrdService) private readonly orders: OrdService,
    @Inject(DspService) private readonly dsp: DspService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  registerOperatorTickets(tickets: OperatorMaintenanceTickets): void {
    this.operatorTickets = tickets;
  }

  /** Thiếu MNT thì máy vào bảo trì mà không có đường ra (FR-MNT-12), nên báo lỗi thay vì bỏ qua. */
  private tickets(): OperatorMaintenanceTickets {
    if (!this.operatorTickets) throw new Error('MNT chưa đăng ký OperatorMaintenanceTickets');
    return this.operatorTickets;
  }

  async setMode(
    actor: AuthenticatedUser,
    id: string,
    input: MachineModeUpdateInput,
  ): Promise<MachineDto> {
    // DRAINING chỉ là bước trung gian của yêu cầu MAINTENANCE (openapi `MachineModeUpdate`).
    if (input.operatingMode === 'DRAINING') {
      throw new AppError('VALIDATION_ERROR', 'mch.drainingDirectSetForbidden');
    }
    const reason = input.reason?.trim() || null;
    const force = input.operatingMode === 'MAINTENANCE' && input.force === true;
    if (force && !reason) throw new AppError('REASON_REQUIRED', 'mch.reasonRequired');
    // ADR-0065 mục 1: vô hiệu hóa ngắt việc bán của mọi thương hiệu trên máy nên phải có lý do như ép bảo trì.
    if (input.operatingMode === 'DISABLED' && !reason) {
      throw new AppError('REASON_REQUIRED', 'mch.disableReasonRequired');
    }

    if (force) return this.forceMaintenance(actor, id, reason!);

    const requested = input.operatingMode;
    const change = await this.queries.transaction(async (tx) => {
      // FR-MNT-12: kiểm dưới khóa máy để phiếu hay lần vào bảo trì mới không chen vào giữa.
      const current = await this.queries.lockMachineMode(id, tx);
      if (current === null) throw new AppError('NOT_FOUND', 'mch.machineNotFound');
      if (current.operatingMode === 'TEST') throw new AppError('MACHINE_BUSY', 'mch.testExitFirst');
      if (requested === 'NORMAL') {
        // FR-SLT-59: máy đã báo gỡ không bao giờ bán lại.
        if (current.decommissionedAt !== null) {
          throw new AppError('MACHINE_DECOMMISSIONED', 'common.machineDecommissioned');
        }
        // Máy còn DRAINING là chưa vào bảo trì: rút yêu cầu thì phiếu tự tạo cũng không còn việc.
        if (current.operatingMode === 'DRAINING')
          await this.tickets().cancelUnstarted(tx, actor, id);
        await this.assertCanRestore(tx, id);
      }
      // ADR-0050: máy đã báo gỡ không bán lại, nên không cần phiếu.
      const ticketId =
        requested === 'MAINTENANCE' && current.decommissionedAt === null
          ? await this.tickets().openForOperator(tx, actor, {
              machineId: id,
              reason,
              forced: false,
            })
          : null;

      // Yêu cầu MAINTENANCE đi qua DRAINING; máy đã MAINTENANCE (hoặc đang DRAINING) thì giữ nguyên.
      const changed = await this.queries.changeMode(
        id,
        (mode) =>
          requested !== 'MAINTENANCE'
            ? requested
            : mode === 'MAINTENANCE' || mode === 'DRAINING'
              ? mode
              : 'DRAINING',
        { reason, actorId: actor.userId, at: this.clock.now(), ticketId },
        tx,
      );
      if (changed === null) throw new AppError('NOT_FOUND', 'mch.machineNotFound');
      if (changed.before === changed.after) return changed;
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mch.machine.mode_changed',
          targetType: 'machine',
          targetId: id,
          // Tắt máy hoặc đưa vào bảo trì ảnh hưởng mọi thương hiệu có slot trên máy.
          severity: changed.after === 'NORMAL' ? 'INFO' : 'WARNING',
          before: { operatingMode: changed.before },
          after: { operatingMode: changed.after },
          metadata: {
            reason,
            force: false,
            ...(ticketId ? { maintenanceTicketId: ticketId } : {}),
          },
        },
        tx,
      );
      return changed;
    });

    // FR-MNT-05 AC3: máy đã rảnh thì sang MAINTENANCE ngay — DSP xét đúng một điều kiện "cạn việc"
    // (lệnh CUSTOMER, đơn chờ thanh toán, đơn chờ lượt) và gửi thông báo FR-MNT-07.
    if (change.after === 'DRAINING' && change.before !== 'DRAINING')
      await this.dsp.completeDraining();
    return this.machines.getMachine(id);
  }

  /**
   * MNT mở phiếu tại máy (ADR-0037 mục 1.1), trong `tx` của MNT. Máy NORMAL vào DRAINING để phục vụ nốt
   * khách đã trả tiền, và ghi nhớ phiếu này. Máy ở chế độ khác giữ nguyên: không phải phiếu này đưa máy
   * vào bảo trì nên PASS của nó không được tự mở bán.
   *
   * Gọi `completeDraining()` sau khi commit để máy rảnh sang MAINTENANCE ngay.
   */
  async enterForTicket(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    ticket: MaintenanceTicketRef,
  ): Promise<void> {
    const current = await this.queries.lockMachineMode(ticket.machineId, tx);
    if (current?.operatingMode !== 'NORMAL') return;
    await this.changeForTicket(tx, actor, ticket, 'DRAINING', {
      reason: translate(DEFAULT_LOCALE, 'mnt.modeReasonStarted', { ticket: ticket.ticketNumber }),
      ticketId: ticket.id,
    });
  }

  /** FR-MNT-05 AC3: cho máy DRAINING đã rảnh sang MAINTENANCE ngay, không đợi nhịp job. */
  async completeDraining(): Promise<void> {
    await this.dsp.completeDraining();
  }

  /** Khóa nhiều máy theo thứ tự UUID. Máy không tồn tại thì không có trong kết quả. */
  lockMachines(
    tx: Kysely<DB>,
    machineIds: readonly string[],
  ): Promise<{ id: string; displayName: string; decommissionedAt: Date | null }[]> {
    return this.queries.lockMachines(machineIds, tx);
  }

  /**
   * Báo gỡ máy (FR-SLT-59), trong `tx` của SLT đã khóa máy. Máy NORMAL vào DRAINING để phục vụ nốt khách đã
   * trả tiền; chế độ khác giữ nguyên. Không còn phiếu bảo trì nào được tự đưa máy về NORMAL.
   *
   * Gọi `completeDraining()` sau khi commit để máy rảnh sang MAINTENANCE ngay.
   */
  async decommission(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    machineId: string,
    input: {
      readonly reason: 'MACHINE_REMOVED' | 'LOCATION_CLOSED';
      readonly note: string;
      readonly at: Date;
    },
  ): Promise<void> {
    const changed = await this.queries.changeMode(
      machineId,
      (mode) => (mode === 'NORMAL' ? 'DRAINING' : mode),
      { reason: input.note, actorId: actor.userId, at: input.at, ticketId: null },
      tx,
    );
    await this.queries.markDecommissioned(machineId, input.reason, input.at, tx);
    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        action: 'mch.machine.decommissioned',
        targetType: 'machine',
        targetId: machineId,
        severity: 'HIGH',
        before: { operatingMode: changed?.before },
        after: { operatingMode: changed?.after, decommissionReason: input.reason },
        metadata: { note: input.note },
      },
      tx,
    );
  }

  /** Khóa dòng máy trước khi MNT khóa phiếu — mọi luồng khóa theo thứ tự máy → phiếu. */
  async lockMachine(
    tx: Kysely<DB>,
    machineId: string,
  ): Promise<{ readonly decommissionedAt: Date | null }> {
    const machine = await this.queries.lockMachineMode(machineId, tx);
    if (machine === null) throw new AppError('NOT_FOUND', 'mch.machineNotFound');
    if (machine.operatingMode === 'TEST') throw new AppError('MACHINE_BUSY', 'mch.testExitFirst');
    return machine;
  }

  /**
   * Phiếu vừa đạt PASS (ADR-0037 mục 1.1, ADR-0042), gọi trong `tx` của MNT SAU khi ghi PASS. Tự về
   * NORMAL khi máy vào bảo trì nhờ một phiếu, phiếu đó đã PASS (chính phiếu này hoặc trước đó), và máy
   * không còn phiếu nào chưa xong. Nhờ vậy phiếu chưa xong cuối cùng đạt PASS cũng mở bán lại. Máy vào
   * bảo trì bằng nút hay ép bảo trì cũng theo quy tắc này nhờ phiếu tự tạo (ADR-0050); chỉ khi lúc đó máy
   * đã có phiếu khác chưa xong thì Operations Staff tự chuyển.
   */
  async restoreAfterPass(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    ticket: MaintenanceTicketRef,
    options: { readonly periodic: boolean; readonly at: Date },
  ): Promise<void> {
    const current = await this.queries.lockMachineMode(ticket.machineId, tx);
    if (options.periodic) await this.queries.recordPeriodicDone(ticket.machineId, options.at, tx);
    const owner = current?.maintenanceTicketId;
    if (!owner) return;
    if (current.operatingMode !== 'MAINTENANCE' && current.operatingMode !== 'DRAINING') return;
    if (await this.queries.hasUnfinishedPostTest(ticket.machineId, tx)) return;
    if (owner !== ticket.id && !(await this.queries.isTicketPassed(owner, tx))) return;
    await this.changeForTicket(tx, actor, ticket, 'NORMAL', {
      reason: translate(DEFAULT_LOCALE, 'mnt.modeReasonPassed', { ticket: ticket.ticketNumber }),
      ticketId: null,
    });
  }

  private async changeForTicket(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    ticket: MaintenanceTicketRef,
    mode: 'DRAINING' | 'NORMAL',
    change: { readonly reason: string; readonly ticketId: string | null },
  ): Promise<void> {
    const changed = await this.queries.changeMode(
      ticket.machineId,
      () => mode,
      { ...change, actorId: actor.userId, at: this.clock.now() },
      tx,
    );
    if (changed === null) return;
    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        action: 'mch.machine.mode_changed',
        targetType: 'machine',
        targetId: ticket.machineId,
        severity: mode === 'NORMAL' ? 'INFO' : 'WARNING',
        before: { operatingMode: changed.before },
        after: { operatingMode: changed.after },
        metadata: { reason: change.reason, force: false, maintenanceTicketId: ticket.id },
      },
      tx,
    );
  }

  /** FR-MNT-12 (ADR-0037 mục 1.3). */
  private async assertCanRestore(tx: Kysely<DB>, id: string): Promise<void> {
    if (await this.queries.hasUnfinishedPostTest(id, tx)) {
      throw new AppError('MACHINE_IN_MAINTENANCE', 'mnt.postTestIncomplete');
    }
    if (await this.queries.lacksPassSinceMaintenance(id, tx)) {
      throw new AppError('MACHINE_IN_MAINTENANCE', 'mnt.postTestRequired');
    }
  }

  /** Xóa mềm máy (FR-MCH-11): chuyển DISABLED. */
  softDelete(actor: AuthenticatedUser, id: string, reason?: string): Promise<MachineDto> {
    return this.setMode(actor, id, { operatingMode: 'DISABLED', reason: reason ?? 'Xóa mềm máy' });
  }

  /** FR-MNT-17: chuyển MAINTENANCE ngay, không chờ phục vụ nốt. */
  private async forceMaintenance(
    actor: AuthenticatedUser,
    id: string,
    reason: string,
  ): Promise<MachineDto> {
    const failedOrders = await this.queries.transaction(async (tx) => {
      const { decommissionedAt } = await this.lockMachine(tx, id);
      const ticketId =
        decommissionedAt === null
          ? await this.tickets().openForOperator(tx, actor, { machineId: id, reason, forced: true })
          : null;
      const changed = await this.queries.changeMode(
        id,
        () => 'MAINTENANCE',
        { reason, actorId: actor.userId, at: this.clock.now(), ticketId },
        tx,
      );
      if (changed === null) throw new AppError('NOT_FOUND', 'mch.machineNotFound');

      const failed = await this.orders.failQueuedOrdersOnMachine(tx, id);
      const machine = await this.machines.getMachine(id);
      const now = this.clock.now();
      // FR-MNT-17 AC2: mỗi lần ép là một cảnh báo riêng — khóa chống trùng mang thời điểm ép.
      await this.alr.raiseAlert(
        {
          machineId: id,
          type: 'FORCED_MAINTENANCE',
          severity: 'HIGH',
          deduplicationKey: `forced-maintenance:${id}:${now.getTime()}`,
          title: translate(DEFAULT_LOCALE, 'mch.forcedMaintenanceAlertTitle', {
            machine: machine.displayName,
          }),
          description: reason,
          at: now,
        },
        tx,
      );
      const params = { machine: machine.displayName };
      for (const brandId of await this.queries.listBrandsOnMachine(id, tx)) {
        await this.alr.notifyBrandAdmins(
          tx,
          {
            brandId,
            type: 'MACHINE_MAINTENANCE',
            subject: translate(DEFAULT_LOCALE, 'dsp.maintenanceSubject', params),
            content: translate(DEFAULT_LOCALE, 'dsp.maintenanceContent', params),
            referenceId: id,
            at: now,
          },
          ['IN_APP'],
        );
      }
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'mch.machine.mode_changed',
          targetType: 'machine',
          targetId: id,
          severity: 'HIGH',
          before: { operatingMode: changed.before },
          after: { operatingMode: 'MAINTENANCE' },
          metadata: {
            reason,
            force: true,
            failedQueuedOrders: failed,
            ...(ticketId ? { maintenanceTicketId: ticketId } : {}),
          },
        },
        tx,
      );
      return failed;
    });

    // Máy đã MAINTENANCE và ORD khóa dòng máy khi tạo đơn, nên không còn đơn mới chen vào.
    const cancelled = await this.orders.cancelUnpaidOrdersOnMachine(id, actor.userId);
    this.logger.warn(
      `Máy ${id} bị ép bảo trì: ${failedOrders} đơn chờ lượt FAILED, ${cancelled} đơn chờ thanh toán đã hủy`,
    );
    return this.machines.getMachine(id);
  }
}
