/**
 * Bù ngày thuê khi máy ngừng bán quá `OUTAGE_COMPENSATION_MIN_HOURS` (FR-SLT-57, 58, ADR-0037 mục 5).
 *
 *   job syncOutages ─▶ dựng lại từ lịch sử máy, ghi lần ngừng PENDING, ghi lúc kết thúc khi bán lại
 *   Super Admin approve (xác thực lại) ─tx─▶ khóa máy → hóa đơn theo UUID → cộng ngày → APPROVED
 *   Super Admin reject kèm lý do ─▶ REJECTED
 *
 * Mỗi lần ngừng chỉ quyết định một lần, và chỉ khi đã kết thúc. Trong lúc chờ, job thanh lý bỏ qua hóa đơn
 * có thể được bù (FR-EXP-14).
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { AppError, invalidField, notFoundFor } from '../../shared/errors/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MachineModeService } from '../mch/index.js';
import { compensatedDays, outageSegments, type OutageSegment } from './outage-timeline.js';
import {
  OutageQueries,
  type OutageFilter,
  type OutageRecord,
  type TrackedMachine,
} from './outage.queries.js';

type MachineOutage = Schema<'MachineOutage'>;
type MachineOutageDetail = Schema<'MachineOutageDetail'>;

const HOUR_MS = 60 * 60 * 1000;

@Injectable()
export class OutageService {
  private readonly logger = new Logger('SLT/outage');

  constructor(
    @Inject(OutageQueries) private readonly queries: OutageQueries,
    @Inject(MachineModeService) private readonly machines: MachineModeService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  // -----------------------------------------------------------------------------------
  // Job (FR-SLT-57)
  // -----------------------------------------------------------------------------------

  /**
   * Ghi các lần ngừng vừa quá ngưỡng và lúc kết thúc của lần đang mở. Dựng lại từ lịch sử nên job chạy
   * trễ hay chạy song song vẫn cho cùng kết quả. Lỗi ở một máy không chặn máy khác.
   *
   * @returns số lần ngừng được ghi hoặc cập nhật
   */
  async syncOutages(): Promise<number> {
    const now = this.clock.now();
    let saved = 0;
    for (const machine of await this.queries.trackedMachines()) {
      try {
        if ((await this.detect(machine, now, this.db)).length === 0) continue;
        // Có gì để ghi thì mới khóa máy, rồi dựng lại: máy có thể vừa bị gỡ hoặc job khác vừa ghi.
        saved += await this.db.transaction().execute(async (tx) => {
          await this.machines.lockMachine(tx, machine.id);
          return this.syncMachine(tx, machine.id, now);
        });
      } catch (err) {
        this.logger.error(`Lỗi dựng lần ngừng bán của máy ${machine.id}: ${String(err)}`);
      }
    }
    return saved;
  }

  /** Dựng và ghi lần ngừng của một máy. Gọi khi đã khóa máy. */
  private async syncMachine(tx: Kysely<DB>, machineId: string, now: Date): Promise<number> {
    const [machine] = await this.queries.trackedMachines(machineId, tx);
    if (!machine) return 0;
    let saved = 0;
    for (const segment of await this.detect(machine, now, tx)) {
      if (await this.queries.saveOutage(machineId, segment, tx)) saved++;
    }
    return saved;
  }

  /** Các lần ngừng phải ghi: dài hơn ngưỡng, hoặc chính là lần đang mở vừa kết thúc. */
  private async detect(
    machine: TrackedMachine,
    now: Date,
    executor: Kysely<DB>,
  ): Promise<OutageSegment[]> {
    const [initial, changes, inspections] = await Promise.all([
      this.queries.stateAt(machine.id, machine.from, executor),
      this.queries.stateChanges(machine.id, machine.from, executor),
      this.queries.inspections(machine.id, machine.from, executor),
    ]);
    const minMs = this.config.constraint('OUTAGE_COMPENSATION_MIN_HOURS') * HOUR_MS;
    return outageSegments({
      from: machine.from,
      initial,
      changes,
      inspections,
      until: now,
      startsWithOutage: machine.hasOngoing,
    }).filter((segment) => {
      const isOngoing =
        machine.hasOngoing && segment.startedAt.getTime() === machine.from.getTime();
      if (isOngoing) return segment.endedAt !== null;
      return (segment.endedAt ?? now).getTime() - segment.startedAt.getTime() > minMs;
    });
  }

  // -----------------------------------------------------------------------------------
  // Super Admin xem và quyết định (FR-SLT-58)
  // -----------------------------------------------------------------------------------

  async list(
    actor: AuthenticatedUser,
    filter: OutageFilter,
  ): Promise<{ items: MachineOutage[]; total: number }> {
    assertSuperAdmin(actor);
    const { items, total } = await this.queries.list(filter);
    return { items: items.map(toOutageDto), total };
  }

  /** Lần chưa quyết: số ngày bù dự kiến. Lần đã duyệt: số ngày đã cộng. */
  async get(actor: AuthenticatedUser, id: string): Promise<MachineOutageDetail> {
    assertSuperAdmin(actor);
    const outage = await this.queries.find(id);
    if (!outage) throw notFoundFor(actor);
    const [causes, rentals] = await Promise.all([
      this.queries.causes(id),
      outage.status === 'PENDING'
        ? this.targets(id, this.clock.now(), this.db).then((t) => this.queries.previewRentals(t))
        : this.queries.approvedRentals(id),
    ]);
    return {
      ...toOutageDto(outage),
      causes: causes.map((c) => ({ ...c, occurredAt: c.occurredAt.toISOString() })),
      rentals: rentals.map((r) => ({
        ...r,
        previousEndsAt: r.previousEndsAt.toISOString(),
        newEndsAt: r.newEndsAt.toISOString(),
      })),
    };
  }

  /** Đồng ý: cộng ngày cho mọi hóa đơn được xét. Xác thực lại ở controller. */
  async approve(
    actor: AuthenticatedUser,
    id: string,
    note: string | null,
  ): Promise<MachineOutageDetail> {
    await this.decide(actor, id, 'APPROVED', note);
    return this.get(actor, id);
  }

  async reject(actor: AuthenticatedUser, id: string, reason: string): Promise<MachineOutageDetail> {
    await this.decide(actor, id, 'REJECTED', reason);
    return this.get(actor, id);
  }

  private async decide(
    actor: AuthenticatedUser,
    id: string,
    status: 'APPROVED' | 'REJECTED',
    note: string | null,
  ): Promise<void> {
    assertSuperAdmin(actor);
    const outage = await this.queries.find(id);
    if (!outage) throw notFoundFor(actor);
    await this.db.transaction().execute(async (tx) => {
      await this.machines.lockMachine(tx, outage.machineId);
      await this.decideLocked(tx, actor, outage, status, note);
    });
  }

  /**
   * Báo gỡ máy (FR-SLT-59): chốt lần ngừng đang dở bằng lúc báo gỡ rồi duyệt hoặc từ chối ngay, vì máy
   * không bán lại nữa nên lần này không tự kết thúc. Gọi khi đã khóa máy, trước khi chụp số ngày còn lại.
   */
  async settleForRemoval(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    machineId: string,
    decision: { readonly approve: boolean | undefined; readonly note: string },
    now: Date,
  ): Promise<void> {
    await this.syncMachine(tx, machineId, now);
    const pending = await this.queries.pendingOutages(machineId, tx);
    if (pending.some((o) => o.endedAt !== null)) {
      throw new AppError('MACHINE_BUSY', 'slt.decommissionOutagePending');
    }
    const ongoing = pending[0];
    if (!ongoing) {
      if (decision.approve !== undefined) {
        throw invalidField('approveOngoingOutage', 'slt.noOngoingOutage');
      }
      return;
    }
    if (decision.approve === undefined) {
      throw invalidField('approveOngoingOutage', 'slt.ongoingOutageDecisionRequired');
    }
    await this.queries.closeOutage(ongoing.id, now, tx);
    const outage = (await this.queries.find(ongoing.id, tx))!;
    await this.decideLocked(
      tx,
      actor,
      outage,
      decision.approve ? 'APPROVED' : 'REJECTED',
      decision.note,
    );
  }

  /** Quyết định một lần ngừng đã kết thúc. Gọi khi đã khóa máy. */
  private async decideLocked(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    outage: Pick<OutageRecord, 'id' | 'machineId' | 'machineDisplayName'>,
    status: 'APPROVED' | 'REJECTED',
    note: string | null,
  ): Promise<void> {
    const locked = await this.queries.lockOutage(outage.id, tx);
    if (locked?.status !== 'PENDING') {
      throw new AppError('OUTAGE_ALREADY_DECIDED', 'slt.outageAlreadyDecided');
    }
    if (locked.endedAt === null) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.outageNotEnded');
    }
    const at = this.clock.now();
    if (status === 'APPROVED') await this.extendRentals(tx, outage, at);
    await this.queries.decide(outage.id, { status, by: actor.userId, at, note }, tx);
    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        action: status === 'APPROVED' ? 'slt.outage.approved' : 'slt.outage.rejected',
        targetType: 'machine_outage',
        targetId: outage.id,
        severity: 'WARNING',
        before: { status: 'PENDING' },
        after: { status, note },
        metadata: { machineId: outage.machineId },
      },
      tx,
    );
  }

  private async extendRentals(
    tx: Kysely<DB>,
    outage: Pick<OutageRecord, 'id' | 'machineId' | 'machineDisplayName'>,
    now: Date,
  ): Promise<void> {
    await this.queries.lockMachineRentals(outage.machineId, tx);
    const expiringDays = this.config.constraint('RENTAL_EXPIRING_DAYS');
    const linesByBrand = new Map<string, string[]>();
    for (const { rentalId, days } of await this.targets(outage.id, now, tx)) {
      const extended = await this.queries.extendRental(
        { outageId: outage.id, rentalId, days, expiringDays, now },
        tx,
      );
      await this.audit.log(
        {
          actorType: 'SYSTEM',
          brandId: extended.brandId,
          action: 'slt.rental.extended',
          targetType: 'SlotRental',
          targetId: rentalId,
          after: { endsAt: extended.newEndsAt.toISOString() },
          metadata: { outageId: outage.id, days },
        },
        tx,
      );
      const line = translate(DEFAULT_LOCALE, 'slt.outageCompensatedLine', {
        invoiceNumber: extended.invoiceNumber ?? rentalId,
        days,
        endsAt: extended.newEndsAt.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      });
      linesByBrand.set(extended.brandId, [...(linesByBrand.get(extended.brandId) ?? []), line]);
    }
    for (const [brandId, lines] of linesByBrand) {
      const params = { machine: outage.machineDisplayName, rentals: lines.join('; ') };
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId,
          type: 'RENTAL_EXTENDED',
          subject: translate(DEFAULT_LOCALE, 'slt.outageCompensatedSubject', params),
          content: translate(DEFAULT_LOCALE, 'slt.outageCompensatedContent', params),
          referenceId: outage.id,
          at: now,
        },
        ['IN_APP'],
      );
    }
  }

  private async targets(
    outageId: string,
    now: Date,
    executor: Kysely<DB>,
  ): Promise<{ rentalId: string; days: number }[]> {
    const minHours = this.config.constraint('OUTAGE_COMPENSATION_MIN_HOURS');
    return (await this.queries.overlappingRentals(outageId, now, executor))
      .map((r) => ({ rentalId: r.rentalId, days: compensatedDays(r.seconds * 1000, minHours) }))
      .filter((r) => r.days > 0);
  }
}

function assertSuperAdmin(actor: AuthenticatedUser): void {
  if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
    throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
  }
}

function toOutageDto(o: OutageRecord): MachineOutage {
  return {
    id: o.id,
    machineId: o.machineId,
    machineDisplayName: o.machineDisplayName,
    locationName: o.locationName,
    startedAt: o.startedAt.toISOString(),
    endedAt: o.endedAt?.toISOString() ?? null,
    status: o.status,
    decidedByName: o.decidedByName,
    decidedAt: o.decidedAt?.toISOString() ?? null,
    decisionNote: o.decisionNote,
    createdAt: o.createdAt.toISOString(),
  };
}
