/**
 * Gỡ máy giữa kỳ thuê (FR-SLT-59 ÷ 61, ADR-0037 mục 6).
 *
 *   Super Admin decommission (xác thực lại) ─tx─▶ khóa máy → quyết lần ngừng bán đang dở → chụp số ngày và
 *                                                 số tiền còn lại → PENDING cho từng hóa đơn
 *   Brand Admin choose RELOCATE ─▶ RELOCATED ─▶ lắp chai đầu tiên (hoặc quá hạn chờ) ─▶ resumed_at
 *   Brand Admin choose REFUND, hoặc job khi quá hạn ─▶ TERMINATED + REFUND_PENDING (0 đồng: REFUNDED)
 *   Super Admin refund (xác thực lại) ─▶ REFUNDED kèm mã giao dịch
 *
 * Thứ tự khóa: máy → thương hiệu → slot → hóa đơn theo UUID → bản ghi chuyển slot. Job và thao tác chọn
 * cùng khóa bản ghi nên chỉ một bên thắng.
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
import { formatAmount, formatVnDateTime } from '../../shared/format/index.js';
import { assertBrandNotHeld, type BrandScope } from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MachineModeService, MchService, type MachineDto } from '../mch/index.js';
import { OutageQueries } from './outage.queries.js';
import { OutageService } from './outage.service.js';
import { remainingOf } from './relocation-value.js';
import {
  RelocationQueries,
  type AffectedRental,
  type RelocationFilter,
  type RelocationRecord,
} from './relocation.queries.js';
import { SltQueries, isSlotHoldConflict } from './slt.queries.js';

type RentalRelocation = Schema<'RentalRelocation'>;
type RentalRelocationDetail = Schema<'RentalRelocationDetail'>;
export type DecommissionInput = Schema<'MachineDecommission'>;
export type RelocationChoiceInput = Schema<'RentalRelocationChoice'>;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Mã ghi khi không có tiền phải hoàn. */
const NET_ZERO_REFERENCE = 'NET_ZERO';
const INVENTORY_MANAGE = 'inventory.manage';

@Injectable()
export class RelocationService {
  private readonly logger = new Logger('SLT/relocation');

  constructor(
    @Inject(RelocationQueries) private readonly queries: RelocationQueries,
    @Inject(OutageQueries) private readonly outageQueries: OutageQueries,
    @Inject(OutageService) private readonly outages: OutageService,
    @Inject(SltQueries) private readonly rentals: SltQueries,
    @Inject(MachineModeService) private readonly machineModes: MachineModeService,
    @Inject(MchService) private readonly machines: MchService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  // -----------------------------------------------------------------------------------
  // Báo gỡ máy (FR-SLT-59)
  // -----------------------------------------------------------------------------------

  /** Xác thực lại kiểm ở controller. Không có thao tác hủy quyết định gỡ. */
  async decommission(
    actor: AuthenticatedUser,
    machineId: string,
    input: DecommissionInput,
  ): Promise<MachineDto> {
    assertSuperAdmin(actor);
    await this.db.transaction().execute(async (tx) => {
      const [machine] = await this.machineModes.lockMachines(tx, [machineId]);
      if (!machine) throw notFoundFor(actor);
      if (machine.decommissionedAt !== null) {
        throw new AppError('MACHINE_DECOMMISSIONED', 'common.machineDecommissioned');
      }
      if (await this.queries.hasOpenWork(machineId, tx)) {
        throw new AppError('MACHINE_BUSY', 'slt.decommissionBusy');
      }
      await this.queries.lockMachineBrands(machineId, tx);
      const now = this.clock.now();
      // Cộng ngày bù (nếu đồng ý) trước khi chụp số ngày còn lại.
      await this.outages.settleForRemoval(
        tx,
        actor,
        machineId,
        { approve: input.approveOngoingOutage, note: input.note },
        now,
      );
      await this.outageQueries.lockMachineRentals(machineId, tx);
      const affected = await this.queries.affectedRentals(machineId, tx);
      await this.machineModes.decommission(tx, actor, machineId, {
        reason: input.reason,
        note: input.note,
        at: now,
      });
      await this.createRelocations(tx, actor, machineId, machine.displayName, affected, now);
    });
    await this.machineModes.completeDraining();
    return this.machines.getMachine(machineId);
  }

  private async createRelocations(
    tx: Kysely<DB>,
    actor: AuthenticatedUser,
    machineId: string,
    machineName: string,
    affected: readonly AffectedRental[],
    now: Date,
  ): Promise<void> {
    const respondBy = new Date(
      now.getTime() + this.config.constraint('RELOCATION_RESPONSE_DAYS') * DAY_MS,
    );
    const invoicesByBrand = new Map<string, string[]>();
    for (const rental of affected) {
      // Phí của các khoảng đã bắt đầu; từ lúc này hóa đơn không phát sinh thêm.
      if (rental.status === 'GRACE') {
        await this.rentals.recordDueGraceFees({ rentalId: rental.id }, now, tx);
      }
      if (rental.waitingRelocationId !== null) {
        await this.queries.supersede(rental.waitingRelocationId, now, tx);
      }
      const remaining = remainingOf(rental, now);
      const id = await this.queries.insert(
        {
          rental,
          machineId,
          notifiedAt: now,
          notifiedBy: actor.userId,
          respondBy,
          remainingDays: remaining.days,
          remainingValue: remaining.value,
        },
        tx,
      );
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: rental.brandId,
          action: 'slt.relocation.created',
          targetType: 'rental_relocation',
          targetId: id,
          severity: 'WARNING',
          after: { status: 'PENDING', remainingDays: remaining.days, value: remaining.value },
          metadata: { machineId, slotRentalId: rental.id },
        },
        tx,
      );
      invoicesByBrand.set(rental.brandId, [
        ...(invoicesByBrand.get(rental.brandId) ?? []),
        rental.invoiceNumber ?? rental.id,
      ]);
    }
    for (const [brandId, invoices] of invoicesByBrand) {
      const params = {
        machine: machineName,
        invoices: invoices.join(', '),
        respondBy: formatVnDateTime(respondBy),
      };
      await this.alr.notifyBrandAdmins(tx, {
        brandId,
        type: 'MACHINE_DECOMMISSIONED',
        subject: translate(DEFAULT_LOCALE, 'slt.machineDecommissionedSubject', params),
        content: translate(DEFAULT_LOCALE, 'slt.machineDecommissionedContent', params),
        referenceId: machineId,
        at: now,
      });
    }
  }

  // -----------------------------------------------------------------------------------
  // Xem
  // -----------------------------------------------------------------------------------

  async list(
    actor: AuthenticatedUser,
    scope: BrandScope,
    filter: RelocationFilter,
  ): Promise<{ items: RentalRelocation[]; total: number }> {
    if (scope.kind !== 'BRAND') assertSuperAdmin(actor);
    const { items, total } = await this.queries.list(scope, filter);
    return { items: items.map(toDto), total };
  }

  async get(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<RentalRelocationDetail> {
    if (scope.kind !== 'BRAND') assertSuperAdmin(actor);
    const relocation = await this.queries.find(scope, id);
    if (!relocation) throw notFoundFor(actor);
    return {
      ...toDto(relocation),
      candidateSlots: canRelocate(relocation) ? await this.queries.candidateSlots(relocation) : [],
    };
  }

  // -----------------------------------------------------------------------------------
  // Thương hiệu chọn (FR-SLT-60)
  // -----------------------------------------------------------------------------------

  async choose(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    input: RelocationChoiceInput,
  ): Promise<RentalRelocationDetail> {
    // Lựa chọn là của thương hiệu — tài khoản nền tảng không chọn thay.
    if (scope.kind !== 'BRAND') throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    const relocation = await this.queries.find(scope, id);
    if (!relocation) throw notFoundFor(actor);
    if (input.choice === 'RELOCATE') {
      if (!input.toSlotId) throw invalidField('toSlotId', 'validation.required');
      await this.relocate(actor, relocation, input.toSlotId);
    } else {
      const { returnMethod } = input;
      if (!returnMethod) throw invalidField('returnMethod', 'validation.required');
      const shippingAddress = input.shippingAddress?.trim() || null;
      if (returnMethod === 'SHIP_TO_BRAND' && !shippingAddress) {
        throw invalidField('shippingAddress', 'validation.required');
      }
      await this.db.transaction().execute((tx) =>
        this.refundRental(tx, relocation, {
          returnMethod,
          shippingAddress: returnMethod === 'SHIP_TO_BRAND' ? shippingAddress : null,
          by: actor.userId,
        }),
      );
    }
    return this.get(actor, scope, id);
  }

  private async relocate(
    actor: AuthenticatedUser,
    relocation: RelocationRecord,
    toSlotId: string,
  ): Promise<void> {
    const toMachineId = await this.queries.machineOfSlot(toSlotId);
    if (!toMachineId) throw invalidField('toSlotId', 'mch.slotNotFound');
    try {
      await this.db.transaction().execute(async (tx) => {
        await this.machineModes.lockMachines(tx, [relocation.machineId, toMachineId]);
        const held = await this.queries.isBrandHeld(relocation.brandId, tx);
        const target = await this.queries.lockTargetSlot(relocation.fromSlotId, toSlotId, tx);
        const locked = await this.queries.lockForDecision(relocation, tx);
        const now = this.clock.now();
        assertOpen(locked, now, held);
        if (!canRelocate(locked)) {
          throw new AppError('SLOT_SWAP_NOT_ALLOWED', 'slt.relocationNotAllowed');
        }
        if (!target || target.machineId === locked.machineId || target.status === 'DISABLED') {
          throw new AppError('SLOT_SWAP_NOT_ALLOWED', 'slt.relocationSlotNotAllowed');
        }
        if (!target.machineInService) {
          throw new AppError('SLOT_SWAP_NOT_ALLOWED', 'slt.relocationSlotNotAllowed');
        }
        if (Number(target.monthlyRentPrice) !== Number(locked.monthlyRentPrice)) {
          throw new AppError('SLOT_SWAP_NOT_ALLOWED', 'slt.slotSwapDifferentPrice');
        }
        if (target.isRented || target.hasBottle) {
          throw new AppError('SLOT_OCCUPIED', 'slt.slotOccupied');
        }
        await this.queries.moveRental(
          {
            rentalId: locked.slotRentalId,
            toSlotId,
            at: now,
            stockingDays: this.config.constraint('RENTAL_MAX_STOCKING_DAYS'),
            remainingDays: locked.remainingDays,
            expiringDays: this.config.constraint('RENTAL_EXPIRING_DAYS'),
          },
          tx,
        );
        await this.queries.markRelocated(locked.id, { toSlotId, by: actor.userId, at: now }, tx);
        await this.logDecision(tx, locked, { status: 'RELOCATED', toSlotId }, actor.userId, now);
      });
    } catch (error) {
      // Phiên thuê mới giữ đúng slot này cùng lúc: ràng buộc chống chồng kỳ chặn bên tới sau.
      if (isSlotHoldConflict(error)) throw new AppError('SLOT_OCCUPIED', 'slt.slotOccupied');
      throw error;
    }
  }

  /** Kết thúc hóa đơn để hoàn tiền. `by = null` là hệ thống tự chọn vì quá hạn trả lời. */
  private async refundRental(
    tx: Kysely<DB>,
    relocation: RelocationRecord,
    choice: {
      readonly returnMethod: 'WAREHOUSE_PICKUP' | 'SHIP_TO_BRAND';
      readonly shippingAddress: string | null;
      readonly by: string | null;
    },
  ): Promise<boolean> {
    const held = await this.queries.isBrandHeld(relocation.brandId, tx);
    const locked = await this.queries.lockForDecision(relocation, tx);
    const now = this.clock.now();
    if (choice.by === null) {
      // Thương hiệu vừa chọn, vừa bị giữ hoặc vừa được dời hạn thì job bỏ qua.
      if (locked.status !== 'PENDING' || held || locked.respondBy > now) return false;
    } else {
      assertOpen(locked, now, held);
    }
    const isZero = Number(locked.remainingValue) === 0;
    await this.queries.terminateForRefund(
      locked,
      {
        returnMethod: choice.returnMethod,
        shippingAddress: choice.shippingAddress,
        by: choice.by,
        at: now,
        reason: translate(DEFAULT_LOCALE, 'slt.terminatedByDecommission', {
          machine: locked.machineDisplayName,
        }),
        zeroReference: isZero ? NET_ZERO_REFERENCE : null,
      },
      tx,
    );
    await this.logDecision(
      tx,
      locked,
      { status: isZero ? 'REFUNDED' : 'REFUND_PENDING', returnMethod: choice.returnMethod },
      choice.by,
      now,
    );
    if (choice.by === null) {
      const params = {
        invoiceNumber: locked.invoiceNumber ?? locked.slotRentalId,
        machine: locked.machineDisplayName,
      };
      await this.alr.notifyBrandAdmins(tx, {
        brandId: locked.brandId,
        type: 'RELOCATION_AUTO_REFUND',
        subject: translate(DEFAULT_LOCALE, 'slt.relocationAutoRefundSubject', params),
        content: translate(DEFAULT_LOCALE, 'slt.relocationAutoRefundContent', params),
        referenceId: locked.id,
        at: now,
      });
    }
    return true;
  }

  /** Ghi nhật ký và báo người phụ trách kho (Super Admin cũng có quyền này) để tháo chai cũ. */
  private async logDecision(
    tx: Kysely<DB>,
    relocation: RelocationRecord,
    after: Record<string, unknown> & { readonly status: string },
    by: string | null,
    at: Date,
  ): Promise<void> {
    await this.audit.log(
      {
        actorType: by === null ? 'SYSTEM' : 'USER',
        ...(by === null ? {} : { actorId: by }),
        brandId: relocation.brandId,
        action: 'slt.relocation.decided',
        targetType: 'rental_relocation',
        targetId: relocation.id,
        severity: 'WARNING',
        before: { status: 'PENDING' },
        after,
        metadata: { machineId: relocation.machineId, slotRentalId: relocation.slotRentalId },
      },
      tx,
    );
    const params = {
      brand: relocation.brandName,
      machine: relocation.machineDisplayName,
      slot: relocation.fromSlotNumber,
      rentalId: relocation.slotRentalId,
    };
    const key =
      after.status === 'RELOCATED' ? 'slt.relocationMovedContent' : 'slt.relocationRefundContent';
    await this.alr.notifyPermissionHolders(
      tx,
      {
        brandId: relocation.brandId,
        type: 'RELOCATION_DECIDED',
        subject: translate(DEFAULT_LOCALE, 'slt.relocationDecidedSubject', params),
        content: translate(DEFAULT_LOCALE, key, params),
        referenceId: relocation.id,
        at,
      },
      INVENTORY_MANAGE,
      { machineId: relocation.machineId },
    );
  }

  // -----------------------------------------------------------------------------------
  // Job
  // -----------------------------------------------------------------------------------

  /** Quá `respond_by` mà chưa chọn: hệ thống chọn hoàn tiền, nhận hàng tại kho. */
  async refundOverdueChoices(batchSize = 100): Promise<number> {
    let count = 0;
    for (const relocation of await this.queries.findOverdue(this.clock.now(), batchSize)) {
      try {
        const refunded = await this.db.transaction().execute((tx) =>
          this.refundRental(tx, relocation, {
            returnMethod: 'WAREHOUSE_PICKUP',
            shippingAddress: null,
            by: null,
          }),
        );
        if (refunded) count++;
      } catch (err) {
        this.logger.error(`Lỗi tự chọn hoàn tiền cho ${relocation.id}: ${String(err)}`);
      }
    }
    return count;
  }

  /** Chuyển slot quá `RENTAL_MAX_STOCKING_DAYS` mà chưa lắp chai: kỳ thuê chạy tiếp. */
  async resumeOverdueRentals(batchSize = 100): Promise<number> {
    const now = this.clock.now();
    const stockingMs = this.config.constraint('RENTAL_MAX_STOCKING_DAYS') * DAY_MS;
    const cutoff = new Date(now.getTime() - stockingMs);
    let count = 0;
    for (const rentalId of await this.queries.findOverdueWaiting(cutoff, batchSize)) {
      try {
        const resumed = await this.db.transaction().execute(async (tx) => {
          const rental = await this.rentals.lockRentalForActivation(rentalId, tx);
          if (!rental || !['ACTIVE', 'EXPIRING'].includes(rental.status)) return false;
          const waiting = await this.queries.lockWaiting(rentalId, tx);
          if (!waiting || waiting.decidedAt > cutoff) return false;
          await this.resumeRental(
            tx,
            { id: rentalId, brandId: rental.brand_id, invoiceNumber: rental.invoice_number },
            waiting,
            now,
          );
          return true;
        });
        if (resumed) count++;
      } catch (err) {
        this.logger.error(`Lỗi chạy tiếp kỳ thuê ${rentalId}: ${String(err)}`);
      }
    }
    return count;
  }

  /**
   * Gọi khi lắp chai vào slot của hóa đơn đã khóa, đã bắt đầu. Chai đầu tiên ở slot mới thì kỳ thuê chạy
   * tiếp; các lần lắp sau không đổi gì.
   *
   * @returns có phải lần chạy tiếp không
   */
  async resumeOnInstall(
    tx: Kysely<DB>,
    rental: {
      readonly id: string;
      readonly brandId: string;
      readonly invoiceNumber: string | null;
    },
    at: Date,
  ): Promise<boolean> {
    const waiting = await this.queries.lockWaiting(rental.id, tx);
    if (!waiting) return false;
    await this.resumeRental(tx, rental, waiting, at);
    return true;
  }

  /** Hóa đơn chưa bắt đầu vừa được kích hoạt ở slot mới: ghi lúc kỳ thuê bắt đầu chạy. */
  async markStarted(tx: Kysely<DB>, rentalId: string, at: Date): Promise<void> {
    const waiting = await this.queries.lockWaiting(rentalId, tx);
    if (waiting) await this.queries.markResumed(waiting.id, at, tx);
  }

  private async resumeRental(
    tx: Kysely<DB>,
    rental: {
      readonly id: string;
      readonly brandId: string;
      readonly invoiceNumber: string | null;
    },
    waiting: { readonly id: string; readonly remainingDays: number },
    at: Date,
  ): Promise<void> {
    const endsAt = await this.queries.resume(
      {
        relocationId: waiting.id,
        rentalId: rental.id,
        remainingDays: waiting.remainingDays,
        expiringDays: this.config.constraint('RENTAL_EXPIRING_DAYS'),
        at,
      },
      tx,
    );
    await this.audit.log(
      {
        actorType: 'SYSTEM',
        brandId: rental.brandId,
        action: 'slt.relocation.resumed',
        targetType: 'rental_relocation',
        targetId: waiting.id,
        after: { resumedAt: at.toISOString(), endsAt: endsAt.toISOString() },
        metadata: { slotRentalId: rental.id },
      },
      tx,
    );
    const params = {
      invoiceNumber: rental.invoiceNumber ?? rental.id,
      endsAt: formatVnDateTime(endsAt),
    };
    await this.alr.notifyBrandAdmins(
      tx,
      {
        brandId: rental.brandId,
        type: 'RELOCATION_RESUMED',
        subject: translate(DEFAULT_LOCALE, 'slt.relocationResumedSubject', params),
        content: translate(DEFAULT_LOCALE, 'slt.relocationResumedContent', params),
        referenceId: waiting.id,
        at,
      },
      ['IN_APP'],
    );
  }

  // -----------------------------------------------------------------------------------
  // Hoàn tiền (FR-SLT-61)
  // -----------------------------------------------------------------------------------

  /** Super Admin ghi mã giao dịch sau khi chuyển khoản ngoài hệ thống. Xác thực lại ở controller. */
  async refund(
    actor: AuthenticatedUser,
    id: string,
    refundReference: string,
  ): Promise<RentalRelocationDetail> {
    assertSuperAdmin(actor);
    const scope: BrandScope = { kind: 'UNRESTRICTED' };
    const relocation = await this.queries.find(scope, id);
    if (!relocation) throw notFoundFor(actor);
    await this.db.transaction().execute(async (tx) => {
      await assertBrandNotHeld(relocation.brandId, tx);
      const locked = (await this.queries.lockRelocation(id, tx))!;
      if (locked.status === 'REFUNDED') {
        throw new AppError('RELOCATION_ALREADY_DECIDED', 'slt.relocationAlreadyRefunded');
      }
      if (locked.status !== 'REFUND_PENDING') {
        throw new AppError('RENTAL_NOT_ACTIVE', 'slt.relocationNotRefundable');
      }
      if (!(await this.queries.canReceiveMoney(locked.brandId, tx))) {
        throw new AppError('BRAND_NOT_VERIFIED', 'rev.brandNotVerified');
      }
      const at = this.clock.now();
      await this.queries.markRefunded(id, { reference: refundReference, by: actor.userId, at }, tx);
      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: locked.brandId,
          action: 'slt.relocation.refunded',
          targetType: 'rental_relocation',
          targetId: id,
          severity: 'HIGH',
          before: { status: 'REFUND_PENDING' },
          after: { status: 'REFUNDED', refundReference },
          metadata: { slotRentalId: locked.slotRentalId, amount: locked.remainingValue },
        },
        tx,
      );
      const params = {
        invoiceNumber: locked.invoiceNumber ?? locked.slotRentalId,
        amount: formatAmount(locked.remainingValue),
        currency: locked.currency,
      };
      await this.alr.notifyBrandAdmins(tx, {
        brandId: locked.brandId,
        type: 'RELOCATION_REFUNDED',
        subject: translate(DEFAULT_LOCALE, 'slt.relocationRefundedSubject', params),
        content: translate(DEFAULT_LOCALE, 'slt.relocationRefundedContent', params),
        referenceId: id,
        at,
      });
    });
    return this.get(actor, scope, id);
  }
}

function assertSuperAdmin(actor: AuthenticatedUser): void {
  if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
    throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
  }
}

/** Còn chọn được: chưa quyết, và chưa quá hạn (thương hiệu đang bị giữ thì hạn tạm dừng). */
function assertOpen(relocation: RelocationRecord, now: Date, held: boolean): void {
  if (relocation.status !== 'PENDING' || (!held && relocation.respondBy <= now)) {
    throw new AppError('RELOCATION_ALREADY_DECIDED', 'slt.relocationAlreadyDecided');
  }
}

/** Hóa đơn đang ân hạn hoặc đã hết ngày thuê chỉ còn lựa chọn hoàn tiền. */
function canRelocate(relocation: RelocationRecord): boolean {
  return (
    relocation.status === 'PENDING' &&
    relocation.rentalStatus !== 'GRACE' &&
    relocation.remainingDays > 0 &&
    relocation.monthlyRentPrice !== null
  );
}

function toDto(r: RelocationRecord): RentalRelocation {
  return {
    id: r.id,
    slotRentalId: r.slotRentalId,
    invoiceNumber: r.invoiceNumber,
    brandId: r.brandId,
    brandName: r.brandName,
    machineId: r.machineId,
    machineDisplayName: r.machineDisplayName,
    locationName: r.locationName,
    decommissionReason: r.decommissionReason,
    fromSlotNumber: r.fromSlotNumber,
    status: r.status,
    canRelocate: canRelocate(r),
    notifiedAt: r.notifiedAt.toISOString(),
    respondBy: r.respondBy.toISOString(),
    remainingDays: r.remainingDays,
    remainingValue: r.remainingValue,
    currency: r.currency as RentalRelocation['currency'],
    toSlotId: r.toSlotId,
    toSlotNumber: r.toSlotNumber,
    toMachineDisplayName: r.toMachineDisplayName,
    returnMethod: r.returnMethod,
    shippingAddress: r.shippingAddress,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    autoDecided: r.decidedAt !== null && r.decidedBy === null,
    resumedAt: r.resumedAt?.toISOString() ?? null,
    refundReference: r.refundReference,
    refundedAt: r.refundedAt?.toISOString() ?? null,
  };
}
