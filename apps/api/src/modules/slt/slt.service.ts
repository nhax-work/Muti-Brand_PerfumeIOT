/**
 * Đọc hóa đơn thuê slot (FR-SLT-15, FR-SLT-41; ADR-0006, ADR-0008).
 *
 * Tầng nghiệp vụ độc lập hoàn toàn với HTTP (QT2, ADR-0003).
 */

import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  AgreementAcceptance,
  AgreementCurrent,
  AgreementVersion,
  Schema,
} from '@scentstation/contracts';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import type { Kysely } from 'kysely';
import { AuditService } from '../../shared/audit/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import { AppError, invalidField, notFoundFor } from '../../shared/errors/index.js';
import { formatVnDate } from '../../shared/format/index.js';
import type { RequestOrigin } from '../../shared/http/request-origin.js';
import {
  assertBrandNotHeld,
  type BrandHoldPeriod,
  type BrandScope,
} from '../../shared/scoping/index.js';
import { AlrService } from '../alr/index.js';
import type { AuthenticatedUser } from '../auth/index.js';
import { MchQueries } from '../mch/index.js';
import { newPaymentReference, PaymentService, type PaymentIntent } from '../ord/index.js';
import { CatalogQueries } from './catalog.queries.js';
import { toPlanDto } from './catalog.service.js';
import { activatedEndsAt } from './rental-period.js';
import { OutageQueries } from './outage.queries.js';
import { RelocationQueries } from './relocation.queries.js';
import { RelocationService } from './relocation.service.js';
import {
  SltQueries,
  stageOf,
  type AgreementAcceptanceRecord,
  type AgreementVersionRecord,
  type AnnexItemRecord,
  type BottleRecord,
  type BottleReturnMethod,
  type CheckoutCreateItemData,
  type Executor,
  type ProductLock,
  type RentalCheckoutRecord,
  type SlotRentalFilter,
  type SlotRentalRecord,
} from './slt.queries.js';

export type AgreementVersionItem = AgreementVersion & {
  readonly acceptedBrandCount?: number;
};

type SlotRental = Schema<'SlotRental'>;
type RentalCheckout = Schema<'RentalCheckout'>;
type RentalQuote = Schema<'RentalQuote'>;
type SlotProductPeriod = Schema<'SlotProductPeriod'>;
type RentalInvoice = Schema<'RentalInvoice'>;
type RentalPaymentIntent = Schema<'RentalPaymentIntent'>;
type RentalCheckoutAnnex = Schema<'RentalCheckoutAnnex'>;
type Bottle = Schema<'Bottle'>;

/** Quyền quản lý kho — người tháo chai và lập phiếu trả hàng (FR-EXP-26). */
const INVENTORY_MANAGE = 'inventory.manage';

/** ADR-0035 mục 1: mã lỗi và thông điệp khi đổi sản phẩm của slot đang bị khóa. */
function productLockError(lock: ProductLock): AppError {
  switch (lock) {
    case 'INSTALLED':
      return new AppError('SLOT_PRODUCT_LOCKED', 'slt.productLockedInstalled');
    case 'STOCK_IN_WAREHOUSE':
      return new AppError('SLOT_PRODUCT_LOCKED', 'slt.productLockedStock');
    case 'REFILL_SESSION_OPEN':
      return new AppError('REFILL_SESSION_OPEN', 'slt.productLockedRefillSession');
    case 'REFILL_REQUEST_PENDING':
      return new AppError('REFILL_REQUEST_PENDING', 'slt.productLockedRefillRequest');
  }
}

/** openapi `SlotProductLockReason`: phiếu nạp mở và yêu cầu bổ sung gộp thành một lý do hiển thị. */
function productLockReason(lock: ProductLock | null | undefined): SlotRental['productLockReason'] {
  switch (lock) {
    case 'INSTALLED':
    case 'STOCK_IN_WAREHOUSE':
      return lock;
    case 'REFILL_SESSION_OPEN':
    case 'REFILL_REQUEST_PENDING':
      return 'REFILL_IN_PROGRESS';
    default:
      return null;
  }
}

@Injectable()
export class SltService {
  constructor(
    @Inject(SltQueries) private readonly queries: SltQueries,
    @Inject(CatalogQueries) private readonly catalogQueries: CatalogQueries,
    @Inject(MchQueries) private readonly mchQueries: MchQueries,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PaymentService) private readonly payments: PaymentService,
    @Inject(AlrService) private readonly alr: AlrService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(OutageQueries) private readonly outages: OutageQueries,
    @Inject(RelocationService) private readonly relocations: RelocationService,
    @Inject(RelocationQueries) private readonly relocationQueries: RelocationQueries,
  ) {}

  /**
   * FR-BND-11: dời hạn ân hạn và hạn chọn khi gỡ máy lúc gỡ đình chỉ. BND gọi trong transaction
   * đã khóa thương hiệu, TRƯỚC khi xóa `suspended_at`.
   *
   * @returns các hóa đơn đã dời, để BND ghi nhật ký
   */
  async resumeAfterHold(
    tx: Kysely<DB>,
    hold: BrandHoldPeriod,
  ): Promise<{
    graceDeadlines: readonly unknown[];
    relocationDeadlines: readonly unknown[];
  }> {
    const graceDays = this.config.constraint('GRACE_PERIOD_DEFAULT_DAYS');
    const graceDeadlines = await this.queries.shiftGraceDeadlines(hold, graceDays, tx);
    // Sau khi dời hạn, trước khi BND xóa `suspended_at`: khoảng bắt đầu lúc bị giữ được ghi và miễn. Làm
    // sau đó thì job ghi bù sẽ thu phí các khoảng này.
    await this.queries.recordDueGraceFees({ brandId: hold.brandId }, hold.releasedAt, tx);
    const relocationDeadlines = await this.relocationQueries.shiftResponseDeadlines(hold, tx);
    return { graceDeadlines, relocationDeadlines };
  }

  /**
   * FR-REV-08: REV gọi sau khi chốt tháng để miễn phần phí còn dư của hóa đơn đã thanh lý.
   *
   * @param closedBefore đầu tháng đầu tiên chưa chốt
   * @returns số hóa đơn có phí được miễn
   */
  async waiveLiquidatedGraceFees(tx: Kysely<DB>, closedBefore: Date, at: Date): Promise<number> {
    const rentals = await this.queries.waiveLiquidatedGraceFees(closedBefore, at, tx);
    for (const { rentalId, brandId } of rentals) {
      await this.audit.log(
        {
          actorType: 'SYSTEM',
          brandId,
          action: 'slt.grace_fee.waived',
          targetType: 'SlotRental',
          targetId: rentalId,
          metadata: { reason: 'LIQUIDATED' },
        },
        tx,
      );
    }
    return rentals.length;
  }

  /** FR-SLT-41: Brand Admin chỉ thấy hóa đơn của mình (phạm vi qua `scope`, FR-BND-05). */
  async list(
    scope: BrandScope,
    filter: SlotRentalFilter,
  ): Promise<{ items: SlotRental[]; total: number }> {
    const { items, total } = await this.queries.list(scope, filter);
    return { items: items.map(toDto), total };
  }

  async get(actor: AuthenticatedUser, scope: BrandScope, id: string): Promise<SlotRental> {
    const record = await this.queries.findById(scope, id);
    if (!record) throw notFoundFor(actor);
    return toDto(record);
  }

  /** FR-SLT-63 (ADR-0062 mục 5): lịch sử sản phẩm của hóa đơn, kèm số lượt xịt và doanh thu. */
  async listProductPeriods(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<SlotProductPeriod[]> {
    const record = await this.queries.findById(scope, id);
    if (!record) throw notFoundFor(actor);
    const periods = await this.queries.listProductPeriods(scope, id);
    return periods.map((p) => ({
      ...p,
      startedAt: p.startedAt.toISOString(),
      endedAt: p.endedAt ? p.endedAt.toISOString() : null,
    }));
  }

  /** FR-SLT-34: Xem bảng giá các gói cho slot đã chọn. */
  async getQuote(actor: AuthenticatedUser, slotId: string): Promise<RentalQuote> {
    const slot = await this.mchQueries.findSlotById(slotId);
    if (!slot) throw notFoundFor(actor);

    if (
      !slot.monthlyRentPrice ||
      slot.adminEnabled === false ||
      slot.status === 'DISABLED' ||
      slot.status === 'MAINTENANCE'
    ) {
      throw invalidField('slotId', 'slt.slotNotForRent');
    }

    if (slot.currentRentalId) {
      throw new AppError('SLOT_OCCUPIED', 'slt.slotOccupied');
    }

    const [packages, plans] = await Promise.all([
      this.catalogQueries.listPackages(true),
      this.catalogQueries.listPlans(true),
    ]);

    const monthlyPrice = Number(slot.monthlyRentPrice);

    return {
      slotId: slot.id,
      monthlyRentPrice: slot.monthlyRentPrice,
      currency: 'VND',
      packages: packages.map((pkg) => {
        const duration = pkg.duration_months;
        const discount = Number(pkg.discount_percent);
        const listAmount = (monthlyPrice * duration).toFixed(4);
        const rentAmount = (monthlyPrice * duration * (1 - discount / 100)).toFixed(4);

        return {
          rentalPackageId: pkg.id,
          name: pkg.name,
          durationMonths: duration,
          discountPercent: discount,
          listAmount,
          rentAmount,
        };
      }),
      storagePlans: plans.map(toPlanDto),
    };
  }

  /** FR-SLT-35, FR-SLT-36, FR-SLT-33: Chọn dịch vụ và giữ chỗ một hoặc nhiều slot (ADR-0008). */
  async createCheckout(
    actor: AuthenticatedUser,
    scope: BrandScope,
    input: { items: Array<{ slotId: string; rentalPackageId: string; storagePlanId: string }> },
  ): Promise<RentalCheckout> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const unverified = await this.queries.hasUnverifiedEmailRecord(actor.userId);
    if (unverified) {
      throw new AppError('EMAIL_NOT_VERIFIED', 'slt.emailNotVerified');
    }

    const currentAgreement = await this.queries.findCurrentAgreementVersion();
    if (!currentAgreement) {
      throw new AppError('AGREEMENT_NOT_ACCEPTED', 'slt.agreementNotAccepted');
    }
    const accepted = await this.queries.findFrameworkAcceptance(scope.brandId, currentAgreement.id);
    if (!accepted) {
      throw new AppError('AGREEMENT_NOT_ACCEPTED', 'slt.agreementNotAccepted');
    }

    if (!input.items || input.items.length === 0) {
      throw invalidField('items', 'slt.emptyCart');
    }

    const slotIds = input.items.map((i) => i.slotId);
    if (new Set(slotIds).size !== slotIds.length) {
      throw invalidField('items', 'slt.duplicateSlotInCart');
    }

    const [packages, plans] = await Promise.all([
      this.catalogQueries.listPackages(true),
      this.catalogQueries.listPlans(true),
    ]);

    const packageMap = new Map(packages.map((p) => [p.id, p]));
    const planMap = new Map(plans.map((p) => [p.id, p]));

    const itemDatas: CheckoutCreateItemData[] = [];
    let checkoutTotal = 0;
    const t0 = new Date();

    for (const item of input.items) {
      if (!item.storagePlanId) {
        throw invalidField('storagePlanId', 'slt.storagePlanRequired');
      }

      const pkg = packageMap.get(item.rentalPackageId);
      if (!pkg) {
        throw invalidField('rentalPackageId', 'slt.packageNotFoundOrInactive');
      }

      const plan = planMap.get(item.storagePlanId);
      if (!plan) {
        throw invalidField('storagePlanId', 'slt.planNotFoundOrInactive');
      }

      const slot = await this.mchQueries.findSlotById(item.slotId);
      if (
        !slot ||
        !slot.monthlyRentPrice ||
        slot.adminEnabled === false ||
        slot.status === 'DISABLED' ||
        slot.status === 'MAINTENANCE'
      ) {
        throw invalidField('slotId', 'slt.slotNotForRent');
      }

      const duration = pkg.duration_months;
      const discount = Number(pkg.discount_percent);
      const monthlyRent = Number(slot.monthlyRentPrice);

      const rentAmount = (monthlyRent * duration * (1 - discount / 100)).toFixed(4);
      const storageAmount = (Number(plan.monthly_price) * duration).toFixed(4);
      const itemTotal = (Number(rentAmount) + Number(storageAmount)).toFixed(4);
      checkoutTotal += Number(itemTotal);

      const endsAt = new Date(t0);
      endsAt.setDate(endsAt.getDate() + this.config.constraint('RENTAL_MAX_STOCKING_DAYS'));
      endsAt.setMonth(endsAt.getMonth() + duration);

      itemDatas.push({
        slotId: slot.id,
        rentalPackageId: pkg.id,
        storagePlanId: plan.id,
        durationMonths: duration,
        monthlyRentPrice: slot.monthlyRentPrice,
        graceFeePerDay: slot.graceFeePerDay,
        discountPercent: String(discount),
        storageMonthlyPrice: plan.monthly_price,
        storageCoveragePercent: String(plan.coverage_percent),
        storageCoverageCap: plan.coverage_cap,
        rentAmount,
        storageAmount,
        totalAmount: itemTotal,
        startsAt: t0,
        endsAt,
      });
    }

    const holdExpiresAt = new Date(
      t0.getTime() + this.config.constraint('RENTAL_CHECKOUT_HOLD_MIN') * 60 * 1000,
    );

    const result = await this.queries.createCheckoutTx({
      brandId: scope.brandId,
      createdBy: actor.userId,
      holdExpiresAt,
      totalAmount: checkoutTotal.toFixed(4),
      agreementVersionId: currentAgreement.id,
      maxHeldSlots: this.config.constraint('BRAND_MAX_HELD_SLOTS'),
      now: t0,
      items: itemDatas,
    });

    if ('occupied' in result) {
      throw new AppError('SLOT_OCCUPIED', 'slt.slotOccupied');
    }
    if ('holdLimitReached' in result) {
      throw new AppError('HOLD_LIMIT_REACHED', 'slt.holdLimitReached');
    }

    const dto = toCheckoutDto(result.checkout, result.items);

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'slt.rental_checkout.created',
      targetType: 'RentalCheckout',
      targetId: dto.id,
      after: dto,
    });

    return dto;
  }

  /** GET /rental-checkouts/{id}: Chi tiết phiên thanh toán thuê slot. */
  async getCheckout(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<RentalCheckout> {
    const record = await this.queries.findCheckoutById(scope, id);
    if (!record) throw notFoundFor(actor);
    const annex = await this.queries.findAnnexAcceptance(id);
    return toCheckoutDto(record.checkout, record.items, annex?.acceptedAt ?? null);
  }

  /** Chủ động hủy phiên thanh toán chưa trả và giải phóng slot ngay lập tức. */
  async cancelCheckout(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<RentalCheckout> {
    const now = this.clock.now();
    await this.db.transaction().execute(async (tx) => {
      const checkout = await this.queries.lockCheckoutById(id, tx);
      if (!checkout) throw notFoundFor(actor);

      if (scope.kind === 'BRAND' && checkout.brandId !== scope.brandId) {
        throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
      }

      if (checkout.paidAt !== null) {
        throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
      }

      if (checkout.cancelledAt === null) {
        await this.payments.expirePending({ rentalCheckoutId: checkout.id }, tx);
        await this.queries.cancelCheckoutAndRentals(checkout.id, now, tx);

        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: checkout.brandId,
            action: 'slt.checkout.cancelled_by_user',
            targetType: 'RentalCheckout',
            targetId: checkout.id,
            severity: 'INFO',
            before: { status: 'AWAITING_PAYMENT' },
            after: { status: 'CANCELLED', cancelledAt: now },
          },
          tx,
        );
      }
    });

    return this.getCheckout(actor, scope, id);
  }

  /** FR-SLT-37: Thanh toán phiên thanh toán thuê slot. */
  async payCheckout(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<RentalPaymentIntent> {
    try {
      const result = await this.db.transaction().execute(async (tx) => {
        const checkout = await this.queries.lockCheckoutById(id, tx);
        if (!checkout) {
          throw notFoundFor(actor);
        }

        if (scope.kind === 'BRAND' && checkout.brandId !== scope.brandId) {
          throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
        }

        const now = this.clock.now();
        if (
          checkout.paidAt !== null ||
          checkout.cancelledAt !== null ||
          now.getTime() > checkout.holdExpiresAt.getTime()
        ) {
          throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
        }

        // Chặn cả checkout tạo trước khi admin tắt slot; không tạo QR mới từ trang brand cũ.
        await this.queries.assertCheckoutSlotsEnabled(checkout.id, tx);

        // FR-SLT-50 (ADR-0013): Brand Admin phải đồng ý phụ lục trước khi thanh toán
        if (checkout.agreementVersionId) {
          const annexAcceptance = await this.queries.findAnnexAcceptance(checkout.id, tx);
          if (!annexAcceptance) {
            throw new AppError('AGREEMENT_NOT_ACCEPTED', 'slt.annexNotAccepted');
          }
        }

        const existing = await this.payments.findPendingIntent(
          { rentalCheckoutId: checkout.id },
          tx,
        );
        if (existing) {
          return { intent: existing, holdExpiresAt: checkout.holdExpiresAt };
        }

        const reference = newPaymentReference('CHK', now, 'Asia/Ho_Chi_Minh');
        const checkoutUrl = `${this.config.adminWebBaseUrl}/rentals/checkouts/${checkout.id}`;
        const created = await this.payments.createPending(
          {
            brandId: checkout.brandId,
            target: { rentalCheckoutId: checkout.id },
            reference,
            amount: checkout.totalAmount,
            currency: checkout.currency,
            expiresAt: checkout.holdExpiresAt,
            description: `ScentStation thuê slot ${reference}`,
            returnUrl: checkoutUrl,
            cancelUrl: checkoutUrl,
          },
          tx,
        );

        return { intent: created, holdExpiresAt: checkout.holdExpiresAt };
      });

      return toPaymentIntentDto(result.intent, result.holdExpiresAt, id);
    } catch (err: unknown) {
      // AC3: Bắt lỗi 23505 (uq_checkout_payment_pending) do 2 yêu cầu đồng thời
      const isUniqueViolation =
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: string }).code === '23505';

      if (isUniqueViolation) {
        const checkout = await this.queries.findCheckoutRecordById(id);
        if (checkout) {
          const fallback = await this.payments.findPendingIntent({ rentalCheckoutId: id });
          if (fallback) {
            return toPaymentIntentDto(fallback, checkout.holdExpiresAt, id);
          }
        }
      }
      throw err;
    }
  }

  /** FR-SLT-40: Xem hóa đơn thuê slot. */
  async getInvoice(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
  ): Promise<RentalInvoice> {
    const inv = await this.queries.findInvoiceDetailById(scope, id);
    if (!inv) throw notFoundFor(actor);
    const [graceFees, extensions] = await Promise.all([
      this.queries.graceFeeSummary(inv.rentalId),
      this.outages.extensionsOf(inv.rentalId),
    ]);

    return {
      rentalId: inv.rentalId,
      checkoutId: inv.checkoutId,
      invoiceNumber: inv.invoiceNumber,
      stage: stageOf(inv.status, inv.paidAt),
      brandId: inv.brandId,
      slotId: inv.slotId,
      slotNumber: inv.slotNumber,
      machineId: inv.machineId,
      machineDisplayName: inv.machineDisplayName,
      machineSerial: inv.machineSerial,
      locationName: inv.locationName,
      rentalPackage: {
        name: inv.packageName ?? '',
        durationMonths: inv.durationMonths ?? 0,
        discountPercent: num(inv.discountPercent) ?? 0,
      },
      storagePlan: {
        name: inv.planName ?? '',
        monthlyPrice: inv.storageMonthlyPrice ?? '0.0000',
        coveragePercent: num(inv.storageCoveragePercent) ?? 0,
        coverageCap: inv.storageCoverageCap ?? '0.0000',
      },
      durationMonths: inv.durationMonths ?? 0,
      monthlyRentPrice: inv.monthlyRentPrice ?? '0.0000',
      discountPercent: num(inv.discountPercent) ?? 0,
      rentAmount: inv.rentAmount ?? '0.0000',
      storageAmount: inv.storageAmount ?? '0.0000',
      graceFeeAmount: inv.graceFeeAmount ?? '0.0000',
      graceFeePerDay: inv.graceFeePerDay,
      graceFees,
      extensions: extensions.map((e) => ({
        ...e,
        outageStartedAt: e.outageStartedAt.toISOString(),
        outageEndedAt: e.outageEndedAt.toISOString(),
        previousEndsAt: e.previousEndsAt.toISOString(),
        newEndsAt: e.newEndsAt.toISOString(),
        createdAt: e.createdAt.toISOString(),
      })),
      totalAmount: inv.totalAmount ?? '0.0000',
      currency: inv.currency,
      holdExpiresAt: iso(inv.holdExpiresAt),
      paidAt: iso(inv.paidAt),
      startsAt: iso(inv.startsAt),
      endsAt: iso(inv.endsAt),
      graceEndsAt: iso(inv.graceEndsAt),
    };
  }

  /**
   * FR-SLT-27, FR-SLT-28: Gán hoặc đổi sản phẩm cho slot. Đổi sang sản phẩm khác bị khóa khi slot đã
   * lắp chai, kho đã có hàng lắp được, hoặc kho đang nạp (ADR-0035); đổi thành công báo kho.
   */
  async assignProduct(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    fragranceProductId: string,
  ): Promise<SlotRental> {
    const rental = await this.queries.findById(scope, id);
    if (!rental) throw notFoundFor(actor);

    if (!rental.paidAt || ['CLOSED', 'TERMINATED', 'CANCELLED'].includes(rental.status)) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const product = await this.queries.findProductById(fragranceProductId);
    if (!product) throw notFoundFor(actor);

    if (product.brandId !== rental.brandId) {
      throw new AppError('PRODUCT_NOT_OWNED', 'slt.productNotOwned');
    }

    if (product.status === 'DISCONTINUED') {
      throw invalidField('fragranceProductId', 'slt.productDiscontinued');
    }

    const now = this.clock.now();
    const updated = await this.db.transaction().execute(async (tx) => {
      // ADR-0035 mục 2: khóa slot rồi đọc lại, để không lọt ca kho mở phiếu nạp cùng lúc.
      await this.queries.lockSlotForProductChange(rental.slotId, tx);
      const current = await this.queries.findById(scope, id, tx);
      if (!current) throw notFoundFor(actor);
      const previousProductId = current.fragranceProductId;
      // Gán lần đầu và lưu lại đúng sản phẩm đang gán không xét khóa (FR-SLT-28 AC8).
      const changing = previousProductId !== null && previousProductId !== fragranceProductId;
      if (changing) {
        const lock = await this.queries.findProductLock(id, now, tx);
        if (lock) throw productLockError(lock);
      }

      // ADR-0023: slot bán đúng giá của sản phẩm.
      const row = await this.queries.updateProduct(
        scope,
        id,
        fragranceProductId,
        product.defaultPrice,
        now,
        tx,
      );

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'slt.slot_rental.product_assigned',
          targetType: 'SlotRental',
          targetId: id,
          before: {
            fragranceProductId: previousProductId,
            pricePerSpray: current.pricePerSpray,
          },
          after: { fragranceProductId, pricePerSpray: row!.pricePerSpray },
        },
        tx,
      );

      // ADR-0035 mục 4: kho bỏ chuẩn bị hàng cũ, việc cần nạp tự tính theo sản phẩm mới.
      if (changing) {
        const ctx = await this.queries.findProductChangeContext(
          id,
          previousProductId,
          fragranceProductId,
          tx,
        );
        const params = {
          brand: ctx.brandName,
          machine: ctx.machineName,
          slot: ctx.slotNumber,
          from: ctx.fromName,
          to: ctx.toName,
        };
        await this.alr.notifyPermissionHolders(
          tx,
          {
            brandId: current.brandId,
            type: 'SLOT_PRODUCT_CHANGED',
            subject: translate(DEFAULT_LOCALE, 'slt.productChangedSubject', params),
            content: translate(DEFAULT_LOCALE, 'slt.productChangedContent', params),
            referenceId: id,
            at: now,
          },
          INVENTORY_MANAGE,
          { machineId: current.machineId },
        );
      }
      return row!;
    });

    return toDto(updated);
  }

  /**
   * Giá riêng của một slot. Từ ADR-0023 giá thương hiệu bán đặt ở sản phẩm và slot lấy theo khi gán
   * sản phẩm, nên endpoint này chỉ còn cho Platform Super Admin đặt giá slot đang bán hàng thanh lý
   * (FR-EXP-18) — hàng đó đã thuộc nền tảng. Mọi trường hợp khác bị từ chối để không có giá slot lệch
   * với sản phẩm.
   */
  async setPricePerSpray(
    actor: AuthenticatedUser,
    scope: BrandScope,
    id: string,
    pricePerSpray: string,
  ): Promise<SlotRental> {
    const rental = await this.queries.findById(scope, id);
    if (!rental) throw notFoundFor(actor);

    if (rental.status !== 'LIQUIDATED') {
      throw invalidField('pricePerSpray', 'slt.pricePerSprayFollowsProduct');
    }
    // FR-EXP-18 AC2: thương hiệu cũ không đổi được giá hàng đã thanh lý.
    if (scope.kind === 'BRAND') {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const numericPrice = Number(pricePerSpray);
    if (isNaN(numericPrice) || numericPrice <= 0) {
      throw invalidField('pricePerSpray', 'slt.invalidPricePerSpray');
    }

    const formattedPrice = numericPrice.toFixed(4);
    const updated = await this.queries.updatePricePerSpray(scope, id, formattedPrice);
    const dto = toDto(updated!);

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'slt.slot_rental.price_set',
      targetType: 'SlotRental',
      targetId: id,
      before: { pricePerSpray: rental.pricePerSpray },
      after: { pricePerSpray: formattedPrice },
    });

    return dto;
  }

  /**
   * FR-SLT-48 (ADR-0013): Super Admin liệt kê toàn bộ các phiên bản hợp đồng khung (nháp + đã công bố)
   * kèm số thương hiệu đã đồng ý (acceptedBrandCount).
   */
  async listAgreementVersions(actor: AuthenticatedUser): Promise<AgreementVersionItem[]> {
    if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const records = await this.queries.listAgreementVersions();
    return records.map((r) => toAgreementVersionDto(r, r.acceptedBrandCount));
  }

  /**
   * FR-SLT-48 (ADR-0013): Super Admin soạn phiên bản hợp đồng khung mới ở trạng thái nháp
   * (`is_current = false`, `published_at = null`), tự băm `content_hash = SHA-256 hex(content)`
   * và ghi nhật ký kiểm toán (FR-AUD-03).
   */
  async createAgreementVersion(
    actor: AuthenticatedUser,
    input: { version: string; title: string; content: string },
    origin?: RequestOrigin,
  ): Promise<AgreementVersionItem> {
    if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const version = input.version.trim();
    if (!version || version.length > 20) {
      throw invalidField('version', 'validation.invalidFormat');
    }

    const title = input.title.trim();
    if (!title || title.length > 200) {
      throw invalidField('title', 'validation.invalidFormat');
    }

    const content = input.content;
    if (!content || content.trim().length === 0) {
      throw invalidField('content', 'validation.required');
    }

    const existing = await this.queries.findAgreementVersionByVersion(version);
    if (existing) {
      throw invalidField('version', 'slt.agreementVersionTaken');
    }

    const contentHash = createHash('sha256').update(content, 'utf8').digest('hex');

    let created: AgreementVersionRecord;
    try {
      created = await this.db.transaction().execute(async (tx) => {
        const inserted = await this.queries.insertAgreementVersion(
          {
            version,
            title,
            content,
            contentHash,
            createdBy: actor.userId,
          },
          tx,
        );

        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            action: 'slt.agreement_version.created',
            targetType: 'agreement_version',
            targetId: inserted.id,
            sourceIp: origin?.ip,
            userAgent: origin?.userAgent,
            after: {
              version: inserted.version,
              title: inserted.title,
              contentHash: inserted.contentHash,
              isCurrent: inserted.isCurrent,
              publishedAt: null,
            },
          },
          tx,
        );

        return inserted;
      });
    } catch (error) {
      const pgErr = error as { code?: string; constraint?: string };
      if (pgErr.code === '23505' && pgErr.constraint === 'uq_agreement_version') {
        throw invalidField('version', 'slt.agreementVersionTaken');
      }
      throw error;
    }

    return toAgreementVersionDto(created, 0);
  }

  /**
   * FR-SLT-48 (ADR-0013): Super Admin công bố một phiên bản hợp đồng khung làm bản hiện hành duy nhất.
   * Phiên bản đã công bố (`published_at IS NOT NULL`) không được công bố lại hay sửa nội dung.
   * Trong cùng một transaction: hạ bản hiện hành cũ (`is_current = false`), đặt bản mới (`is_current = true`,
   * `published_at = now()`) và ghi nhật ký kiểm toán (FR-AUD-03).
   */
  async publishAgreementVersion(
    actor: AuthenticatedUser,
    rawVersion: string,
    origin?: RequestOrigin,
  ): Promise<AgreementVersionItem> {
    if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const version = rawVersion.trim();
    if (!version || version.length > 20) {
      throw invalidField('version', 'validation.invalidFormat');
    }

    const now = this.clock.now();

    const { published, acceptedBrandCount } = await this.db.transaction().execute(async (tx) => {
      const target = await this.queries.lockAgreementVersionByVersion(version, tx);
      if (!target) {
        throw new AppError('NOT_FOUND', 'slt.agreementNotFound');
      }

      if (target.publishedAt !== null) {
        throw new AppError('VALIDATION_ERROR', 'slt.agreementAlreadyPublished');
      }

      const previousCurrent = await this.queries.clearCurrentAgreementVersion(now, tx);
      const updated = await this.queries.publishAgreementVersionById(target.id, now, tx);
      const count = await this.queries.countFrameworkAcceptances(updated.id, tx);

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          action: 'slt.agreement_version.published',
          targetType: 'agreement_version',
          targetId: updated.id,
          sourceIp: origin?.ip,
          userAgent: origin?.userAgent,
          before: {
            version: target.version,
            isCurrent: target.isCurrent,
            publishedAt: iso(target.publishedAt),
          },
          after: {
            version: updated.version,
            isCurrent: updated.isCurrent,
            publishedAt: iso(updated.publishedAt),
          },
          metadata: {
            previousCurrentVersionId: previousCurrent?.id ?? null,
            previousCurrentVersion: previousCurrent?.version ?? null,
          },
        },
        tx,
      );

      return { published: updated, acceptedBrandCount: count };
    });

    return toAgreementVersionDto(published, acceptedBrandCount);
  }

  /**
   * FR-SLT-48, FR-SLT-49 (ADR-0013): phiên bản hiện hành kèm lần đồng ý của thương hiệu người gọi.
   * Tài khoản mức nền tảng luôn nhận `acceptance = null`.
   */
  async getCurrentAgreement(scope: BrandScope): Promise<AgreementCurrent> {
    const agreement = await this.queries.findCurrentAgreementVersion();
    if (!agreement) {
      throw new AppError('NOT_FOUND', 'slt.agreementNotFound');
    }
    const acceptance =
      scope.kind === 'BRAND' && scope.brandId
        ? await this.queries.findFrameworkAcceptance(scope.brandId, agreement.id)
        : null;
    return {
      agreement: {
        id: agreement.id,
        version: agreement.version,
        title: agreement.title,
        content: agreement.content,
        contentHash: agreement.contentHash,
        isCurrent: agreement.isCurrent,
        publishedAt: iso(agreement.publishedAt),
        createdAt: agreement.createdAt.toISOString(),
      },
      acceptance: acceptance ? toAcceptanceDto(acceptance) : null,
    };
  }

  /**
   * FR-SLT-49 (ADR-0013): Brand Admin đồng ý hợp đồng khung hiện hành cho thương hiệu mình. Phiên bản
   * không phải bản hiện hành, hoặc contentHash lệch (văn bản đã đổi sau khi mở) → VALIDATION_ERROR.
   *
   * @returns `created = false` khi thương hiệu đã đồng ý từ trước — trả lại bản ghi cũ (HTTP 200).
   */
  async acceptAgreement(
    actor: AuthenticatedUser,
    scope: BrandScope,
    input: { version: string; contentHash: string },
    origin: RequestOrigin,
  ): Promise<{ created: boolean; body: AgreementAcceptance }> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const current = await this.queries.findCurrentAgreementVersion();
    if (!current) {
      throw new AppError('NOT_FOUND', 'slt.agreementNotFound');
    }
    if (input.version !== current.version) {
      throw invalidField('version', 'slt.agreementNotCurrent');
    }
    if (input.contentHash !== current.contentHash) {
      throw invalidField('contentHash', 'slt.agreementContentChanged');
    }

    const { acceptance, created } = await this.queries.insertFrameworkAcceptance({
      brandId: scope.brandId,
      agreementVersionId: current.id,
      acceptedBy: actor.userId,
      contentHash: current.contentHash,
      // Cột NOT NULL; Fastify luôn có request.ip — dự phòng cho lời gọi không qua HTTP.
      ipAddress: origin.ip ?? '0.0.0.0',
      userAgent: origin.userAgent,
    });
    const body = toAcceptanceDto(acceptance);

    if (created) {
      await this.audit.log({
        actorType: 'USER',
        actorId: actor.userId,
        brandId: scope.brandId,
        action: 'slt.agreement.accepted',
        targetType: 'agreement_acceptance',
        targetId: acceptance.id,
        sourceIp: origin.ip,
        userAgent: origin.userAgent,
        metadata: { version: current.version, contentHash: acceptance.contentHash },
      });
    }

    return { created, body };
  }

  /**
   * FR-SLT-50 (ADR-0013): Lấy phụ lục tự sinh của một phiên thanh toán kèm trạng thái đồng ý.
   * Phiên tạo trước ADR-0013 (không có agreementVersionId) trả NOT_FOUND.
   */
  async getCheckoutAnnex(
    actor: AuthenticatedUser,
    scope: BrandScope,
    checkoutId: string,
  ): Promise<RentalCheckoutAnnex> {
    const checkout = await this.queries.findCheckoutRecordById(checkoutId);
    if (!checkout) throw notFoundFor(actor);

    if (scope.kind === 'BRAND' && checkout.brandId !== scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    if (!checkout.agreementVersionId) {
      throw new AppError('NOT_FOUND', 'common.notFound');
    }

    const items = await this.queries.findAnnexItemsByCheckoutId(checkout.id);
    const content = buildAnnexContent(checkout, items);
    const contentHash = createHash('sha256').update(content, 'utf8').digest('hex');
    const acceptance = await this.queries.findAnnexAcceptance(checkout.id);

    return {
      checkoutId: checkout.id,
      agreementVersionId: checkout.agreementVersionId,
      content,
      contentHash,
      acceptance: acceptance ? toAcceptanceDto(acceptance) : null,
    };
  }

  /**
   * FR-SLT-50 (ADR-0013): Brand Admin đồng ý phụ lục trước khi thanh toán.
   * Gọi lại khi đã đồng ý trả HTTP 200 cùng bản ghi cũ (created = false).
   */
  async acceptCheckoutAnnex(
    actor: AuthenticatedUser,
    scope: BrandScope,
    checkoutId: string,
    input: { contentHash: string },
    origin: RequestOrigin,
  ): Promise<{ created: boolean; body: AgreementAcceptance }> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const checkout = await this.queries.findCheckoutRecordById(checkoutId);
    if (!checkout) throw notFoundFor(actor);

    if (checkout.brandId !== scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    if (!checkout.agreementVersionId) {
      throw new AppError('NOT_FOUND', 'common.notFound');
    }

    const now = this.clock.now();
    if (
      checkout.paidAt !== null ||
      checkout.cancelledAt !== null ||
      now.getTime() > checkout.holdExpiresAt.getTime()
    ) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const existing = await this.queries.findAnnexAcceptance(checkout.id);
    if (existing) {
      return { created: false, body: toAcceptanceDto(existing) };
    }

    const items = await this.queries.findAnnexItemsByCheckoutId(checkout.id);
    const content = buildAnnexContent(checkout, items);
    const expectedHash = createHash('sha256').update(content, 'utf8').digest('hex');

    if (input.contentHash !== expectedHash) {
      throw invalidField('contentHash', 'slt.annexContentChanged');
    }

    const { acceptance, created } = await this.queries.insertAnnexAcceptance({
      brandId: scope.brandId,
      agreementVersionId: checkout.agreementVersionId,
      rentalCheckoutId: checkout.id,
      acceptedBy: actor.userId,
      contentHash: expectedHash,
      ipAddress: origin.ip ?? '0.0.0.0',
      userAgent: origin.userAgent,
    });

    const body = toAcceptanceDto(acceptance);

    if (created) {
      await this.audit.log({
        actorType: 'USER',
        actorId: actor.userId,
        brandId: scope.brandId,
        action: 'slt.rental_checkout.annex_accepted',
        targetType: 'RentalCheckout',
        targetId: checkout.id,
        sourceIp: origin.ip,
        userAgent: origin.userAgent,
        metadata: { checkoutId, contentHash: expectedHash },
      });
    }

    return { created, body };
  }

  /**
   * FR-SLT-55 (ADR-0014): Đổi hóa đơn đã thanh toán sang slot khác trong cùng máy.
   */
  async swapSlot(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
    targetSlotId: string,
  ): Promise<SlotRental> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const rental = await this.queries.findInvoiceDetailById(scope, rentalId);
    if (!rental) throw notFoundFor(actor);

    const now = this.clock.now();
    const swapWindowHours = this.config.constraint('SLOT_SWAP_WINDOW_HOURS');

    const result = await this.queries.swapSlotTx({
      rentalId,
      brandId: scope.brandId,
      targetSlotId,
      now,
      swapWindowHours,
    });

    if ('notFound' in result) throw notFoundFor(actor);
    if ('occupied' in result) throw new AppError('SLOT_OCCUPIED', 'slt.slotOccupied');
    if ('notAllowed' in result) throw new AppError('SLOT_SWAP_NOT_ALLOWED', result.notAllowed);

    const dto = toDto(result.updated);

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      brandId: scope.brandId,
      action: 'slt.rental.slot_swapped',
      targetType: 'SlotRental',
      targetId: rentalId,
      before: { slotId: rental.slotId },
      after: {
        slotId: targetSlotId,
        swappedFromSlotId: rental.slotId,
        swappedAt: now.toISOString(),
      },
    });

    return dto;
  }

  /**
   * FR-EXP-23, FR-EXP-25 (ADR-0014): Báo không gia hạn, lấy hàng về trước endsAt.
   * Thứ tự kiểm tra:
   * 1. 403: Người gọi phải là Brand Admin của thương hiệu sở hữu hóa đơn.
   * 2. 404/403: Không tìm thấy hóa đơn.
   * 3. 409 (RENTAL_NOT_ACTIVE): Quá endsAt hoặc không ở ACTIVE/EXPIRING.
   * 4. Idempotent: Nếu đã báo với cùng returnMethod thì trả 200, không ghi duplicate audit.
   */
  async requestNonRenewal(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
    returnMethod: BottleReturnMethod,
  ): Promise<SlotRental> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const rental = await this.queries.findById(scope, rentalId);
    if (!rental || rental.brandId !== scope.brandId) {
      throw notFoundFor(actor);
    }

    const now = this.clock.now();

    if (rental.endsAt && now.getTime() >= rental.endsAt.getTime()) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    if (!['ACTIVE', 'EXPIRING'].includes(rental.status)) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    // Idempotency: nếu đã báo với cùng hình thức nhận hàng thì trả kết quả, không ghi thêm audit
    if (rental.nonRenewalRequestedAt !== null && rental.returnMethod === returnMethod) {
      return toDto(rental);
    }

    const brandId = scope.brandId;
    const updated = await this.db.transaction().execute(async (tx) => {
      const changed = await this.queries.requestNonRenewal(
        { rentalId, brandId, requestedBy: actor.userId, returnMethod, now },
        tx,
      );
      if (!changed) throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId,
          action: 'slt.rental.non_renewal_requested',
          targetType: 'SlotRental',
          targetId: rentalId,
          before: {
            nonRenewalRequestedAt: rental.nonRenewalRequestedAt?.toISOString() ?? null,
            returnMethod: rental.returnMethod,
          },
          after: {
            nonRenewalRequestedAt: changed.nonRenewalRequestedAt?.toISOString() ?? null,
            returnMethod: changed.returnMethod,
          },
        },
        tx,
      );

      // Kho lên kế hoạch tháo chai và lập phiếu trả hàng khi hóa đơn kết thúc (FR-EXP-26).
      const params = {
        invoiceNumber: changed.invoiceNumber ?? changed.id,
        endsAt: changed.endsAt ? formatVnDate(changed.endsAt) : '—',
        method: translate(DEFAULT_LOCALE, `bottleReturnMethod.${returnMethod}`),
      };
      await this.alr.notifyPermissionHolders(
        tx,
        {
          brandId,
          type: 'RENTAL_NON_RENEWAL_REQUESTED',
          subject: translate(DEFAULT_LOCALE, 'slt.nonRenewalRequestedSubject', params),
          content: translate(DEFAULT_LOCALE, 'slt.nonRenewalRequestedContent', params),
          referenceId: rentalId,
          at: now,
        },
        INVENTORY_MANAGE,
        { machineId: changed.machineId },
      );
      return changed;
    });

    return toDto(updated);
  }

  /**
   * FR-EXP-24 (ADR-0014): Rút lại việc báo không gia hạn trước endsAt.
   * Thứ tự kiểm tra:
   * 1. 403: Người gọi phải là Brand Admin của thương hiệu sở hữu hóa đơn.
   * 2. 404/403: Không tìm thấy hóa đơn.
   * 3. Idempotent: Nếu chưa từng báo thì trả 200 như cũ, không lỗi và không ghi audit.
   * 4. 409 (RENTAL_NOT_ACTIVE): Quá endsAt hoặc không ở ACTIVE/EXPIRING.
   */
  async withdrawNonRenewal(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
  ): Promise<SlotRental> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const rental = await this.queries.findById(scope, rentalId);
    if (!rental || rental.brandId !== scope.brandId) {
      throw notFoundFor(actor);
    }

    // Idempotency: nếu chưa từng báo (hoặc đã rút lại) thì trả 200 như cũ
    if (rental.nonRenewalRequestedAt === null) {
      return toDto(rental);
    }

    const now = this.clock.now();

    if (rental.endsAt && now.getTime() >= rental.endsAt.getTime()) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    if (!['ACTIVE', 'EXPIRING'].includes(rental.status)) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const updated = await this.queries.withdrawNonRenewal({
      rentalId,
      brandId: scope.brandId,
      now,
    });
    if (!updated) throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      brandId: scope.brandId,
      action: 'slt.rental.non_renewal_withdrawn',
      targetType: 'SlotRental',
      targetId: rentalId,
      before: {
        nonRenewalRequestedAt: rental.nonRenewalRequestedAt.toISOString(),
        returnMethod: rental.returnMethod,
      },
      after: {
        nonRenewalRequestedAt: null,
        returnMethod: null,
      },
    });

    return toDto(updated);
  }

  /**
   * FR-SLT-24 (ADR-0006): Kích hoạt hóa đơn khi lắp chai đầu tiên.
   * Gọi trong cùng transaction đóng phiếu nạp của INV.
   *
   * - AC1: Hóa đơn DRAFT đã thanh toán -> ACTIVE, starts_at = installedAt, ends_at = starts_at + duration_months, AuditLog, thông báo.
   * - AC2: Chưa thanh toán -> từ chối HTTP 409 RENTAL_NOT_ACTIVE.
   * - AC3: Đã ACTIVE -> starts_at và ends_at không đổi, không lỗi.
   * - AC4: Hóa đơn gia hạn (previous_rental_id != null) -> không kích hoạt khi lắp chai.
   */
  async activateOnFirstBottleInstall(
    rentalId: string,
    installedAt: Date,
    actor: AuthenticatedUser,
    tx: Executor,
  ): Promise<void> {
    // FR-SLT-60: chai đầu tiên ở slot mới thì kỳ thuê chạy tiếp. Slot có hóa đơn gia hạn đã trả thì INV
    // đưa vào chính hóa đơn đó, nên phải tìm hóa đơn đang chờ rồi khóa nó trước.
    const waitingId = await this.relocationQueries.waitingRentalId(rentalId, tx);
    if (waitingId !== null) {
      const waiting = await this.queries.lockRentalForActivation(waitingId, tx);
      if (waiting && ['ACTIVE', 'EXPIRING'].includes(waiting.status)) {
        const resumed = await this.relocations.resumeOnInstall(
          tx,
          { id: waiting.id, brandId: waiting.brand_id, invoiceNumber: waiting.invoice_number },
          installedAt,
        );
        if (resumed) return;
      }
    }

    const rental = await this.queries.lockRentalForActivation(rentalId, tx);
    if (!rental) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    if (rental.status !== 'DRAFT') {
      if (rental.status === 'ACTIVE') {
        // AC3: Lắp các lần sau khi H đã ACTIVE -> không làm gì, starts_at & ends_at giữ nguyên
        return;
      }
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    if (!rental.paid_at) {
      // AC2: Hóa đơn chưa thanh toán -> 409 RENTAL_NOT_ACTIVE
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    if (rental.previous_rental_id !== null) {
      // AC4: Hóa đơn gia hạn không kích hoạt khi lắp chai
      return;
    }

    const startsAt = installedAt;
    const endsAt = activatedEndsAt(rental, startsAt);

    await this.queries.activateRental(rentalId, startsAt, endsAt, installedAt, tx);
    await this.relocations.markStarted(tx, rentalId, installedAt);

    await this.audit.log(
      {
        actorType: 'USER',
        actorId: actor.userId,
        brandId: rental.brand_id,
        action: 'slt.rental.activated_on_first_install',
        targetType: 'SlotRental',
        targetId: rental.id,
        before: {
          status: 'DRAFT',
          startsAt: rental.starts_at.toISOString(),
          endsAt: rental.ends_at.toISOString(),
        },
        after: {
          status: 'ACTIVE',
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        },
      },
      tx,
    );

    const alreadyNotified = await this.queries.hasActivationNotification(rental.id, tx);
    if (!alreadyNotified) {
      const invoiceNumber = rental.invoice_number ?? rental.id;
      await this.alr.notifyBrandAdmins(tx, {
        brandId: rental.brand_id,
        type: 'RENTAL_ACTIVE',
        subject: translate(DEFAULT_LOCALE, 'slt.rentalActivatedSubject', { invoiceNumber }),
        content: translate(DEFAULT_LOCALE, 'slt.rentalActivatedContent', {
          invoiceNumber,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        }),
        referenceId: rental.id,
        at: installedAt,
      });
    }
  }

  /**
   * FR-SLT-12, FR-EXP-12, FR-EXP-13: Brand Admin tự gia hạn bằng cách mua gói mới khi hóa đơn đang EXPIRING hoặc GRACE.
   */
  async renew(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
    input: { rentalPackageId: string; storagePlanId: string },
  ): Promise<RentalCheckout> {
    if (scope.kind !== 'BRAND' || !scope.brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const h1 = await this.queries.findById(scope, rentalId);
    if (!h1 || h1.brandId !== scope.brandId) {
      throw notFoundFor(actor);
    }

    // FR-SLT-12 AC4: Chỉ được gia hạn khi đang EXPIRING hoặc GRACE
    if (h1.status !== 'EXPIRING' && h1.status !== 'GRACE') {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const currentAgreement = await this.queries.findCurrentAgreementVersion();
    if (!currentAgreement) {
      throw new AppError('AGREEMENT_NOT_ACCEPTED', 'slt.agreementNotAccepted');
    }

    const accepted = await this.queries.findFrameworkAcceptance(scope.brandId, currentAgreement.id);
    if (!accepted) {
      throw new AppError('AGREEMENT_NOT_ACCEPTED', 'slt.agreementNotAccepted');
    }

    const [packages, plans] = await Promise.all([
      this.catalogQueries.listPackages(true),
      this.catalogQueries.listPlans(true),
    ]);

    const pkg = packages.find((p) => p.id === input.rentalPackageId);
    if (!pkg) {
      throw invalidField('rentalPackageId', 'slt.packageNotFoundOrInactive');
    }

    const plan = plans.find((p) => p.id === input.storagePlanId);
    if (!plan) {
      throw invalidField('storagePlanId', 'slt.planNotFoundOrInactive');
    }

    const slot = await this.mchQueries.findSlotById(h1.slotId);
    if (
      !slot ||
      !slot.monthlyRentPrice ||
      slot.adminEnabled === false ||
      slot.status === 'DISABLED' ||
      slot.status === 'MAINTENANCE'
    ) {
      throw invalidField('slotId', 'slt.slotNotForRent');
    }

    const duration = pkg.duration_months;
    const discount = Number(pkg.discount_percent);
    const monthlyRent = Number(slot.monthlyRentPrice);

    const rentAmount = (monthlyRent * duration * (1 - discount / 100)).toFixed(4);
    const storageAmount = (Number(plan.monthly_price) * duration).toFixed(4);
    const isGrace = h1.status === 'GRACE';
    // ADR-0058: phần phí còn nợ được cộng trong createRenewalCheckoutTx dưới khóa sổ phí.
    const itemTotal = (Number(rentAmount) + Number(storageAmount)).toFixed(4);

    const now = this.clock.now();
    const startsAt = isGrace ? now : (h1.endsAt ?? now);
    const endsAt = new Date(startsAt);
    endsAt.setMonth(endsAt.getMonth() + duration);

    const holdExpiresAt = new Date(
      now.getTime() + this.config.constraint('RENTAL_CHECKOUT_HOLD_MIN') * 60 * 1000,
    );

    const result = await this.queries.createRenewalCheckoutTx({
      brandId: scope.brandId,
      createdBy: actor.userId,
      holdExpiresAt,
      totalAmount: itemTotal,
      agreementVersionId: currentAgreement.id,
      maxHeldSlots: this.config.constraint('BRAND_MAX_HELD_SLOTS'),
      now,
      previousRentalId: h1.id,
      item: {
        slotId: h1.slotId,
        rentalPackageId: pkg.id,
        storagePlanId: plan.id,
        durationMonths: duration,
        monthlyRentPrice: slot.monthlyRentPrice,
        graceFeePerDay: slot.graceFeePerDay,
        discountPercent: String(discount),
        storageMonthlyPrice: plan.monthly_price,
        storageCoveragePercent: String(plan.coverage_percent),
        storageCoverageCap: plan.coverage_cap,
        rentAmount,
        storageAmount,
        totalAmount: itemTotal,
        startsAt,
        endsAt,
        fragranceProductId: h1.fragranceProductId,
        pricePerSpray: h1.pricePerSpray,
      },
    });

    if ('occupied' in result) {
      throw new AppError('SLOT_OCCUPIED', 'slt.slotOccupied');
    }
    if ('holdLimitReached' in result) {
      throw new AppError('HOLD_LIMIT_REACHED', 'slt.holdLimitReached');
    }

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'slt.rental_checkout.created',
      targetType: 'RentalCheckout',
      targetId: result.checkout.id,
      after: {
        id: result.checkout.id,
        brandId: scope.brandId,
        totalAmount: result.checkout.totalAmount,
        graceFeeAmount: result.item.graceFeeAmount,
        previousRentalId: h1.id,
      },
    });

    return toCheckoutDto(result.checkout, [result.item]);
  }

  /**
   * FR-EXP-07: Platform Super Admin ấn định ngày kết thúc ân hạn cho từng hóa đơn.
   */
  async setGracePeriod(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
    graceEndsAt: Date,
  ): Promise<SlotRental> {
    if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const now = this.clock.now();
    if (graceEndsAt.getTime() < now.getTime()) {
      throw invalidField('graceEndsAt', 'validation.periodEndBeforeStart');
    }

    const rental = await this.queries.findById({ kind: 'UNRESTRICTED' }, rentalId);
    if (!rental) {
      throw notFoundFor(actor);
    }

    if (rental.status !== 'GRACE') {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const updated = await this.queries.updateGracePeriodEndDate(rentalId, graceEndsAt, now);
    if (!updated) {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const reloaded = await this.queries.findById({ kind: 'UNRESTRICTED' }, rentalId);
    if (!reloaded) {
      throw notFoundFor(actor);
    }

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'slt.rental.grace_period_updated',
      targetType: 'SlotRental',
      targetId: rentalId,
      before: {
        id: rentalId,
        graceEndsAt: rental.graceEndsAt?.toISOString() ?? null,
      },
      after: {
        id: rentalId,
        graceEndsAt: graceEndsAt.toISOString(),
      },
    });

    return toDto(reloaded);
  }

  /**
   * FR-EXP-14, FR-EXP-15, FR-EXP-16: Platform Super Admin thanh lý hóa đơn thuê slot đang ở GRACE.
   * Toàn bộ chai tồn của thương hiệu chuyển sở hữu sang PLATFORM và trạng thái LIQUIDATED.
   */
  async liquidate(
    actor: AuthenticatedUser,
    scope: BrandScope,
    rentalId: string,
  ): Promise<{ rental: SlotRental; bottles: Bottle[] }> {
    if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const rental = await this.queries.findById({ kind: 'UNRESTRICTED' }, rentalId);
    if (!rental) {
      throw notFoundFor(actor);
    }

    if (rental.status !== 'GRACE') {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
    }

    const now = this.clock.now();

    const result = await this.db.transaction().execute(async (tx) => {
      // Thứ tự khóa như job: thương hiệu trước, hóa đơn sau, rồi kiểm lại trạng thái (FR-BND-11).
      await assertBrandNotHeld(rental.brandId, tx);
      const locked = await this.queries.lockRentalForActivation(rentalId, tx);
      if (locked?.status !== 'GRACE') {
        throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
      }
      if (await this.queries.isRelocationInProgress(rentalId, tx)) {
        throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalAwaitingRelocation');
      }
      await this.queries.recordDueGraceFees({ rentalId }, now, tx);
      const res = await this.queries.liquidateRentalTx(rentalId, now, tx);

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: rental.brandId,
          action: 'slt.rental.liquidated',
          targetType: 'SlotRental',
          targetId: rental.id,
          before: {
            id: rental.id,
            status: 'GRACE',
          },
          after: {
            id: rental.id,
            status: 'LIQUIDATED',
            liquidatedAt: now.toISOString(),
          },
        },
        tx,
      );

      for (const bottle of res.liquidatedBottles) {
        await this.audit.log(
          {
            actorType: 'USER',
            actorId: actor.userId,
            brandId: bottle.brandId,
            action: 'slt.bottle.liquidated',
            targetType: 'Bottle',
            targetId: bottle.id,
            before: {
              id: bottle.id,
              owner: 'BRAND',
            },
            after: {
              id: bottle.id,
              owner: 'PLATFORM',
              status: 'LIQUIDATED',
              liquidatedAt: now.toISOString(),
              sourceRentalId: rental.id,
            },
          },
          tx,
        );
      }

      const invoiceNumber = rental.invoiceNumber ?? rental.id;
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: rental.brandId,
          type: 'RENTAL_LIQUIDATED',
          subject: translate(DEFAULT_LOCALE, 'slt.rentalLiquidatedSubject', { invoiceNumber }),
          content: translate(DEFAULT_LOCALE, 'slt.rentalLiquidatedContent', { invoiceNumber }),
          referenceId: rental.id,
          at: now,
        },
        ['IN_APP', 'EMAIL'],
      );

      return res;
    });

    if (!result.rental) {
      throw notFoundFor(actor);
    }

    return {
      rental: toDto(result.rental),
      bottles: result.liquidatedBottles.map(toBottleDto),
    };
  }

  /**
   * FR-SLT-14: Platform Super Admin đóng hóa đơn ở trạng thái LIQUIDATED.
   * Kiểm tra chai trên slot: nếu còn dung tích (> 0) và chưa tháo -> từ chối HTTP 409 SLOT_HAS_ACTIVE_BOTTLE.
   * Chuyển hóa đơn sang CLOSED và giải phóng slot (AVAILABLE).
   */
  async close(actor: AuthenticatedUser, scope: BrandScope, rentalId: string): Promise<SlotRental> {
    if (!actor.roles.includes('PLATFORM_SUPER_ADMIN')) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }

    const rental = await this.queries.findById({ kind: 'UNRESTRICTED' }, rentalId);
    if (!rental) {
      throw notFoundFor(actor);
    }

    if (rental.status !== 'LIQUIDATED') {
      throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotLiquidated');
    }

    // Kiểm tra chai trên slot
    const activeBottle = await this.queries.getSlotActiveBottle(rental.slotId);
    if (activeBottle && activeBottle.currentEstimatedMl > 0 && activeBottle.status !== 'EMPTY') {
      throw new AppError('SLOT_HAS_ACTIVE_BOTTLE', 'slt.rentalBottleStillActive');
    }

    const now = this.clock.now();

    const closed = await this.db.transaction().execute(async (tx) => {
      const res = await this.queries.closeRentalTx(rentalId, rental.slotId, now, tx);

      await this.audit.log(
        {
          actorType: 'USER',
          actorId: actor.userId,
          brandId: rental.brandId,
          action: 'slt.rental.closed',
          targetType: 'SlotRental',
          targetId: rental.id,
          before: {
            id: rental.id,
            status: 'LIQUIDATED',
          },
          after: {
            id: rental.id,
            status: 'CLOSED',
          },
        },
        tx,
      );

      const invoiceNumber = rental.invoiceNumber ?? rental.id;
      await this.alr.notifyBrandAdmins(
        tx,
        {
          brandId: rental.brandId,
          type: 'RENTAL_CLOSED',
          subject: translate(DEFAULT_LOCALE, 'slt.rentalClosedSubject', { invoiceNumber }),
          content: translate(DEFAULT_LOCALE, 'slt.rentalClosedContent', { invoiceNumber }),
          referenceId: rental.id,
          at: now,
        },
        ['IN_APP', 'EMAIL'],
      );

      return res;
    });

    if (!closed) {
      throw notFoundFor(actor);
    }

    return toDto(closed);
  }
}

function toAgreementVersionDto(
  record: AgreementVersionRecord,
  acceptedBrandCount?: number,
): AgreementVersionItem {
  return {
    id: record.id,
    version: record.version,
    title: record.title,
    content: record.content,
    contentHash: record.contentHash,
    isCurrent: record.isCurrent,
    publishedAt: iso(record.publishedAt),
    createdAt: record.createdAt.toISOString(),
    ...(acceptedBrandCount !== undefined ? { acceptedBrandCount } : {}),
  };
}

function toAcceptanceDto(record: AgreementAcceptanceRecord): AgreementAcceptance {
  return {
    id: record.id,
    brandId: record.brandId,
    acceptedBy: record.acceptedBy,
    kind: record.kind,
    agreementVersionId: record.agreementVersionId,
    rentalCheckoutId: record.rentalCheckoutId,
    contentHash: record.contentHash,
    acceptedAt: record.acceptedAt.toISOString(),
  };
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const num = (v: string | null): number | null => (v === null ? null : Number(v));

export function toDto(r: SlotRentalRecord): SlotRental {
  return {
    id: r.id,
    slotId: r.slotId,
    machineId: r.machineId,
    brandId: r.brandId,
    fragranceProductId: r.fragranceProductId,
    productAssignedAt: iso(r.productAssignedAt),
    requestId: r.requestId,
    previousRentalId: r.previousRentalId,
    status: r.status,
    stage: stageOf(r.status, r.paidAt),
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    graceEndsAt: iso(r.graceEndsAt),
    pricePerSpray: r.pricePerSpray,
    currency: r.currency,
    fixedFee: r.fixedFee,
    revenueSharePercent: Number(r.revenueSharePercent),
    terminatedReason: r.terminatedReason,
    checkoutId: r.checkoutId,
    invoiceNumber: r.invoiceNumber,
    rentalPackageId: r.rentalPackageId,
    storagePlanId: r.storagePlanId,
    durationMonths: r.durationMonths,
    monthlyRentPrice: r.monthlyRentPrice,
    discountPercent: num(r.discountPercent),
    storageMonthlyPrice: r.storageMonthlyPrice,
    storageCoveragePercent: num(r.storageCoveragePercent),
    storageCoverageCap: r.storageCoverageCap,
    rentAmount: r.rentAmount,
    storageAmount: r.storageAmount,
    graceFeeAmount: r.graceFeeAmount,
    graceFeePerDay: r.graceFeePerDay,
    totalAmount: r.totalAmount,
    holdExpiresAt: iso(r.holdExpiresAt),
    paidAt: iso(r.paidAt),
    cancelledAt: iso(r.cancelledAt),
    createdAt: r.createdAt.toISOString(),
    swappedFromSlotId: r.swappedFromSlotId,
    swappedAt: iso(r.swappedAt),
    nonRenewalRequestedAt: iso(r.nonRenewalRequestedAt),
    returnMethod: r.returnMethod,
    productLockReason: productLockReason(r.productLock),
  };
}

function toCheckoutDto(
  checkout: RentalCheckoutRecord,
  items: SlotRentalRecord[],
  annexAcceptedAt: Date | null = null,
): RentalCheckout {
  const stage = checkout.paidAt ? 'PAID' : checkout.cancelledAt ? 'CANCELLED' : 'AWAITING_PAYMENT';

  return {
    id: checkout.id,
    brandId: checkout.brandId,
    stage,
    currency: checkout.currency,
    totalAmount: checkout.totalAmount,
    holdExpiresAt: checkout.holdExpiresAt.toISOString(),
    paidAt: iso(checkout.paidAt),
    cancelledAt: iso(checkout.cancelledAt),
    createdAt: checkout.createdAt.toISOString(),
    invoices: items.map(toDto),
    agreementVersionId: checkout.agreementVersionId,
    annexAcceptedAt: iso(annexAcceptedAt),
  };
}

/**
 * FR-SLT-50 (ADR-0013): sinh nội dung phụ lục chuẩn hóa, xác định. Chỉ dùng dữ liệu không đổi sau khi
 * tạo phiên (`AnnexItemRecord`), nên `contentHash` sinh lại luôn khớp bản đã đồng ý — kể cả sau thanh
 * toán (số hóa đơn được cấp), sau khi đổi slot (FR-SLT-55) hay khi đổi tên máy, gói.
 */
/**
 * Định dạng số tiền theo chuẩn Việt Nam (phân tách hàng nghìn bằng dấu chấm, ví dụ: 1000 -> 1.000).
 */
function formatMoneyAmount(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '0';
  const num = Number(amount);
  if (Number.isNaN(num)) return String(amount);
  return num.toLocaleString('vi-VN');
}

export function buildAnnexContent(
  checkout: RentalCheckoutRecord,
  items: readonly AnnexItemRecord[],
): string {
  const sorted = [...items].sort((a, b) => a.rentalId.localeCompare(b.rentalId));

  const lines = [
    `# PHỤ LỤC HỢP ĐỒNG THUÊ SLOT KIOSK NƯỚC HOA`,
    ``,
    `Mã phiên thanh toán: ${checkout.id}`,
    `Mã thương hiệu: ${checkout.brandId}`,
    `Hợp đồng khung: ${checkout.agreementVersionId ?? 'N/A'}`,
    `Tổng tiền: ${formatMoneyAmount(checkout.totalAmount)} ${checkout.currency}`,
    ``,
    `## Danh sách slot thuê`,
    ``,
  ];

  for (const item of sorted) {
    lines.push(`### Slot ${item.slotNumber} - Máy ${item.machineSerialNumber}`);
    lines.push(`- Mã hóa đơn: ${item.rentalId}`);
    lines.push(`- Mã slot: ${item.originalSlotId}`);
    lines.push(`- Thời hạn thuê: ${item.durationMonths ?? 0} tháng`);
    lines.push(
      `- Giá thuê niêm yết: ${formatMoneyAmount(item.monthlyRentPrice)} ${item.currency}/tháng`,
    );
    lines.push(`- Chiết khấu: ${item.discountPercent ?? '0'}%`);
    lines.push(`- Tiền thuê slot: ${formatMoneyAmount(item.rentAmount)} ${item.currency}`);
    lines.push(
      `- Phí bảo quản: ${formatMoneyAmount(item.storageMonthlyPrice)} ${item.currency}/tháng`,
    );
    lines.push(
      `- Mức bồi thường tối đa: ${formatMoneyAmount(item.storageCoverageCap)} ${item.currency} (${item.storageCoveragePercent ?? '0'}%)`,
    );
    lines.push(`- Tiền bảo quản: ${formatMoneyAmount(item.storageAmount)} ${item.currency}`);
    if (Number(item.graceFeeAmount ?? 0) > 0) {
      lines.push(
        `- Phí lưu kho ân hạn: ${formatMoneyAmount(item.graceFeePerDay)} ${item.currency}/ngày; phần còn nợ được thu cùng gia hạn, không trừ lại khoản đã thu vào kỳ chi trả`,
      );
      lines.push(
        `- Phí ân hạn thu trong hóa đơn này: ${formatMoneyAmount(item.graceFeeAmount)} ${item.currency}`,
      );
    } else {
      // Giữ nguyên văn bản/hash của các phụ lục không thu phí qua gia hạn đã có trước ADR-0058.
      lines.push(
        `- Phí lưu kho ân hạn: ${formatMoneyAmount(item.graceFeePerDay)} ${item.currency}/ngày, trừ vào kỳ chi trả doanh thu`,
      );
    }
    lines.push(`- Tổng cộng hóa đơn: ${formatMoneyAmount(item.totalAmount)} ${item.currency}`);
    lines.push(``);
  }

  return lines.join('\n');
}

function toPaymentIntentDto(
  intent: PaymentIntent,
  holdExpiresAt: Date,
  checkoutId: string,
): RentalPaymentIntent {
  return {
    paymentId: intent.paymentId,
    checkoutId,
    amount: intent.amount,
    currency: intent.currency,
    status: intent.status,
    checkoutUrl: intent.checkoutUrl,
    qrPayload: intent.qrPayload,
    expiresAt: holdExpiresAt.toISOString(),
  };
}

function toBottleDto(r: BottleRecord): Bottle {
  return {
    id: r.id,
    brandId: r.brandId,
    owner: r.owner,
    batchId: r.batchId,
    fragranceProductId: r.fragranceProductId,
    identifier: r.identifier,
    status: r.status,
    initialVolumeMl: Number(r.initialVolumeMl),
    currentEstimatedMl: Number(r.currentEstimatedMl),
    installedSlotId: r.installedSlotId,
    expiresAt: iso(r.expiresAt),
    sourceRentalId: r.sourceRentalId,
    liquidatedAt: iso(r.liquidatedAt),
    bottleReturnId: r.bottleReturnId,
    kind: r.kind,
    decantSessionId: r.decantSessionId,
    // Thanh lý trả chai cho thương hiệu xem — không kèm mã tem (ADR-0038 mục 5.3).
    sealCode: null,
  };
}
