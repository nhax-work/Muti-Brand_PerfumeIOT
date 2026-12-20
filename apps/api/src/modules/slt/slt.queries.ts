/**
 * Truy vấn hóa đơn thuê slot (FR-SLT-15, FR-SLT-41; ADR-0006, ADR-0008).
 * Chỉ module slt được import file này (QT3, ADR-0003).
 *
 * Chỉ ĐỌC. Hóa đơn sinh ra qua phiên thanh toán (`POST /rental-checkouts`, FR-SLT-35) và đổi trạng
 * thái qua các luồng nghiệp vụ riêng (thanh toán, lắp chai đầu tiên, job hết hạn) — không có đường
 * tạo tay hay kích hoạt tay (FR-SLT-01 đã bãi bỏ).
 */

import { Inject, Injectable } from '@nestjs/common';
import { AppError, invalidField } from '../../shared/errors/index.js';
import type { MessageKey } from '@scentstation/i18n';
import {
  sql,
  type Expression,
  type Kysely,
  type RawBuilder,
  type SqlBool,
  type Transaction,
} from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type { BottleReturnMethod, SlotRentalStatus } from '../../shared/db/types.generated.js';
import {
  assertSlotsInService,
  relocationInProgress,
  relocationPending,
  stockingSince,
} from '../../shared/rentals/index.js';
import {
  brandNotHeld,
  brandScopedByColumn,
  brandScopedOrders,
  lockBrandHold,
  type BrandHoldPeriod,
  type BrandScope,
} from '../../shared/scoping/index.js';
import type { BottleRecord } from '../inv/index.js';
import { awaitingOutageDecision } from './outage.queries.js';
import { renewalPaidFee, renewalAllocatedFee } from '../../shared/rentals/grace-fee-sql.js';

export type { BottleRecord, BottleReturnMethod, SlotRentalStatus };
export type Executor = Kysely<DB> | Transaction<DB>;

/**
 * Nhãn hiển thị cho Brand Admin (FR-SLT-41, openapi `RentalInvoiceStage`) — SUY RA từ `status` và
 * `paid_at`, không phải cột trong CSDL.
 */
export type RentalInvoiceStage =
  | 'AWAITING_PAYMENT'
  | 'AWAITING_STOCK'
  | 'ACTIVE'
  | 'EXPIRING'
  | 'GRACE'
  | 'LIQUIDATED'
  | 'ENDED'
  | 'CANCELLED';

export interface SlotRentalRecord {
  readonly id: string;
  readonly slotId: string;
  readonly machineId: string;
  readonly brandId: string;
  readonly fragranceProductId: string | null;
  readonly productAssignedAt: Date | null;
  readonly requestId: string | null;
  readonly previousRentalId: string | null;
  readonly status: SlotRentalStatus;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly graceEndsAt: Date | null;
  readonly pricePerSpray: string | null;
  readonly currency: string;
  readonly fixedFee: string;
  readonly revenueSharePercent: string;
  readonly terminatedReason: string | null;
  readonly checkoutId: string | null;
  readonly invoiceNumber: string | null;
  readonly rentalPackageId: string | null;
  readonly storagePlanId: string | null;
  readonly durationMonths: number | null;
  readonly monthlyRentPrice: string | null;
  readonly discountPercent: string | null;
  readonly storageMonthlyPrice: string | null;
  readonly storageCoveragePercent: string | null;
  readonly storageCoverageCap: string | null;
  readonly rentAmount: string | null;
  readonly storageAmount: string | null;
  readonly graceFeeAmount: string;
  /** Ảnh chụp phí lưu kho ân hạn mỗi ngày; null với hóa đơn trước ADR-0037. */
  readonly graceFeePerDay: string | null;
  readonly totalAmount: string | null;
  /** Hạn giữ chỗ của phiên thanh toán chứa hóa đơn (ADR-0008); null với hóa đơn mô hình cũ. */
  readonly holdExpiresAt: Date | null;
  readonly paidAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly createdAt: Date;
  /** Slot cũ khi hóa đơn đã đổi slot (FR-SLT-55). Khác NULL nghĩa là đã dùng lượt đổi duy nhất. */
  readonly swappedFromSlotId: string | null;
  readonly swappedAt: Date | null;
  readonly nonRenewalRequestedAt: Date | null;
  readonly returnMethod: BottleReturnMethod | null;
  /** ADR-0035: lý do không đổi được sản phẩm đang gán — suy ra lúc đọc, không phải cột. */
  readonly productLock: ProductLock | null;
}

/**
 * ADR-0035 mục 1, theo thứ tự xét. Hai lý do cuối gộp thành `REFILL_IN_PROGRESS` ở openapi
 * `SlotProductLockReason` nhưng trả mã lỗi khác nhau khi đổi sản phẩm.
 */
export type ProductLock =
  'INSTALLED' | 'STOCK_IN_WAREHOUSE' | 'REFILL_SESSION_OPEN' | 'REFILL_REQUEST_PENDING';

/**
 * Lý do khóa đổi sản phẩm của hóa đơn `sr` (slot `ms`) — ADR-0035 mục 1. Một biểu thức dùng chung cho
 * trường `productLockReason` của mọi lần đọc hóa đơn và cho kiểm tra lúc đổi, để màn hình và máy chủ
 * không lệch nhau.
 *
 * - `INSTALLED`: slot đang có chai của thương hiệu, hoặc đã có phiếu nạp hoàn tất trên slot của thương
 *   hiệu kể từ lúc thanh toán hóa đơn đầu chuỗi gia hạn — khóa tới hết hóa đơn, không phụ thuộc tồn kho.
 * - `STOCK_IN_WAREHOUSE`: kho có chai lắp được của sản phẩm đang gán. Khác `NO_STOCK` của việc cần nạp
 *   (ADR-0026) ở chỗ lô `REJECTED` không tính, để lô bị từ chối không khóa slot vào sản phẩm không bao
 *   giờ lắp được.
 */
function productLockExpr(now: Date | RawBuilder<unknown>): RawBuilder<ProductLock | null> {
  return sql<ProductLock | null>`CASE
    WHEN sr.fragrance_product_id IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM bottles ab
                  WHERE ab.id = ms.active_bottle_id AND ab.brand_id = sr.brand_id)
      OR EXISTS (
        SELECT 1 FROM refill_sessions done
         WHERE done.slot_id = sr.slot_id
           AND done.brand_id = sr.brand_id
           AND done.status = 'COMPLETED'
           AND done.completed_at >= (
             WITH RECURSIVE chain AS (
               SELECT c.id, c.previous_rental_id, coalesce(c.paid_at, c.created_at) AS since
                 FROM slot_rentals c
                WHERE c.id = sr.id
               UNION ALL
               SELECT p.id, p.previous_rental_id, coalesce(p.paid_at, p.created_at)
                 FROM slot_rentals p
                 JOIN chain ON p.id = chain.previous_rental_id
             )
             SELECT min(since) FROM chain))
      THEN 'INSTALLED'
    WHEN EXISTS (SELECT 1 FROM bottles bt
                   JOIN inventory_batches ib ON ib.id = bt.batch_id
                  WHERE bt.brand_id = sr.brand_id
                    AND bt.owner = 'BRAND'
                    AND bt.fragrance_product_id = sr.fragrance_product_id
                    AND bt.status = 'IN_STOCK'
                    AND ib.authenticity_status <> 'REJECTED'
                    AND (bt.expires_at IS NULL OR bt.expires_at > ${now}))
      THEN 'STOCK_IN_WAREHOUSE'
    WHEN EXISTS (SELECT 1 FROM refill_sessions op
                  WHERE op.slot_id = sr.slot_id AND op.status = 'STARTED')
      THEN 'REFILL_SESSION_OPEN'
    WHEN EXISTS (SELECT 1 FROM refill_requests q
                  WHERE q.slot_id = sr.slot_id
                    AND q.status IN ('SUBMITTED', 'ACCEPTED', 'SCHEDULED'))
      THEN 'REFILL_REQUEST_PENDING'
  END`;
}

export interface SlotRentalFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: SlotRentalStatus | undefined;
  readonly stage?: RentalInvoiceStage | undefined;
  /** Lọc máy chỉ để thu hẹp; phạm vi thương hiệu vẫn qua `slot_rentals.brand_id`. */
  readonly machineId?: string | undefined;
}

/** Điều kiện SQL cho một nhãn — cùng quy tắc với `stageOf` bên dưới. */
function stageCondition(stage: RentalInvoiceStage): Expression<SqlBool> {
  switch (stage) {
    case 'AWAITING_PAYMENT':
      return sql<SqlBool>`sr.status = 'DRAFT' and sr.paid_at is null`;
    case 'AWAITING_STOCK':
      return sql<SqlBool>`sr.status = 'DRAFT' and sr.paid_at is not null`;
    case 'ENDED':
      return sql<SqlBool>`sr.status in ('RENEWED', 'CLOSED', 'TERMINATED')`;
    default:
      // ACTIVE, EXPIRING, GRACE, LIQUIDATED, CANCELLED: nhãn trùng tên trạng thái.
      return sql<SqlBool>`sr.status::text = ${stage}`;
  }
}

/** FR-SLT-41 AC1: mỗi hóa đơn đúng một nhãn. */
export function stageOf(status: SlotRentalStatus, paidAt: Date | null): RentalInvoiceStage {
  switch (status) {
    case 'DRAFT':
      return paidAt ? 'AWAITING_STOCK' : 'AWAITING_PAYMENT';
    case 'RENEWED':
    case 'CLOSED':
    case 'TERMINATED':
      return 'ENDED';
    default:
      return status;
  }
}

export interface RentalCheckoutRecord {
  readonly id: string;
  readonly brandId: string;
  readonly currency: string;
  readonly totalAmount: string;
  readonly holdExpiresAt: Date;
  readonly paidAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly createdBy: string;
  readonly createdAt: Date;
  /** Hợp đồng khung hiện hành lúc tạo phiên (ADR-0013). Null với phiên trước ADR-0013. */
  readonly agreementVersionId: string | null;
}

/** FR-SLT-48 (ADR-0013) */
export interface AgreementVersionRecord {
  readonly id: string;
  readonly version: string;
  readonly title: string;
  readonly content: string;
  readonly contentHash: string;
  readonly isCurrent: boolean;
  readonly publishedAt: Date | null;
  readonly createdAt: Date;
}

export interface AgreementVersionWithStatsRecord extends AgreementVersionRecord {
  readonly acceptedBrandCount: number;
}

/** FR-SLT-49 (ADR-0013). IP lưu trong CSDL nhưng không đọc ra — API không trả. */
export interface AgreementAcceptanceRecord {
  readonly id: string;
  readonly brandId: string;
  readonly acceptedBy: string;
  readonly kind: 'FRAMEWORK' | 'ANNEX';
  readonly agreementVersionId: string;
  readonly rentalCheckoutId: string | null;
  readonly contentHash: string;
  readonly acceptedAt: Date;
}

/** Một giai đoạn hóa đơn bán một sản phẩm trên một slot (FR-SLT-63, ADR-0062 mục 5). */
export interface SlotProductPeriodRecord {
  readonly id: string;
  readonly slotId: string;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly slotNumber: number;
  readonly fragranceProductId: string;
  readonly productName: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly dispenseCount: number;
  readonly revenue: string;
  readonly currency: string;
}

export interface RentalInvoiceDetailRecord {
  readonly rentalId: string;
  readonly checkoutId: string | null;
  readonly invoiceNumber: string | null;
  readonly status: SlotRentalStatus;
  readonly brandId: string;
  readonly slotId: string;
  readonly slotNumber: number;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly machineSerial: string;
  readonly locationName: string;
  readonly packageName: string | null;
  readonly durationMonths: number | null;
  readonly discountPercent: string | null;
  readonly planName: string | null;
  readonly storageMonthlyPrice: string | null;
  readonly storageCoveragePercent: string | null;
  readonly storageCoverageCap: string | null;
  readonly monthlyRentPrice: string | null;
  readonly rentAmount: string | null;
  readonly storageAmount: string | null;
  readonly graceFeeAmount: string;
  readonly graceFeePerDay: string | null;
  readonly totalAmount: string | null;
  readonly currency: string;
  readonly holdExpiresAt: Date | null;
  readonly paidAt: Date | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly graceEndsAt: Date | null;
  readonly swappedFromSlotId: string | null;
  readonly swappedAt: Date | null;
  readonly nonRenewalRequestedAt: Date | null;
  readonly returnMethod: BottleReturnMethod | null;
}

/** FR-SLT-50: một dòng của phụ lục — chỉ gồm dữ liệu không đổi sau khi tạo phiên. */
export interface AnnexItemRecord {
  readonly rentalId: string;
  /** Slot lúc tạo phiên — trước lần đổi slot (FR-SLT-55) nếu có. */
  readonly originalSlotId: string;
  readonly slotNumber: number;
  readonly machineSerialNumber: string;
  readonly durationMonths: number | null;
  readonly discountPercent: string | null;
  readonly monthlyRentPrice: string | null;
  readonly rentAmount: string | null;
  readonly storageMonthlyPrice: string | null;
  readonly storageCoveragePercent: string | null;
  readonly storageCoverageCap: string | null;
  readonly storageAmount: string | null;
  readonly graceFeePerDay: string | null;
  readonly graceFeeAmount?: string;
  readonly totalAmount: string | null;
  readonly currency: string;
}

export interface CheckoutCreateItemInput {
  readonly slotId: string;
  readonly rentalPackageId: string;
  readonly storagePlanId: string;
}

export interface CheckoutCreateItemData {
  readonly slotId: string;
  readonly rentalPackageId: string;
  readonly storagePlanId: string;
  readonly durationMonths: number;
  readonly monthlyRentPrice: string;
  /** Ảnh chụp phí lưu kho ân hạn mỗi ngày của slot (ADR-0037). */
  readonly graceFeePerDay: string;
  readonly discountPercent: string;
  readonly storageMonthlyPrice: string;
  readonly storageCoveragePercent: string;
  readonly storageCoverageCap: string;
  readonly rentAmount: string;
  readonly storageAmount: string;
  readonly totalAmount: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

const BLOCKING_STATUSES = ['DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED'] as const;

/** Hóa đơn còn được báo/rút không gia hạn (FR-EXP-23, 24). */
const NON_RENEWAL_STATUSES = ['ACTIVE', 'EXPIRING'] as const;

interface SwapSlotParams {
  readonly rentalId: string;
  readonly brandId: string;
  readonly targetSlotId: string;
  readonly now: Date;
  readonly swapWindowHours: number;
}

type SwapSlotResult =
  | { success: true; updated: SlotRentalRecord }
  | { notFound: true }
  | { notAllowed: MessageKey }
  | { occupied: true };

/** Lỗi CSDL do slot đã bị giữ: chồng lấn kỳ hạn (23P01) hoặc trùng hóa đơn hiệu lực (23505). */
export function isSlotHoldConflict(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string };
  return (
    (e.code === '23P01' && e.constraint === 'excl_slot_rental_overlap') ||
    (e.code === '23505' && e.constraint === 'uq_slot_active_rental')
  );
}

/**
 * Khóa các slot sắp giữ chỗ theo thứ tự id tăng dần (cùng thứ tự với đổi slot), trước khi kiểm tra và chèn
 * hóa đơn (FR-SLT-35, defect D-10).
 *
 * Không thể chỉ dựa vào `excl_slot_rental_overlap`: ràng buộc loại trừ ghi mục chỉ mục trước rồi mới kiểm
 * tra, nên hai phiên cùng chèn hóa đơn cho một slot có thể chờ lẫn nhau và PostgreSQL hủy một bên với
 * `40P01 deadlock detected` — kể cả khi hai giỏ chỉ có đúng một slot. Khóa dòng slot trước làm phiên tới sau
 * xếp hàng, rồi thấy hóa đơn của phiên trước ở bước kiểm tra và trả "đã bị giữ".
 *
 * `FOR NO KEY UPDATE` chứ không `FOR UPDATE`: vẫn loại trừ nhau giữa các phiên giữ chỗ và với đổi slot,
 * nhưng không chặn các bảng khác chỉ cần khóa khóa ngoại tới slot.
 */
async function lockSlotsForHold(slotIds: readonly string[], tx: Executor): Promise<void> {
  await tx
    .selectFrom('machine_slots')
    .select('id')
    .where('id', 'in', [...new Set(slotIds)].sort())
    .orderBy('id', 'asc')
    .forNoKeyUpdate()
    .execute();
}

/**
 * Slot lúc ký phiên của hóa đơn `r`: slot trước lần đổi (FR-SLT-55) hoặc trước lần chuyển đầu tiên khi gỡ
 * máy (FR-SLT-60), tùy việc nào xảy ra trước.
 */
function signedSlotId(r: string): RawBuilder<string> {
  return sql<string>`coalesce(
    (select case when ${sql.ref(`${r}.swapped_at`)} <= rl.decided_at
                 then ${sql.ref(`${r}.swapped_from_slot_id`)} else rl.from_slot_id end
       from rental_relocations rl
      where rl.slot_rental_id = ${sql.ref(`${r}.id`)} and rl.status = 'RELOCATED'
      order by rl.decided_at limit 1),
    ${sql.ref(`${r}.swapped_from_slot_id`)}, ${sql.ref(`${r}.slot_id`)})`;
}

/** FR-EXP-10: hóa đơn (bí danh `r`) đang phát sinh phí ân hạn. */
function chargeableInGrace(): RawBuilder<boolean> {
  return sql<boolean>`r.status = 'GRACE'
         AND r.grace_fee_per_day IS NOT NULL
         AND r.non_renewal_requested_at IS NULL`;
}

/**
 * Đầu các khoảng 24 giờ tính từ `ends_at`, không quá `until` và trước `grace_ends_at` của hóa đơn `r`.
 * Tính trong SQL vì timestamptz có micro giây còn `Date` chỉ có mili giây.
 */
function dueGracePeriods(until: Date): RawBuilder<unknown> {
  return sql`generate_series(
             r.ends_at,
             least(${until}::timestamptz, r.grace_ends_at - interval '1 microsecond',
                   -- Không phát sinh phí từ lúc báo gỡ máy (FR-SLT-59).
                   (select rl.notified_at - interval '1 microsecond' from rental_relocations rl
                     where rl.slot_rental_id = r.id and rl.status = 'PENDING')),
             interval '24 hours')`;
}

@Injectable()
export class SltQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async list(
    scope: BrandScope,
    filter: SlotRentalFilter,
  ): Promise<{ items: SlotRentalRecord[]; total: number }> {
    let base = this.base(scope);
    if (filter.machineId) base = base.where('ms.machine_id', '=', filter.machineId);
    if (filter.status) base = base.where('sr.status', '=', filter.status);
    if (filter.stage) base = base.where(stageCondition(filter.stage));

    const [rows, count] = await Promise.all([
      this.selectColumns(base)
        .orderBy('sr.created_at', 'desc')
        .orderBy('sr.id')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { items: rows.map(toRecord), total: Number(count.total) };
  }

  async findById(
    scope: BrandScope,
    id: string,
    executor: Executor = this.db,
  ): Promise<SlotRentalRecord | null> {
    const row = await this.selectColumns(
      this.base(scope, executor).where('sr.id', '=', id),
    ).executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  /**
   * FR-SLT-63: các giai đoạn bán sản phẩm của một hóa đơn, cũ nhất trước. Số lượt xịt và doanh thu lấy
   * từ đơn của đúng hóa đơn, slot và sản phẩm, tạo trong giai đoạn; thương hiệu chỉ thấy đơn doanh thu
   * thuộc mình (FR-REV-06). Người gọi kiểm phạm vi hóa đơn trước.
   */
  async listProductPeriods(
    scope: BrandScope,
    rentalId: string,
  ): Promise<SlotProductPeriodRecord[]> {
    const { rows } = await sql<{
      id: string;
      slot_id: string;
      machine_id: string;
      machine_display_name: string;
      slot_number: number;
      fragrance_product_id: string;
      product_name: string;
      started_at: Date;
      ended_at: Date | null;
      dispense_count: number;
      revenue: string;
      currency: string;
    }>`
      select pp.id, pp.slot_id, ms.machine_id, m.display_name as machine_display_name,
             ms.slot_number, pp.fragrance_product_id, fp.name as product_name,
             pp.started_at, pp.ended_at, st.dispense_count, st.revenue, sr.currency
        from slot_product_periods pp
        join slot_rentals sr on sr.id = pp.slot_rental_id
        join machine_slots ms on ms.id = pp.slot_id
        join machines m on m.id = ms.machine_id
        join fragrance_products fp on fp.id = pp.fragrance_product_id
       cross join lateral (
         select (count(*) filter (where o.status = 'DISPENSED'))::int as dispense_count,
                coalesce(sum(o.amount) filter (where o.status in ('DISPENSED', 'FORFEITED')), 0)::text
                  as revenue
           from orders o
          where o.slot_rental_id = pp.slot_rental_id
            and o.slot_id = pp.slot_id
            and o.fragrance_product_id = pp.fragrance_product_id
            and o.created_at >= pp.started_at
            and (pp.ended_at is null or o.created_at < pp.ended_at)
            and ${brandScopedOrders(scope, 'o')}
       ) st
       where pp.slot_rental_id = ${rentalId}
       order by pp.started_at, pp.id`.execute(this.db);

    return rows.map((r) => ({
      id: r.id,
      slotId: r.slot_id,
      machineId: r.machine_id,
      machineDisplayName: r.machine_display_name,
      slotNumber: r.slot_number,
      fragranceProductId: r.fragrance_product_id,
      productName: r.product_name,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      dispenseCount: r.dispense_count,
      revenue: r.revenue,
      currency: r.currency,
    }));
  }

  async findInvoiceDetailById(
    scope: BrandScope,
    id: string,
  ): Promise<RentalInvoiceDetailRecord | null> {
    const row = await this.db
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .innerJoin('machines as m', 'm.id', 'ms.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .leftJoin('rental_packages as rp', 'rp.id', 'sr.rental_package_id')
      .leftJoin('storage_plans as sp', 'sp.id', 'sr.storage_plan_id')
      .leftJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
      .select([
        'sr.id as rental_id',
        'sr.checkout_id',
        'sr.invoice_number',
        'sr.status',
        'sr.brand_id',
        'sr.slot_id',
        'ms.slot_number',
        'ms.machine_id',
        'm.display_name as machine_display_name',
        'm.serial_number as machine_serial',
        'l.name as location_name',
        'rp.name as package_name',
        'sr.duration_months',
        'sr.discount_percent',
        'sp.name as plan_name',
        'sr.storage_monthly_price',
        'sr.storage_coverage_percent',
        'sr.storage_coverage_cap',
        'sr.monthly_rent_price',
        'sr.rent_amount',
        'sr.storage_amount',
        'sr.grace_fee_amount',
        'sr.grace_fee_per_day',
        'sr.total_amount',
        'sr.currency',
        'rc.hold_expires_at',
        'sr.paid_at',
        'sr.starts_at',
        'sr.ends_at',
        'sr.grace_ends_at',
        'sr.swapped_from_slot_id',
        'sr.swapped_at',
        'sr.non_renewal_requested_at',
        'sr.return_method',
      ])
      .where('sr.id', '=', id)
      .where(brandScopedByColumn(scope, 'sr.brand_id'))
      .executeTakeFirst();

    if (!row) return null;
    return {
      rentalId: row.rental_id,
      checkoutId: row.checkout_id,
      invoiceNumber: row.invoice_number,
      status: row.status,
      brandId: row.brand_id,
      slotId: row.slot_id,
      slotNumber: row.slot_number,
      machineId: row.machine_id,
      machineDisplayName: row.machine_display_name,
      machineSerial: row.machine_serial,
      locationName: row.location_name,
      packageName: row.package_name,
      durationMonths: row.duration_months,
      discountPercent: row.discount_percent,
      planName: row.plan_name,
      storageMonthlyPrice: row.storage_monthly_price,
      storageCoveragePercent: row.storage_coverage_percent,
      storageCoverageCap: row.storage_coverage_cap,
      monthlyRentPrice: row.monthly_rent_price,
      rentAmount: row.rent_amount,
      storageAmount: row.storage_amount,
      graceFeeAmount: row.grace_fee_amount,
      graceFeePerDay: row.grace_fee_per_day,
      totalAmount: row.total_amount,
      currency: row.currency,
      holdExpiresAt: row.hold_expires_at,
      paidAt: row.paid_at,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      graceEndsAt: row.grace_ends_at,
      swappedFromSlotId: row.swapped_from_slot_id,
      swappedAt: row.swapped_at,
      nonRenewalRequestedAt: row.non_renewal_requested_at,
      returnMethod: row.return_method,
    };
  }

  /**
   * FR-SLT-50 (ADR-0013): dữ liệu sinh phụ lục của một phiên. Chỉ đọc cột BẤT BIẾN — ảnh chụp giá trên
   * hóa đơn, slot gốc lúc tạo phiên (`swapped_from_slot_id` nếu đã đổi slot), số serial máy — để sinh
   * lại sau thanh toán, sau khi đổi slot hay đổi tên máy/gói vẫn ra đúng `contentHash` đã đồng ý.
   */
  async findAnnexItemsByCheckoutId(
    checkoutId: string,
    executor: Executor = this.db,
  ): Promise<AnnexItemRecord[]> {
    const rows = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', (join) =>
        join.on(sql<boolean>`ms.id = ${signedSlotId('sr')}`),
      )
      .innerJoin('machines as m', 'm.id', 'ms.machine_id')
      .select([
        'sr.id as rental_id',
        'ms.id as original_slot_id',
        'ms.slot_number',
        'm.serial_number as machine_serial_number',
        'sr.duration_months',
        'sr.discount_percent',
        'sr.monthly_rent_price',
        'sr.rent_amount',
        'sr.storage_monthly_price',
        'sr.storage_coverage_percent',
        'sr.storage_coverage_cap',
        'sr.storage_amount',
        'sr.grace_fee_per_day',
        'sr.grace_fee_amount',
        'sr.total_amount',
        'sr.currency',
      ])
      .where('sr.checkout_id', '=', checkoutId)
      .orderBy('sr.id', 'asc')
      .execute();

    return rows.map((row) => ({
      rentalId: row.rental_id,
      originalSlotId: row.original_slot_id,
      slotNumber: row.slot_number,
      machineSerialNumber: row.machine_serial_number,
      durationMonths: row.duration_months,
      discountPercent: row.discount_percent,
      monthlyRentPrice: row.monthly_rent_price,
      rentAmount: row.rent_amount,
      storageMonthlyPrice: row.storage_monthly_price,
      storageCoveragePercent: row.storage_coverage_percent,
      storageCoverageCap: row.storage_coverage_cap,
      storageAmount: row.storage_amount,
      graceFeePerDay: row.grace_fee_per_day,
      graceFeeAmount: row.grace_fee_amount,
      totalAmount: row.total_amount,
      currency: row.currency,
    }));
  }

  async findCheckoutById(
    scope: BrandScope,
    id: string,
  ): Promise<{ checkout: RentalCheckoutRecord; items: SlotRentalRecord[] } | null> {
    const checkoutRow = await this.db
      .selectFrom('rental_checkouts')
      .selectAll()
      .where('id', '=', id)
      .where(brandScopedByColumn(scope, 'brand_id'))
      .executeTakeFirst();

    if (!checkoutRow) return null;

    const rentalRows = await this.selectColumns(this.base(scope).where('sr.checkout_id', '=', id))
      .orderBy('sr.created_at', 'asc')
      .execute();

    return {
      checkout: {
        id: checkoutRow.id,
        brandId: checkoutRow.brand_id,
        currency: checkoutRow.currency,
        totalAmount: checkoutRow.total_amount,
        holdExpiresAt: checkoutRow.hold_expires_at,
        paidAt: checkoutRow.paid_at,
        cancelledAt: checkoutRow.cancelled_at,
        createdBy: checkoutRow.created_by,
        createdAt: checkoutRow.created_at,
        agreementVersionId: checkoutRow.agreement_version_id ?? null,
      },
      items: rentalRows.map(toRecord),
    };
  }

  /**
   * Tạo phiên thanh toán và hóa đơn DRAFT trong một transaction.
   * Tất cả hoặc không có gì: nếu bất kỳ slot nào đang bị giữ chỗ / đã có hóa đơn -> trả `occupied: true`.
   * Nếu vượt quá BRAND_MAX_HELD_SLOTS (FR-SLT-56) -> trả `holdLimitReached: true`.
   */
  async createCheckoutTx(params: {
    readonly brandId: string;
    readonly createdBy: string;
    readonly holdExpiresAt: Date;
    readonly totalAmount: string;
    /** Hợp đồng khung hiện hành lúc tạo phiên (FR-SLT-49, ADR-0013). */
    readonly agreementVersionId?: string;
    readonly maxHeldSlots?: number;
    /** Mốc tính slot còn đang giữ (FR-SLT-56) — cùng mốc với holdExpiresAt của phiên mới. */
    readonly now: Date;
    readonly items: CheckoutCreateItemData[];
  }): Promise<
    | { checkout: RentalCheckoutRecord; items: SlotRentalRecord[] }
    | { occupied: true }
    | { holdLimitReached: true }
  > {
    try {
      return await this.insertCheckout(params);
    } catch (error) {
      // Hai checkout cùng slot tới đồng thời: SELECT ... FOR UPDATE không khoá được dòng chưa tồn
      // tại, nên cả hai qua bước kiểm tra và ràng buộc CSDL chặn bên tới sau. Đó là kết quả đúng
      // (FR-SLT-35) — trả "đã bị giữ", không để thành lỗi 500.
      if (isSlotHoldConflict(error)) return { occupied: true };
      throw error;
    }
  }

  private async insertCheckout(params: {
    readonly brandId: string;
    readonly createdBy: string;
    readonly holdExpiresAt: Date;
    readonly totalAmount: string;
    /** Hợp đồng khung hiện hành lúc tạo phiên (FR-SLT-49, ADR-0013). */
    readonly agreementVersionId?: string;
    readonly maxHeldSlots?: number;
    /** Mốc tính slot còn đang giữ (FR-SLT-56) — cùng mốc với holdExpiresAt của phiên mới. */
    readonly now: Date;
    readonly items: CheckoutCreateItemData[];
  }): Promise<
    | { checkout: RentalCheckoutRecord; items: SlotRentalRecord[] }
    | { occupied: true }
    | { holdLimitReached: true }
  > {
    return this.db.transaction().execute(async (tx) => {
      // FR-SLT-56 (ADR-0014): Khóa advisory theo thương hiệu để chống race condition giữ chỗ
      await sql`SELECT pg_advisory_xact_lock(hashtext(${'brand_hold_slots:' + params.brandId}))`.execute(
        tx,
      );

      if (params.maxHeldSlots !== undefined) {
        const heldRow = await tx
          .selectFrom('slot_rentals as sr')
          .innerJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
          .select((eb) => eb.fn.count<string>('sr.id').as('count'))
          .where('rc.brand_id', '=', params.brandId)
          .where('rc.paid_at', 'is', null)
          .where('rc.cancelled_at', 'is', null)
          .where('rc.hold_expires_at', '>', params.now)
          .executeTakeFirstOrThrow();

        const currentHeld = Number(heldRow.count);
        if (currentHeld + params.items.length > params.maxHeldSlots) {
          return { holdLimitReached: true };
        }
      }

      const slotIds = params.items.map((i) => i.slotId);
      await assertSlotsInService(slotIds, tx);
      await lockSlotsForHold(slotIds, tx);

      // Chống chồng lấn: Kiểm tra bất kỳ slot nào đã có rental blocking status. Khóa slot ở trên đã
      // xếp hàng các phiên cùng slot, nên chỉ cần đọc — không khóa thêm dòng hóa đơn (khóa đó có thể
      // chéo với đổi slot, vốn khóa hóa đơn trước rồi mới khóa slot).
      const existing = await tx
        .selectFrom('slot_rentals')
        .select('slot_id')
        .where('slot_id', 'in', slotIds)
        .where('status', 'in', BLOCKING_STATUSES)
        .execute();

      if (existing.length > 0) {
        return { occupied: true };
      }

      const checkoutRow = await tx
        .insertInto('rental_checkouts')
        .values({
          brand_id: params.brandId,
          currency: 'VND',
          total_amount: params.totalAmount,
          hold_expires_at: params.holdExpiresAt,
          created_by: params.createdBy,
          agreement_version_id: params.agreementVersionId ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      // Chèn theo thứ tự slot cố định, cùng thứ tự với lockSlotsForHold.
      const ordered = [...params.items].sort((a, b) => a.slotId.localeCompare(b.slotId));
      for (const item of ordered) {
        await tx
          .insertInto('slot_rentals')
          .values({
            slot_id: item.slotId,
            brand_id: params.brandId,
            checkout_id: checkoutRow.id,
            created_by: params.createdBy,
            status: 'DRAFT',
            starts_at: item.startsAt,
            ends_at: item.endsAt,
            currency: 'VND',
            rental_package_id: item.rentalPackageId,
            storage_plan_id: item.storagePlanId,
            duration_months: item.durationMonths,
            monthly_rent_price: item.monthlyRentPrice,
            discount_percent: item.discountPercent,
            storage_monthly_price: item.storageMonthlyPrice,
            storage_coverage_percent: item.storageCoveragePercent,
            storage_coverage_cap: item.storageCoverageCap,
            rent_amount: item.rentAmount,
            storage_amount: item.storageAmount,
            grace_fee_per_day: item.graceFeePerDay,
            total_amount: item.totalAmount,
          })
          .execute();
      }

      // Read back all created rentals with machine_id and hold_expires_at
      const rentalRows = await tx
        .selectFrom('slot_rentals as sr')
        .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
        .leftJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
        .selectAll('sr')
        .select(['ms.machine_id', 'rc.hold_expires_at'])
        .select(productLockExpr(sql`now()`).as('product_lock'))
        .where('sr.checkout_id', '=', checkoutRow.id)
        .orderBy('sr.created_at', 'asc')
        .execute();

      return {
        checkout: {
          id: checkoutRow.id,
          brandId: checkoutRow.brand_id,
          currency: checkoutRow.currency,
          totalAmount: checkoutRow.total_amount,
          holdExpiresAt: checkoutRow.hold_expires_at,
          paidAt: checkoutRow.paid_at,
          cancelledAt: checkoutRow.cancelled_at,
          createdBy: checkoutRow.created_by,
          createdAt: checkoutRow.created_at,
          agreementVersionId: checkoutRow.agreement_version_id ?? null,
        },
        items: rentalRows.map(toRecord),
      };
    });
  }

  async findProductById(
    id: string,
  ): Promise<{ id: string; brandId: string; status: string; defaultPrice: string } | null> {
    const row = await this.db
      .selectFrom('fragrance_products')
      .select(['id', 'brand_id', 'status', 'default_price'])
      .where('id', '=', id)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      brandId: row.brand_id,
      status: row.status,
      defaultPrice: String(row.default_price),
    };
  }

  /**
   * ADR-0035 mục 2: khóa dòng máy rồi dòng slot — cùng thứ tự với mở và đóng phiếu nạp
   * (`InvQueries.lockSlotAndMachine`) để đổi sản phẩm và mở phiếu không lọt nhau, không khóa chéo.
   */
  async lockSlotForProductChange(slotId: string, tx: Executor): Promise<void> {
    const slot = await tx
      .selectFrom('machine_slots')
      .select('machine_id')
      .where('id', '=', slotId)
      .executeTakeFirst();
    if (!slot) return;
    await tx
      .selectFrom('machines')
      .select('id')
      .where('id', '=', slot.machine_id)
      .forUpdate()
      .execute();
    await tx
      .selectFrom('machine_slots')
      .select('id')
      .where('id', '=', slotId)
      .forUpdate()
      .execute();
  }

  /** ADR-0035 mục 1: lý do khóa đổi sản phẩm, tính theo `now` của máy chủ. */
  async findProductLock(id: string, now: Date, executor: Executor): Promise<ProductLock | null> {
    const row = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .select(productLockExpr(now).as('product_lock'))
      .where('sr.id', '=', id)
      .executeTakeFirst();
    return row?.product_lock ?? null;
  }

  /** Dữ kiện cho thông báo đổi sản phẩm gửi kho (ADR-0035 mục 4). */
  async findProductChangeContext(
    id: string,
    fromProductId: string,
    toProductId: string,
    executor: Executor,
  ): Promise<{
    machineName: string;
    slotNumber: number;
    brandName: string;
    fromName: string;
    toName: string;
  }> {
    const slot = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .innerJoin('machines as m', 'm.id', 'ms.machine_id')
      .innerJoin('brands as b', 'b.id', 'sr.brand_id')
      .select(['m.display_name', 'ms.slot_number', 'b.name as brand_name'])
      .where('sr.id', '=', id)
      .executeTakeFirstOrThrow();
    const products = await executor
      .selectFrom('fragrance_products')
      .select(['id', 'name'])
      .where('id', 'in', [fromProductId, toProductId])
      .execute();
    const nameOf = (productId: string) => products.find((p) => p.id === productId)?.name ?? '—';
    return {
      machineName: slot.display_name,
      slotNumber: slot.slot_number,
      brandName: slot.brand_name,
      fromName: nameOf(fromProductId),
      toName: nameOf(toProductId),
    };
  }

  /** Gán sản phẩm kèm giá của sản phẩm trong cùng một câu lệnh (ADR-0023). */
  async updateProduct(
    scope: BrandScope,
    id: string,
    fragranceProductId: string,
    pricePerSpray: string,
    now: Date,
    executor: Executor = this.db,
  ): Promise<SlotRentalRecord | null> {
    await executor
      .updateTable('slot_rentals')
      .set({
        fragrance_product_id: fragranceProductId,
        product_assigned_at: now,
        price_per_spray: pricePerSpray,
        updated_at: now,
      })
      .where('id', '=', id)
      .where(brandScopedByColumn(scope, 'brand_id'))
      .execute();

    return this.findById(scope, id, executor);
  }

  /** Giá riêng của slot — chỉ còn dùng cho hàng thanh lý (FR-EXP-18, ADR-0023). */
  async updatePricePerSpray(
    scope: BrandScope,
    id: string,
    pricePerSpray: string,
  ): Promise<SlotRentalRecord | null> {
    await this.db
      .updateTable('slot_rentals')
      .set({ price_per_spray: pricePerSpray, updated_at: new Date() })
      .where('id', '=', id)
      .where(brandScopedByColumn(scope, 'brand_id'))
      .execute();

    return this.findById(scope, id);
  }

  /** Khóa phiên thanh toán FOR UPDATE (dùng trong transaction thanh toán / webhook). */
  async lockCheckoutById(
    id: string,
    executor: Executor = this.db,
  ): Promise<RentalCheckoutRecord | null> {
    const row = await executor
      .selectFrom('rental_checkouts')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      brandId: row.brand_id,
      currency: row.currency,
      totalAmount: row.total_amount,
      holdExpiresAt: row.hold_expires_at,
      paidAt: row.paid_at,
      cancelledAt: row.cancelled_at,
      createdBy: row.created_by,
      createdAt: row.created_at,
      agreementVersionId: row.agreement_version_id ?? null,
    };
  }

  /** Tra cứu phiên thanh toán không khóa (không lọc scope). */
  async findCheckoutRecordById(
    id: string,
    executor: Executor = this.db,
  ): Promise<RentalCheckoutRecord | null> {
    const row = await executor
      .selectFrom('rental_checkouts')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();

    if (!row) return null;
    return {
      id: row.id,
      brandId: row.brand_id,
      currency: row.currency,
      totalAmount: row.total_amount,
      holdExpiresAt: row.hold_expires_at,
      paidAt: row.paid_at,
      cancelledAt: row.cancelled_at,
      createdBy: row.created_by,
      createdAt: row.created_at,
      agreementVersionId: row.agreement_version_id ?? null,
    };
  }

  /** Lấy danh sách mọi hóa đơn của một phiên thanh toán. */
  async findRentalsByCheckoutId(
    checkoutId: string,
    executor: Executor = this.db,
  ): Promise<SlotRentalRecord[]> {
    const rows = await executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .leftJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
      .selectAll('sr')
      .select(['ms.machine_id', 'rc.hold_expires_at'])
      .select(productLockExpr(sql`now()`).as('product_lock'))
      .where('sr.checkout_id', '=', checkoutId)
      .orderBy('sr.created_at', 'asc')
      .execute();

    return rows.map(toRecord);
  }

  /** Khóa công tắc slot khi tạo yêu cầu thanh toán, kể cả checkout đã mở từ trước. */
  async assertCheckoutSlotsEnabled(checkoutId: string, executor: Executor): Promise<void> {
    const slots = await executor
      .selectFrom('machine_slots')
      .select(['admin_enabled', 'status'])
      .where('id', 'in', (eb) =>
        eb.selectFrom('slot_rentals').select('slot_id').where('checkout_id', '=', checkoutId),
      )
      .orderBy('id')
      .forShare()
      .execute();
    if (
      !slots.length ||
      slots.some((s) => !s.admin_enabled || s.status === 'DISABLED' || s.status === 'MAINTENANCE')
    )
      throw invalidField('slotId', 'slt.slotNotForRent');
  }

  /** Kiểm lại phần phí đã chốt sau khi khóa; QR cũ không được thu phần đã bị thu/miễn nơi khác. */
  async canCollectCheckoutGraceFees(checkoutId: string, tx: Executor): Promise<boolean> {
    await tx
      .selectFrom('rental_grace_fees')
      .select('id')
      .where('renewal_checkout_id', '=', checkoutId)
      .orderBy('id')
      .forUpdate()
      .execute();
    const { rows } = await sql<{ valid: boolean }>`
      select (select coalesce(sum(grace_fee_amount),0) from slot_rentals where checkout_id=${checkoutId}) =
        (select coalesce(sum(f.renewal_amount),0) from rental_grace_fees f
          where f.renewal_checkout_id=${checkoutId} and f.waived_at is null
            and f.renewal_amount <= f.amount - (select coalesce(sum(a.amount),0) from brand_payout_grace_fees a where a.rental_grace_fee_id=f.id)) as valid
    `.execute(tx);
    return rows[0]?.valid ?? false;
  }

  /** Cập nhật paid_at cho phiên thanh toán. */
  async markCheckoutPaid(
    checkoutId: string,
    paidAt: Date,
    executor: Executor = this.db,
  ): Promise<void> {
    await executor
      .updateTable('rental_checkouts')
      .set({ paid_at: paidAt, updated_at: new Date() })
      .where('id', '=', checkoutId)
      .execute();
  }

  /** Cập nhật paid_at và invoice_number cho từng hóa đơn của phiên. */
  async markRentalPaid(
    rentalId: string,
    paidAt: Date,
    invoiceNumber: string,
    executor: Executor = this.db,
  ): Promise<void> {
    await executor
      .updateTable('slot_rentals')
      .set({
        paid_at: paidAt,
        invoice_number: invoiceNumber,
        updated_at: new Date(),
      })
      .where('id', '=', rentalId)
      .execute();
  }

  /**
   * FR-SLT-39: Tìm danh sách ID các phiên quá hạn giữ chỗ chưa thanh toán.
   * Dùng đúng partial index idx_checkouts_unpaid_hold (hold_expires_at).
   */
  async findExpiredCheckoutIds(
    now: Date,
    limit = 100,
    executor: Executor = this.db,
  ): Promise<string[]> {
    const rows = await executor
      .selectFrom('rental_checkouts')
      .select('id')
      .where('paid_at', 'is', null)
      .where('cancelled_at', 'is', null)
      .where('hold_expires_at', '<=', now)
      .orderBy('hold_expires_at', 'asc')
      .limit(limit)
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * FR-SLT-39: Hủy phiên thanh toán và toàn bộ hóa đơn của phiên trong cùng transaction.
   */
  async cancelCheckoutAndRentals(
    checkoutId: string,
    cancelledAt: Date,
    executor: Executor = this.db,
  ): Promise<void> {
    await executor
      .updateTable('rental_checkouts')
      .set({
        cancelled_at: cancelledAt,
        updated_at: cancelledAt,
      })
      .where('id', '=', checkoutId)
      .execute();

    await executor
      .updateTable('slot_rentals')
      .set({
        status: 'CANCELLED',
        cancelled_at: cancelledAt,
        updated_at: cancelledAt,
      })
      .where('checkout_id', '=', checkoutId)
      .execute();
  }

  /**
   * FR-USR-07 (ADR-0013): kiểm tra tài khoản người gọi có bản ghi email_verifications mà chưa xác minh không.
   * Chỉ chặn khi CÓ bản ghi và verified_at là NULL (tài khoản tự đăng ký).
   * Tài khoản do Super Admin tạo (không có bản ghi email_verifications) không bị chặn.
   */
  async hasUnverifiedEmailRecord(userId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('email_verifications')
      .select('id')
      .where('user_id', '=', userId)
      .where('verified_at', 'is', null)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** FR-SLT-48 (ADR-0013): phiên bản hợp đồng khung hiện hành — tối đa một (uq_agreement_version_current). */
  async findCurrentAgreementVersion(
    executor: Executor = this.db,
  ): Promise<AgreementVersionRecord | null> {
    const row = await executor
      .selectFrom('agreement_versions')
      .select(AGREEMENT_VERSION_COLUMNS)
      .where('is_current', '=', true)
      .executeTakeFirst();
    return row ? toAgreementVersion(row) : null;
  }

  /**
   * FR-SLT-48 (ADR-0013): liệt kê mọi phiên bản hợp đồng khung (nháp + đã công bố), mới nhất trước,
   * kèm số thương hiệu đã đồng ý từng phiên bản (kind = FRAMEWORK).
   */
  async listAgreementVersions(
    executor: Executor = this.db,
  ): Promise<AgreementVersionWithStatsRecord[]> {
    const rows = await executor
      .selectFrom('agreement_versions as av')
      .leftJoin('agreement_acceptances as aa', (join) =>
        join.onRef('aa.agreement_version_id', '=', 'av.id').on('aa.kind', '=', 'FRAMEWORK'),
      )
      .select([
        'av.id',
        'av.version',
        'av.title',
        'av.content',
        'av.content_hash',
        'av.is_current',
        'av.published_at',
        'av.created_at',
        sql<string>`count(distinct aa.brand_id)`.as('accepted_brand_count'),
      ])
      .groupBy([
        'av.id',
        'av.version',
        'av.title',
        'av.content',
        'av.content_hash',
        'av.is_current',
        'av.published_at',
        'av.created_at',
      ])
      .orderBy('av.created_at', 'desc')
      .orderBy('av.id', 'desc')
      .execute();

    return rows.map((row) => ({
      ...toAgreementVersion(row),
      acceptedBrandCount: Number(row.accepted_brand_count ?? 0),
    }));
  }

  /** FR-SLT-48 (ADR-0013): tìm phiên bản hợp đồng khung theo mã version. */
  async findAgreementVersionByVersion(
    version: string,
    executor: Executor = this.db,
  ): Promise<AgreementVersionRecord | null> {
    const row = await executor
      .selectFrom('agreement_versions')
      .select(AGREEMENT_VERSION_COLUMNS)
      .where('version', '=', version)
      .executeTakeFirst();
    return row ? toAgreementVersion(row) : null;
  }

  /** FR-SLT-48 (ADR-0013): khóa bản ghi phiên bản hợp đồng khung FOR UPDATE khi công bố. */
  async lockAgreementVersionByVersion(
    version: string,
    executor: Executor = this.db,
  ): Promise<AgreementVersionRecord | null> {
    const row = await executor
      .selectFrom('agreement_versions')
      .select(AGREEMENT_VERSION_COLUMNS)
      .where('version', '=', version)
      .forUpdate()
      .executeTakeFirst();
    return row ? toAgreementVersion(row) : null;
  }

  /** FR-SLT-48 (ADR-0013): tạo phiên bản hợp đồng khung ở trạng thái nháp (is_current = false, published_at = null). */
  async insertAgreementVersion(
    params: {
      version: string;
      title: string;
      content: string;
      contentHash: string;
      createdBy: string;
    },
    executor: Executor = this.db,
  ): Promise<AgreementVersionRecord> {
    const row = await executor
      .insertInto('agreement_versions')
      .values({
        version: params.version,
        title: params.title,
        content: params.content,
        content_hash: params.contentHash,
        is_current: false,
        published_at: null,
        created_by: params.createdBy,
      })
      .returning(AGREEMENT_VERSION_COLUMNS)
      .executeTakeFirstOrThrow();
    return toAgreementVersion(row);
  }

  /**
   * FR-SLT-48 (ADR-0013): hạ phiên bản đang hiện hành (is_current = true -> false) trước khi đặt
   * phiên bản mới làm hiện hành để không vi phạm partial unique index `uq_agreement_version_current`.
   */
  async clearCurrentAgreementVersion(
    now: Date,
    executor: Executor = this.db,
  ): Promise<AgreementVersionRecord | null> {
    const row = await executor
      .updateTable('agreement_versions')
      .set({
        is_current: false,
        updated_at: now,
      })
      .where('is_current', '=', true)
      .returning(AGREEMENT_VERSION_COLUMNS)
      .executeTakeFirst();
    return row ? toAgreementVersion(row) : null;
  }

  /** FR-SLT-48 (ADR-0013): công bố phiên bản nháp thành phiên bản hiện hành duy nhất. */
  async publishAgreementVersionById(
    id: string,
    publishedAt: Date,
    executor: Executor = this.db,
  ): Promise<AgreementVersionRecord> {
    const row = await executor
      .updateTable('agreement_versions')
      .set({
        is_current: true,
        published_at: publishedAt,
        updated_at: publishedAt,
      })
      .where('id', '=', id)
      .returning(AGREEMENT_VERSION_COLUMNS)
      .executeTakeFirstOrThrow();
    return toAgreementVersion(row);
  }

  /** FR-SLT-48 (ADR-0013): đếm số thương hiệu đã đồng ý một phiên bản hợp đồng khung. */
  async countFrameworkAcceptances(
    agreementVersionId: string,
    executor: Executor = this.db,
  ): Promise<number> {
    const row = await executor
      .selectFrom('agreement_acceptances')
      .select((eb) => eb.fn.count<string>('brand_id').distinct().as('count'))
      .where('agreement_version_id', '=', agreementVersionId)
      .where('kind', '=', 'FRAMEWORK')
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  /** FR-SLT-49 (ADR-0013): lần thương hiệu đồng ý một phiên bản hợp đồng khung. */
  async findFrameworkAcceptance(
    brandId: string,
    agreementVersionId: string,
  ): Promise<AgreementAcceptanceRecord | null> {
    const row = await this.db
      .selectFrom('agreement_acceptances')
      .select(AGREEMENT_ACCEPTANCE_COLUMNS)
      .where('brand_id', '=', brandId)
      .where('agreement_version_id', '=', agreementVersionId)
      .where('kind', '=', 'FRAMEWORK')
      .executeTakeFirst();
    return row ? toAgreementAcceptance(row) : null;
  }

  /**
   * FR-SLT-49 (ADR-0013): ghi bằng chứng đồng ý hợp đồng khung. Bảng chỉ cho thêm mới; hai yêu cầu
   * đồng thời thì uq_acceptance_framework giữ một dòng — `created = false` trả lại dòng đã có.
   */
  async insertFrameworkAcceptance(params: {
    brandId: string;
    agreementVersionId: string;
    acceptedBy: string;
    contentHash: string;
    ipAddress: string;
    userAgent: string | null;
  }): Promise<{ acceptance: AgreementAcceptanceRecord; created: boolean }> {
    const row = await this.db
      .insertInto('agreement_acceptances')
      .values({
        brand_id: params.brandId,
        agreement_version_id: params.agreementVersionId,
        accepted_by: params.acceptedBy,
        kind: 'FRAMEWORK',
        content_hash: params.contentHash,
        ip_address: params.ipAddress,
        user_agent: params.userAgent,
      })
      .onConflict((oc) =>
        oc
          .columns(['brand_id', 'agreement_version_id'])
          .where('kind', '=', 'FRAMEWORK')
          .doNothing(),
      )
      .returning(AGREEMENT_ACCEPTANCE_COLUMNS)
      .executeTakeFirst();
    if (row) return { acceptance: toAgreementAcceptance(row), created: true };

    const existing = await this.findFrameworkAcceptance(params.brandId, params.agreementVersionId);
    return { acceptance: existing!, created: false };
  }

  /** FR-SLT-50 (ADR-0013): lần thương hiệu đồng ý phụ lục của một phiên thanh toán. */
  async findAnnexAcceptance(
    rentalCheckoutId: string,
    executor: Executor = this.db,
  ): Promise<AgreementAcceptanceRecord | null> {
    const row = await executor
      .selectFrom('agreement_acceptances')
      .select(AGREEMENT_ACCEPTANCE_COLUMNS)
      .where('rental_checkout_id', '=', rentalCheckoutId)
      .where('kind', '=', 'ANNEX')
      .executeTakeFirst();
    return row ? toAgreementAcceptance(row) : null;
  }

  /**
   * FR-SLT-50 (ADR-0013): ghi bằng chứng đồng ý phụ lục. Bảng chỉ cho thêm mới; hai yêu cầu
   * đồng thời thì uq_acceptance_annex giữ một dòng — `created = false` trả lại dòng đã có.
   */
  async insertAnnexAcceptance(
    params: {
      brandId: string;
      agreementVersionId: string;
      rentalCheckoutId: string;
      acceptedBy: string;
      contentHash: string;
      ipAddress: string;
      userAgent: string | null;
    },
    executor: Executor = this.db,
  ): Promise<{ acceptance: AgreementAcceptanceRecord; created: boolean }> {
    const row = await executor
      .insertInto('agreement_acceptances')
      .values({
        brand_id: params.brandId,
        agreement_version_id: params.agreementVersionId,
        rental_checkout_id: params.rentalCheckoutId,
        accepted_by: params.acceptedBy,
        kind: 'ANNEX',
        content_hash: params.contentHash,
        ip_address: params.ipAddress,
        user_agent: params.userAgent,
      })
      .onConflict((oc) => oc.column('rental_checkout_id').where('kind', '=', 'ANNEX').doNothing())
      .returning(AGREEMENT_ACCEPTANCE_COLUMNS)
      .executeTakeFirst();
    if (row) return { acceptance: toAgreementAcceptance(row), created: true };

    const existing = await this.findAnnexAcceptance(params.rentalCheckoutId, executor);
    return { acceptance: existing!, created: false };
  }

  /**
   * FR-SLT-55 (ADR-0014): Đổi hóa đơn sang slot khác trong cùng máy khi mua nhầm.
   * Chạy trong transaction với SELECT ... FOR UPDATE trên cả hai slot và hóa đơn.
   */
  async swapSlotTx(params: SwapSlotParams): Promise<SwapSlotResult> {
    try {
      return await this.swapSlotInTx(params);
    } catch (error) {
      // Checkout của thương hiệu khác giữ slot đích cùng lúc: checkout không khoá machine_slots nên
      // hai bên cùng qua bước kiểm tra, ràng buộc CSDL chặn bên tới sau — trả SLOT_OCCUPIED, không 500.
      if (isSlotHoldConflict(error)) return { occupied: true };
      throw error;
    }
  }

  private async swapSlotInTx(params: SwapSlotParams): Promise<SwapSlotResult> {
    return this.db.transaction().execute(async (tx) => {
      await assertSlotsInService(
        [params.targetSlotId],
        tx,
        () => new AppError('SLOT_SWAP_NOT_ALLOWED', 'slt.slotSwapNotAllowed'),
      );
      const rental = await tx
        .selectFrom('slot_rentals as sr')
        .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
        .selectAll('sr')
        .select(['ms.machine_id', 'ms.slot_number'])
        .where('sr.id', '=', params.rentalId)
        .forUpdate()
        .executeTakeFirst();

      if (!rental || rental.brand_id !== params.brandId) {
        return { notFound: true };
      }

      if (params.targetSlotId === rental.slot_id) {
        return { notAllowed: 'slt.slotSwapNotAllowed' };
      }

      // Khóa cả hai slot theo thứ tự UUID tăng dần để chống deadlock khi có các giao dịch hoán đổi chéo nhau
      const slotIds = [rental.slot_id, params.targetSlotId].sort();
      const lockedSlots = await tx
        .selectFrom('machine_slots')
        .selectAll()
        .where('id', 'in', slotIds)
        .orderBy('id', 'asc')
        .forUpdate()
        .execute();

      const currentSlot = lockedSlots.find((s) => s.id === rental.slot_id);
      const targetSlot = lockedSlots.find((s) => s.id === params.targetSlotId);

      if (!targetSlot || !currentSlot) {
        return { notFound: true };
      }

      if (targetSlot.machine_id !== rental.machine_id) {
        return { notAllowed: 'slt.slotSwapDifferentMachine' };
      }

      if (
        targetSlot.monthly_rent_price === null ||
        rental.monthly_rent_price === null ||
        Number(targetSlot.monthly_rent_price) !== Number(rental.monthly_rent_price)
      ) {
        return { notAllowed: 'slt.slotSwapDifferentPrice' };
      }

      if (rental.swapped_from_slot_id !== null) {
        return { notAllowed: 'slt.slotSwapAlreadySwapped' };
      }

      if (rental.status !== 'DRAFT') {
        return { notAllowed: 'slt.slotSwapNotDraft' };
      }

      if (!rental.paid_at) {
        return { notAllowed: 'slt.slotSwapUnpaid' };
      }

      const windowMs = params.swapWindowHours * 3600 * 1000;
      if (params.now.getTime() - new Date(rental.paid_at).getTime() > windowMs) {
        return { notAllowed: 'slt.slotSwapTimeExpired' };
      }

      if (currentSlot.active_bottle_id) {
        return { notAllowed: 'slt.slotSwapBottleInstalled' };
      }

      // Slot đích còn chào thuê theo cùng tiêu chí với listAvailableSlots (FR-SLT-19): chỉ loại slot
      // DISABLED (đã xóa). KHÔNG đòi status = 'AVAILABLE' — đó là trạng thái vận hành, chỉ có khi slot
      // đã có hóa đơn hiệu lực và chai đang lắp (FR-MCH-16).
      if (
        !targetSlot.admin_enabled ||
        targetSlot.status === 'DISABLED' ||
        targetSlot.status === 'MAINTENANCE'
      ) {
        return { notAllowed: 'slt.slotSwapNotAllowed' };
      }

      if (targetSlot.active_bottle_id !== null) {
        return { occupied: true };
      }

      const blocking = await tx
        .selectFrom('slot_rentals')
        .select('id')
        .where('slot_id', '=', params.targetSlotId)
        .where('status', 'in', BLOCKING_STATUSES)
        .executeTakeFirst();

      if (blocking) {
        return { occupied: true };
      }

      // Cập nhật slot mới cho hóa đơn, lưu dấu slot cũ (FR-SLT-55, ADR-0014)
      await tx
        .updateTable('slot_rentals')
        .set({
          slot_id: params.targetSlotId,
          swapped_from_slot_id: rental.slot_id,
          swapped_at: params.now,
          updated_at: params.now,
        })
        .where('id', '=', params.rentalId)
        .execute();

      // Slot cũ được giải phóng ngay khi hóa đơn rời đi (chiếm dụng do slot_rentals quyết định).
      // Không đổi machine_slots.status: trạng thái vận hành thuộc MCH (FR-MCH-16).

      const updatedRow = await tx
        .selectFrom('slot_rentals as sr')
        .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
        .leftJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
        .selectAll('sr')
        .select(['ms.machine_id', 'rc.hold_expires_at'])
        .select(productLockExpr(sql`now()`).as('product_lock'))
        .where('sr.id', '=', params.rentalId)
        .executeTakeFirstOrThrow();

      return { success: true, updated: toRecord(updatedRow) };
    });
  }

  /**
   * FR-EXP-23: Báo không gia hạn, lấy hàng về (ADR-0014). Chỉ ghi khi hóa đơn còn ACTIVE/EXPIRING và
   * chưa tới endsAt ngay tại lúc UPDATE — trả null nếu điều kiện đã đổi sau bước kiểm tra của service.
   */
  async requestNonRenewal(
    params: {
      rentalId: string;
      brandId: string;
      requestedBy: string;
      returnMethod: BottleReturnMethod;
      now: Date;
    },
    executor: Executor = this.db,
  ): Promise<SlotRentalRecord | null> {
    const result = await executor
      .updateTable('slot_rentals')
      .set({
        non_renewal_requested_at: params.now,
        non_renewal_requested_by: params.requestedBy,
        return_method: params.returnMethod,
        updated_at: params.now,
      })
      .where('id', '=', params.rentalId)
      .where('brand_id', '=', params.brandId)
      .where('status', 'in', NON_RENEWAL_STATUSES)
      .where('ends_at', '>', params.now)
      .executeTakeFirst();
    if (result.numUpdatedRows === 0n) return null;

    const row = await this.selectColumns(
      this.base({ kind: 'BRAND', brandId: params.brandId }, executor).where(
        'sr.id',
        '=',
        params.rentalId,
      ),
    ).executeTakeFirstOrThrow();
    return toRecord(row);
  }

  /** FR-EXP-24: Rút lại việc báo không gia hạn (ADR-0014). Cùng điều kiện ghi với requestNonRenewal. */
  async withdrawNonRenewal(params: {
    rentalId: string;
    brandId: string;
    now: Date;
  }): Promise<SlotRentalRecord | null> {
    const result = await this.db
      .updateTable('slot_rentals')
      .set({
        non_renewal_requested_at: null,
        non_renewal_requested_by: null,
        return_method: null,
        updated_at: params.now,
      })
      .where('id', '=', params.rentalId)
      .where('brand_id', '=', params.brandId)
      .where('status', 'in', NON_RENEWAL_STATUSES)
      .where('ends_at', '>', params.now)
      .executeTakeFirst();
    if (result.numUpdatedRows === 0n) return null;

    const row = await this.selectColumns(
      this.base({ kind: 'BRAND', brandId: params.brandId }).where('sr.id', '=', params.rentalId),
    ).executeTakeFirstOrThrow();
    return toRecord(row);
  }

  /**
   * Khóa một hóa đơn để xử lý kích hoạt (FR-SLT-24, FR-SLT-42).
   */
  async lockRentalForActivation(rentalId: string, executor: Executor = this.db) {
    return executor
      .selectFrom('slot_rentals')
      .selectAll()
      .where('id', '=', rentalId)
      .forUpdate()
      .executeTakeFirst();
  }

  /**
   * Chuyển hóa đơn sang ACTIVE và cập nhật starts_at, ends_at (FR-SLT-24, FR-SLT-42).
   */
  async activateRental(
    rentalId: string,
    startsAt: Date,
    endsAt: Date,
    now: Date,
    executor: Executor = this.db,
  ) {
    return executor
      .updateTable('slot_rentals')
      .set({
        status: 'ACTIVE',
        starts_at: startsAt,
        ends_at: endsAt,
        updated_at: now,
      })
      .where('id', '=', rentalId)
      .returningAll()
      .executeTakeFirst();
  }

  /**
   * Tìm các hóa đơn DRAFT đã thanh toán quá hạn RENTAL_MAX_STOCKING_DAYS chưa nạp chai (FR-SLT-42).
   */
  async findOverdueStockingRentalIds(
    cutoff: Date,
    batchSize: number,
    executor: Executor = this.db,
  ): Promise<string[]> {
    const rows = await executor
      .selectFrom('slot_rentals')
      .select('id')
      .where('status', '=', 'DRAFT')
      .where('paid_at', 'is not', null)
      .where(sql<boolean>`${stockingSince('slot_rentals.id', 'slot_rentals.paid_at')} < ${cutoff}`)
      .where(sql<boolean>`not ${relocationPending('slot_rentals.id')}`)
      .where('previous_rental_id', 'is', null)
      .orderBy('paid_at', 'asc')
      .limit(batchSize)
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * Kiểm tra hóa đơn đã có thông báo kích hoạt hay chưa (chống gửi trùng thông báo).
   */
  async hasActivationNotification(
    rentalId: string,
    executor: Executor = this.db,
  ): Promise<boolean> {
    const row = await executor
      .selectFrom('notifications')
      .select('id')
      .where('reference_id', '=', rentalId)
      .where('type', '=', 'RENTAL_ACTIVE')
      .limit(1)
      .executeTakeFirst();
    return !!row;
  }

  /**
   * FR-EXP-05: Tìm các hóa đơn ACTIVE có ends_at <= cutoff để chuyển EXPIRING.
   */
  async findExpiringRentalIds(
    cutoff: Date,
    batchSize: number,
    executor: Executor = this.db,
  ): Promise<string[]> {
    const rows = await executor
      .selectFrom('slot_rentals')
      .select('id')
      .where('status', '=', 'ACTIVE')
      .where('ends_at', '<=', cutoff)
      .where(sql<boolean>`not ${relocationInProgress('slot_rentals.id')}`)
      .orderBy('ends_at', 'asc')
      .limit(batchSize)
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * FR-EXP-05: Chuyển hóa đơn ACTIVE sang EXPIRING.
   */
  async transitionToExpiring(
    rentalId: string,
    cutoff: Date,
    now: Date,
    executor: Executor = this.db,
  ) {
    return (
      executor
        .updateTable('slot_rentals')
        .set({ status: 'EXPIRING', updated_at: now })
        .where('id', '=', rentalId)
        .where('status', '=', 'ACTIVE')
        // Hạn có thể vừa được cộng ngày bù (FR-SLT-58), hoặc máy vừa bị báo gỡ (FR-SLT-59).
        .where('ends_at', '<=', cutoff)
        .where(sql<boolean>`not ${relocationInProgress('slot_rentals.id')}`)
        .returningAll()
        .executeTakeFirst()
    );
  }

  /**
   * FR-EXP-01, FR-EXP-02, FR-EXP-03: Tìm các hóa đơn cần gửi thông báo T-7 hoặc T-3.
   * Lấy kèm thông tin slot, máy để gộp thông báo theo thương hiệu.
   */
  async findDueNoticeRentals(cutoff: Date, batchSize: number, executor: Executor = this.db) {
    return executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .innerJoin('machines as m', 'm.id', 'ms.machine_id')
      .leftJoin('fragrance_products as fp', 'fp.id', 'sr.fragrance_product_id')
      .select([
        'sr.id',
        'sr.brand_id',
        'sr.slot_id',
        'sr.status',
        'sr.ends_at',
        'sr.invoice_number',
        'sr.non_renewal_requested_at',
        'ms.slot_number',
        'm.display_name as machine_display_name',
        'fp.name as product_name',
      ])
      .where('sr.status', 'in', ['ACTIVE', 'EXPIRING'])
      .where('sr.ends_at', '<=', cutoff)
      .where(sql<boolean>`not ${relocationInProgress('sr.id')}`)
      .orderBy('sr.ends_at', 'asc')
      .limit(batchSize)
      .execute();
  }

  /**
   * Chống gửi trùng thông báo (theo brandId và referenceId).
   */
  async hasNoticeNotification(
    brandId: string,
    referenceId: string,
    executor: Executor = this.db,
  ): Promise<boolean> {
    const row = await executor
      .selectFrom('notifications')
      .select('id')
      .where('brand_id', '=', brandId)
      .where('reference_id', '=', referenceId)
      .limit(1)
      .executeTakeFirst();
    return !!row;
  }

  /**
   * FR-EXP-06, FR-EXP-25: Tìm các hóa đơn hết hạn để chuyển GRACE hoặc RENEWED (khi ends_at <= now).
   */
  async findRentalsEnteringGrace(
    now: Date,
    batchSize: number,
    executor: Executor = this.db,
  ): Promise<string[]> {
    const rows = await executor
      .selectFrom('slot_rentals')
      .select('id')
      .where('status', 'in', ['ACTIVE', 'EXPIRING'])
      .where('ends_at', '<=', now)
      .where(sql<boolean>`not ${relocationInProgress('slot_rentals.id')}`)
      .orderBy('ends_at', 'asc')
      .limit(batchSize)
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * FR-SLT-12, FR-EXP-13: Tìm hóa đơn gia hạn đã thanh toán cho một hóa đơn cũ.
   */
  async findPaidRenewalRental(previousRentalId: string, executor: Executor = this.db) {
    return executor
      .selectFrom('slot_rentals')
      .selectAll()
      .where('previous_rental_id', '=', previousRentalId)
      .where('paid_at', 'is not', null)
      .where('status', 'in', ['DRAFT', 'ACTIVE'])
      .executeTakeFirst();
  }

  /**
   * FR-EXP-06, FR-EXP-07: Chuyển hóa đơn sang GRACE và gán grace_ends_at mặc định.
   */
  async transitionToGrace(
    rentalId: string,
    graceEndsAt: Date,
    now: Date,
    executor: Executor = this.db,
  ) {
    return executor
      .updateTable('slot_rentals')
      .set({
        status: 'GRACE',
        grace_ends_at: graceEndsAt,
        updated_at: now,
      })
      .where('id', '=', rentalId)
      .where('status', 'in', ['ACTIVE', 'EXPIRING'])
      .returningAll()
      .executeTakeFirst();
  }

  /**
   * FR-SLT-12, FR-EXP-13: Chuyển H1 sang RENEWED và H2 sang ACTIVE trong cùng một transaction.
   */
  async transitionToRenewed(
    oldRentalId: string,
    newRentalId: string,
    startsAt: Date,
    endsAt: Date,
    now: Date,
    executor: Executor = this.db,
  ) {
    const oldRental = await executor
      .updateTable('slot_rentals')
      .set({
        status: 'RENEWED',
        updated_at: now,
      })
      .where('id', '=', oldRentalId)
      .returningAll()
      .executeTakeFirst();

    const newRental = await executor
      .updateTable('slot_rentals')
      .set({
        status: 'ACTIVE',
        starts_at: startsAt,
        ends_at: endsAt,
        updated_at: now,
      })
      .where('id', '=', newRentalId)
      .returningAll()
      .executeTakeFirst();

    return { oldRental, newRental };
  }

  /**
   * FR-EXP-07: Platform Super Admin cập nhật ngày kết thúc ân hạn cho từng hóa đơn.
   */
  async updateGracePeriodEndDate(
    rentalId: string,
    graceEndsAt: Date,
    now: Date,
    executor: Executor = this.db,
  ) {
    return executor
      .updateTable('slot_rentals')
      .set({
        grace_ends_at: graceEndsAt,
        updated_at: now,
      })
      .where('id', '=', rentalId)
      .where('status', '=', 'GRACE')
      .returningAll()
      .executeTakeFirst();
  }

  /**
   * FR-EXP-10: hóa đơn ở GRACE còn thiếu ít nhất một khoảng phí đã tới hạn ghi. Chọn theo phần còn thiếu
   * nên hóa đơn đã ghi đủ không chiếm chỗ trong lô.
   */
  async findRentalsMissingGraceFee(
    now: Date,
    batchSize: number,
    executor: Executor = this.db,
  ): Promise<string[]> {
    const { rows } = await sql<{ id: string }>`
      SELECT r.id
        FROM slot_rentals r
       WHERE ${chargeableInGrace()}
         AND EXISTS (
           SELECT 1
             FROM ${dueGracePeriods(now)} AS p (period_start)
            WHERE NOT EXISTS (
              SELECT 1 FROM rental_grace_fees f
               WHERE f.slot_rental_id = r.id AND f.period_start = p.period_start))
       ORDER BY r.ends_at
       LIMIT ${batchSize}`.execute(executor);
    return rows.map((r) => r.id);
  }

  /**
   * FR-EXP-10: ghi mọi khoảng 24 giờ đã bắt đầu tính tới `until` mà chưa có trong sổ phí, kể cả khoảng bị
   * lỡ. Khoảng bắt đầu lúc thương hiệu bị giữ được miễn ngay (FR-BND-11).
   *
   * Gọi khi đã khóa thương hiệu rồi khóa hóa đơn, TRƯỚC khi hóa đơn rời GRACE và trước khi xóa
   * `brands.suspended_at`.
   *
   * @returns số khoảng vừa ghi
   */
  async recordDueGraceFees(
    target: { readonly rentalId: string } | { readonly brandId: string },
    until: Date,
    tx: Executor,
  ): Promise<number> {
    const scope =
      'rentalId' in target ? sql`r.id = ${target.rentalId}` : sql`r.brand_id = ${target.brandId}`;
    const result = await sql`
      INSERT INTO rental_grace_fees
             (slot_rental_id, brand_id, period_start, amount, waived_at, waived_reason)
      SELECT r.id, r.brand_id, p.period_start, r.grace_fee_per_day,
             CASE WHEN p.period_start >= b.suspended_at THEN ${until}::timestamptz END,
             CASE WHEN p.period_start >= b.suspended_at THEN 'SUSPENDED' END
        FROM slot_rentals r
        JOIN brands b ON b.id = r.brand_id
       CROSS JOIN LATERAL ${dueGracePeriods(until)} AS p (period_start)
       WHERE ${scope}
         AND ${chargeableInGrace()}
      ON CONFLICT (slot_rental_id, period_start) DO NOTHING`.execute(tx);
    return Number(result.numAffectedRows ?? 0);
  }

  /** FR-EXP-11: phí ân hạn của một hóa đơn. Khoản đã miễn không còn dư nợ; phần đã trừ vẫn là đã thu. */
  async graceFeeSummary(
    rentalId: string,
    executor: Executor = this.db,
  ): Promise<{
    days: number;
    accrued: string;
    deducted: string;
    paidViaRenewal: string;
    outstanding: string;
  }> {
    const { rows } = await sql<{
      days: string;
      accrued: string;
      deducted: string;
      paidViaRenewal: string;
      outstanding: string;
    }>`
      SELECT count(*) FILTER (WHERE waived_at IS NULL)                 AS days,
             coalesce(sum(deducted + renewal_paid + outstanding), 0)::numeric(19, 4) AS accrued,
             coalesce(sum(deducted), 0)::numeric(19, 4)               AS deducted,
             coalesce(sum(renewal_paid), 0)::numeric(19, 4) AS "paidViaRenewal",
             coalesce(sum(outstanding), 0)::numeric(19, 4)            AS outstanding
        FROM (
          SELECT f.waived_at,
                 a.deducted,
                 ${renewalPaidFee} as renewal_paid,
                 CASE WHEN f.waived_at IS NULL THEN f.amount - a.deducted - ${renewalPaidFee} ELSE 0 END AS outstanding
            FROM rental_grace_fees f
           CROSS JOIN LATERAL (
             SELECT coalesce(sum(amount), 0) AS deducted
               FROM brand_payout_grace_fees WHERE rental_grace_fee_id = f.id) a
           WHERE f.slot_rental_id = ${rentalId}
        ) fees`.execute(executor);
    const row = rows[0]!;
    return { ...row, days: Number(row.days) };
  }

  /**
   * FR-REV-08: miễn phần còn dư của hóa đơn đã thanh lý mà kỳ ân hạn đã kết thúc trước `closedBefore`.
   * Xét theo lúc hết ân hạn chứ không theo từng khoản: nếu ân hạn kéo sang tháng sau thì phần dư của
   * tháng trước vẫn còn được trừ vào doanh thu của tháng sau.
   */
  async waiveLiquidatedGraceFees(
    closedBefore: Date,
    now: Date,
    tx: Executor,
  ): Promise<{ rentalId: string; brandId: string }[]> {
    const { rows } = await sql<{ slot_rental_id: string; brand_id: string }>`
      UPDATE rental_grace_fees f
         SET waived_at = ${now}, waived_reason = 'LIQUIDATED'
        FROM slot_rentals r
       WHERE r.id = f.slot_rental_id
         -- Hóa đơn có phí chỉ về CLOSED sau khi đã thanh lý.
         AND r.status IN ('LIQUIDATED', 'CLOSED')
         AND coalesce(r.grace_ends_at, r.ends_at) <= ${closedBefore}
         AND f.waived_at IS NULL
         AND f.amount > ${renewalAllocatedFee(now)} + (SELECT coalesce(sum(a.amount), 0)
                           FROM brand_payout_grace_fees a WHERE a.rental_grace_fee_id = f.id)
      RETURNING f.slot_rental_id, f.brand_id`.execute(tx);
    const rentals = new Map(rows.map((r) => [r.slot_rental_id, r.brand_id]));
    return [...rentals].map(([rentalId, brandId]) => ({ rentalId, brandId }));
  }

  /**
   * FR-SLT-12, FR-EXP-12: Tạo checkout gia hạn liên kết với previous_rental_id.
   */
  async createRenewalCheckoutTx(params: {
    readonly brandId: string;
    readonly createdBy: string;
    readonly holdExpiresAt: Date;
    readonly totalAmount: string;
    readonly agreementVersionId?: string;
    readonly maxHeldSlots?: number;
    readonly now: Date;
    readonly previousRentalId: string;
    readonly item: CheckoutCreateItemData & {
      readonly fragranceProductId?: string | null;
      readonly pricePerSpray?: string | null;
    };
  }): Promise<
    | { checkout: RentalCheckoutRecord; item: SlotRentalRecord }
    | { occupied: true }
    | { holdLimitReached: true }
  > {
    return this.db.transaction().execute(async (tx) => {
      if (await this.isBrandHeld(params.brandId, tx))
        throw new AppError('BRAND_SUSPENDED', 'common.brandSuspended');
      await sql`SELECT pg_advisory_xact_lock(hashtext(${'brand_hold_slots:' + params.brandId}))`.execute(
        tx,
      );

      if (params.maxHeldSlots !== undefined) {
        const heldRow = await tx
          .selectFrom('slot_rentals as sr')
          .innerJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
          .select((eb) => eb.fn.count<string>('sr.id').as('count'))
          .where('rc.brand_id', '=', params.brandId)
          .where('rc.paid_at', 'is', null)
          .where('rc.cancelled_at', 'is', null)
          .where('rc.hold_expires_at', '>', params.now)
          .executeTakeFirstOrThrow();

        const currentHeld = Number(heldRow.count);
        if (currentHeld + 1 > params.maxHeldSlots) {
          return { holdLimitReached: true };
        }
      }

      await assertSlotsInService([params.item.slotId], tx);
      // Xếp hàng với phiên giữ chỗ khác trên cùng slot (D-10, xem lockSlotsForHold).
      await lockSlotsForHold([params.item.slotId], tx);

      // Kiểm tra xem slot đã có phiên thanh toán DRAFT khác đang mở không
      const draftHold = await tx
        .selectFrom('slot_rentals as sr')
        .innerJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
        .select('sr.id')
        .where('sr.slot_id', '=', params.item.slotId)
        .where('rc.paid_at', 'is', null)
        .where('rc.cancelled_at', 'is', null)
        .where('rc.hold_expires_at', '>', params.now)
        .executeTakeFirst();

      if (draftHold) {
        return { occupied: true };
      }

      const previous = await this.lockRentalForActivation(params.previousRentalId, tx);
      if (!previous || !['EXPIRING', 'GRACE'].includes(previous.status))
        throw new AppError('RENTAL_NOT_ACTIVE', 'slt.rentalNotActive');
      await this.recordDueGraceFees({ rentalId: params.previousRentalId }, params.now, tx);
      // Khóa phí trước khi tính: job chốt chi trả và gia hạn không được cùng thu một khoản.
      await tx
        .selectFrom('rental_grace_fees')
        .select('id')
        .where('slot_rental_id', '=', params.previousRentalId)
        .orderBy('id')
        .forUpdate()
        .execute();
      const { rows: fees } = await sql<{ id: string; due: string }>`
        select f.id, (f.amount - ${renewalAllocatedFee(params.now)} -
          (select coalesce(sum(a.amount),0) from brand_payout_grace_fees a where a.rental_grace_fee_id=f.id))::numeric(19,4) as due
        from rental_grace_fees f where f.slot_rental_id=${params.previousRentalId} and f.waived_at is null
      `.execute(tx);
      const { rows: totals } = await sql<{ fee: string; total: string }>`
        select sum(x.due)::numeric(19,4) as fee, (${params.totalAmount}::numeric+sum(x.due))::numeric(19,4) as total
        from (select 0::numeric as due union all select greatest(f.amount - ${renewalAllocatedFee(params.now)} -
          (select coalesce(sum(a.amount),0) from brand_payout_grace_fees a where a.rental_grace_fee_id=f.id),0)
          from rental_grace_fees f where f.slot_rental_id=${params.previousRentalId} and f.waived_at is null) x
      `.execute(tx);
      const total = totals[0]!;

      const checkoutRow = await tx
        .insertInto('rental_checkouts')
        .values({
          brand_id: params.brandId,
          currency: 'VND',
          total_amount: total.total,
          hold_expires_at: params.holdExpiresAt,
          created_by: params.createdBy,
          agreement_version_id: params.agreementVersionId ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      for (const fee of fees.filter((f) => Number(f.due) > 0)) {
        await tx
          .updateTable('rental_grace_fees')
          .set({ renewal_checkout_id: checkoutRow.id, renewal_amount: fee.due })
          .where('id', '=', fee.id)
          .execute();
      }

      const rentalRow = await tx
        .insertInto('slot_rentals')
        .values({
          slot_id: params.item.slotId,
          brand_id: params.brandId,
          previous_rental_id: params.previousRentalId,
          rental_package_id: params.item.rentalPackageId,
          storage_plan_id: params.item.storagePlanId,
          duration_months: params.item.durationMonths,
          monthly_rent_price: params.item.monthlyRentPrice,
          discount_percent: params.item.discountPercent,
          storage_monthly_price: params.item.storageMonthlyPrice,
          storage_coverage_percent: params.item.storageCoveragePercent,
          storage_coverage_cap: params.item.storageCoverageCap,
          rent_amount: params.item.rentAmount,
          storage_amount: params.item.storageAmount,
          grace_fee_per_day: params.item.graceFeePerDay,
          grace_fee_amount: total.fee,
          total_amount: total.total,
          starts_at: params.item.startsAt,
          ends_at: params.item.endsAt,
          status: 'DRAFT',
          currency: 'VND',
          created_by: params.createdBy,
          checkout_id: checkoutRow.id,
          fragrance_product_id: params.item.fragranceProductId ?? null,
          price_per_spray: params.item.pricePerSpray ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      const ms = await tx
        .selectFrom('machine_slots')
        .select('machine_id')
        .where('id', '=', params.item.slotId)
        .executeTakeFirstOrThrow();

      return {
        checkout: {
          id: checkoutRow.id,
          brandId: checkoutRow.brand_id,
          currency: checkoutRow.currency,
          totalAmount: checkoutRow.total_amount,
          holdExpiresAt: checkoutRow.hold_expires_at,
          paidAt: checkoutRow.paid_at,
          cancelledAt: checkoutRow.cancelled_at,
          createdBy: checkoutRow.created_by,
          createdAt: checkoutRow.created_at,
          agreementVersionId: checkoutRow.agreement_version_id ?? null,
        },
        item: toRecord({
          ...rentalRow,
          machine_id: ms.machine_id,
          hold_expires_at: checkoutRow.hold_expires_at,
        }),
      };
    });
  }

  /**
   * FR-EXP-14: Tìm các hóa đơn ở GRACE đã quá hạn ân hạn (grace_ends_at < now hoặc ends_at + 7 ngày < now).
   */
  /** Hóa đơn đã khóa đang tạm dừng vì gỡ máy: chưa chọn, hoặc chờ chạy tiếp ở slot mới (FR-SLT-59). */
  async isRelocationInProgress(rentalId: string, tx: Executor): Promise<boolean> {
    const row = await tx
      .selectFrom('slot_rentals')
      .select(relocationInProgress('slot_rentals.id').as('paused'))
      .where('id', '=', rentalId)
      .executeTakeFirst();
    return row?.paused ?? false;
  }

  /** Mốc bắt đầu tính hạn chờ lắp chai của hóa đơn DRAFT; null khi thương hiệu chưa chọn cách xử lý. */
  async stockingStartedAt(rentalId: string, tx: Executor): Promise<Date | null> {
    const row = await tx
      .selectFrom('slot_rentals')
      .select([
        stockingSince('slot_rentals.id', 'slot_rentals.paid_at').as('since'),
        relocationPending('slot_rentals.id').as('pending'),
      ])
      .where('id', '=', rentalId)
      .executeTakeFirst();
    return !row || row.pending ? null : row.since;
  }

  /** FR-EXP-14: hóa đơn còn lần ngừng bán chờ duyệt có thể cộng ngày cho nó (ADR-0037 mục 5.2). */
  async hasPendingOutage(
    rentalId: string,
    now: Date,
    outageMinHours: number,
    tx: Executor,
  ): Promise<boolean> {
    const { rows } = await sql<{ pending: boolean }>`
      select ${awaitingOutageDecision(sql`${rentalId}::uuid`, now, outageMinHours)} as pending`.execute(
      tx,
    );
    return rows[0]!.pending;
  }

  /** Khóa chia sẻ thương hiệu trước khi khóa hóa đơn (ADR-0037 mục 3). */
  isBrandHeld(brandId: string, tx: Executor): Promise<boolean> {
    return lockBrandHold(brandId, tx);
  }

  /** Thương hiệu của hóa đơn — đọc không khóa, để khóa thương hiệu trước hóa đơn. */
  async brandOfRental(rentalId: string, tx: Executor): Promise<string | null> {
    const row = await tx
      .selectFrom('slot_rentals')
      .select('brand_id')
      .where('id', '=', rentalId)
      .executeTakeFirst();
    return row?.brand_id ?? null;
  }

  /**
   * Gỡ đình chỉ: dời hạn ân hạn đúng bằng phần thời gian bị giữ chồng lên kỳ ân hạn, tính từ mốc muộn hơn
   * giữa lúc bị giữ và lúc vào ân hạn (`ends_at`). Hạn đã qua từ trước khi bị giữ thì không dời.
   */
  async shiftGraceDeadlines(
    hold: BrandHoldPeriod,
    graceDays: number,
    tx: Executor,
  ): Promise<{ id: string; before: Date; after: Date }[]> {
    const { rows } = await sql<{ id: string; before: Date; after: Date }>`
      WITH due AS (
        SELECT id,
               coalesce(grace_ends_at, ends_at + make_interval(days => ${graceDays})) AS deadline,
               greatest(${hold.heldFrom}::timestamptz, ends_at)                       AS held_from
          FROM slot_rentals
         WHERE brand_id = ${hold.brandId} AND status = 'GRACE'
         ORDER BY id
           FOR UPDATE
      )
      UPDATE slot_rentals r
         SET grace_ends_at = due.deadline + (${hold.releasedAt}::timestamptz - due.held_from),
             updated_at = ${hold.releasedAt}
        FROM due
       WHERE r.id = due.id
         AND due.deadline > due.held_from
         AND ${hold.releasedAt}::timestamptz > due.held_from
      RETURNING r.id, due.deadline AS before, r.grace_ends_at AS after`.execute(tx);
    return rows;
  }

  async findRentalsEnteringLiquidation(
    now: Date,
    batchSize: number,
    outageMinHours: number,
    executor: Executor = this.db,
  ): Promise<string[]> {
    const rows = await executor
      .selectFrom('slot_rentals as sr')
      .select('sr.id')
      .where('sr.status', '=', 'GRACE')
      .where(brandNotHeld('sr.brand_id'))
      .where(sql<boolean>`not ${awaitingOutageDecision(sql.ref('sr.id'), now, outageMinHours)}`)
      .where(sql<boolean>`not ${relocationPending('sr.id')}`)
      .where((eb) =>
        eb.or([
          eb('sr.grace_ends_at', '<=', now),
          eb.and([
            eb('sr.grace_ends_at', 'is', null),
            sql<boolean>`sr.ends_at + INTERVAL '7 days' <= ${now}`,
          ]),
        ]),
      )
      .orderBy('sr.ends_at', 'asc')
      .limit(batchSize)
      .execute();

    return rows.map((r) => r.id);
  }

  /**
   * FR-EXP-14, FR-EXP-15, FR-EXP-16: Thanh lý hóa đơn và chuyển quyền sở hữu chai sang PLATFORM.
   */
  async liquidateRentalTx(
    rentalId: string,
    now: Date,
    executor: Executor = this.db,
  ): Promise<{ rental: SlotRentalRecord | null; liquidatedBottles: BottleRecord[] }> {
    // 1. Chuyển slot_rentals sang LIQUIDATED
    const rentalRow = await executor
      .updateTable('slot_rentals')
      .set({
        status: 'LIQUIDATED',
        updated_at: now,
      })
      .where('id', '=', rentalId)
      .returningAll()
      .executeTakeFirst();

    if (!rentalRow) {
      return { rental: null, liquidatedBottles: [] };
    }

    // 2. Tìm tất cả chai của thương hiệu thuộc slot này (chai đang lắp hoặc gán source_rental_id = rentalId)
    const slot = await executor
      .selectFrom('machine_slots')
      .select(['id', 'active_bottle_id'])
      .where('id', '=', rentalRow.slot_id)
      .executeTakeFirst();

    const targetBottleIds: string[] = [];
    if (slot?.active_bottle_id) {
      const activeBottle = await executor
        .selectFrom('bottles')
        .select('id')
        .where('id', '=', slot.active_bottle_id)
        .where('owner', '=', 'BRAND')
        .where('status', 'not in', ['EMPTY', 'LIQUIDATED', 'RETURNED_TO_BRAND', 'DECANTED'])
        .executeTakeFirst();
      if (activeBottle) targetBottleIds.push(activeBottle.id);
    }

    const assignedBottles = await executor
      .selectFrom('bottles')
      .select('id')
      .where('source_rental_id', '=', rentalId)
      .where('owner', '=', 'BRAND')
      .where('status', 'not in', ['EMPTY', 'LIQUIDATED', 'RETURNED_TO_BRAND', 'DECANTED'])
      .execute();

    for (const b of assignedBottles) {
      if (!targetBottleIds.includes(b.id)) {
        targetBottleIds.push(b.id);
      }
    }

    let liquidatedBottles: BottleRecord[] = [];
    if (targetBottleIds.length > 0) {
      const updatedRows = await executor
        .updateTable('bottles')
        .set({
          owner: 'PLATFORM',
          status: 'LIQUIDATED',
          liquidated_at: now,
          source_rental_id: rentalId,
          updated_at: now,
        })
        .where('id', 'in', targetBottleIds)
        .returningAll()
        .execute();

      liquidatedBottles = updatedRows.map((r) => ({
        id: r.id,
        brandId: r.brand_id,
        owner: r.owner,
        batchId: r.batch_id,
        fragranceProductId: r.fragrance_product_id,
        identifier: r.identifier,
        status: r.status,
        initialVolumeMl: r.initial_volume_ml,
        currentEstimatedMl: r.current_estimated_ml,
        installedSlotId: slot?.active_bottle_id === r.id ? slot.id : null,
        expiresAt: r.expires_at,
        sourceRentalId: r.source_rental_id,
        liquidatedAt: r.liquidated_at,
        bottleReturnId: r.bottle_return_id,
        damagedAt: r.damaged_at,
        damageReason: r.damage_reason,
        damagePhotoUrls: Array.isArray(r.damage_photos) ? (r.damage_photos as string[]) : [],
        kind: r.kind,
        decantSessionId: r.decant_session_id,
        sealCode: r.seal_code,
      }));
    }

    const fullRental = await this.findById({ kind: 'UNRESTRICTED' }, rentalId, executor);
    return { rental: fullRental, liquidatedBottles };
  }

  /**
   * Lấy chai đang hoạt động tại slot để kiểm tra trước khi đóng hóa đơn (FR-SLT-14).
   */
  async getSlotActiveBottle(
    slotId: string,
    executor: Executor = this.db,
  ): Promise<{ id: string; status: string; currentEstimatedMl: number } | null> {
    const slot = await executor
      .selectFrom('machine_slots')
      .select(['active_bottle_id'])
      .where('id', '=', slotId)
      .executeTakeFirst();

    if (!slot?.active_bottle_id) return null;

    const bottle = await executor
      .selectFrom('bottles')
      .select(['id', 'status', 'current_estimated_ml'])
      .where('id', '=', slot.active_bottle_id)
      .executeTakeFirst();

    if (!bottle) return null;

    return {
      id: bottle.id,
      status: bottle.status,
      currentEstimatedMl: Number(bottle.current_estimated_ml),
    };
  }

  /**
   * FR-SLT-14: Đóng hóa đơn LIQUIDATED và giải phóng slot nếu không còn hóa đơn nào giữ slot.
   */
  async closeRentalTx(
    rentalId: string,
    slotId: string,
    now: Date,
    executor: Executor = this.db,
  ): Promise<SlotRentalRecord | null> {
    // 1. Chuyển slot_rentals sang CLOSED
    await executor
      .updateTable('slot_rentals')
      .set({
        status: 'CLOSED',
        updated_at: now,
      })
      .where('id', '=', rentalId)
      .execute();

    // 2. Kiểm tra các hóa đơn khác đang chiếm slot
    const otherRentals = await executor
      .selectFrom('slot_rentals')
      .select('id')
      .where('slot_id', '=', slotId)
      .where('id', '<>', rentalId)
      .where('status', 'in', ['DRAFT', 'ACTIVE', 'EXPIRING', 'GRACE', 'LIQUIDATED'])
      .execute();

    if (otherRentals.length === 0) {
      const slot = await executor
        .selectFrom('machine_slots')
        .select(['active_bottle_id', 'status'])
        .where('id', '=', slotId)
        .executeTakeFirst();

      let clearActiveBottle = false;
      if (slot?.active_bottle_id) {
        const bottle = await executor
          .selectFrom('bottles')
          .select(['status', 'current_estimated_ml'])
          .where('id', '=', slot.active_bottle_id)
          .executeTakeFirst();
        if (!bottle || bottle.status === 'EMPTY' || Number(bottle.current_estimated_ml) <= 0) {
          clearActiveBottle = true;
        }
      }

      await executor
        .updateTable('machine_slots')
        .set({
          status: 'AVAILABLE',
          ...(clearActiveBottle ? { active_bottle_id: null } : {}),
          updated_at: now,
        })
        .where('id', '=', slotId)
        .execute();
    }

    return this.findById({ kind: 'UNRESTRICTED' }, rentalId, executor);
  }

  private base(scope: BrandScope, executor: Executor = this.db) {
    return executor
      .selectFrom('slot_rentals as sr')
      .innerJoin('machine_slots as ms', 'ms.id', 'sr.slot_id')
      .leftJoin('rental_checkouts as rc', 'rc.id', 'sr.checkout_id')
      .where(brandScopedByColumn(scope, 'sr.brand_id'));
  }

  private selectColumns(query: ReturnType<SltQueries['base']>) {
    return query
      .selectAll('sr')
      .select(['ms.machine_id', 'rc.hold_expires_at'])
      .select(productLockExpr(sql`now()`).as('product_lock'));
  }
}

type SlotRentalRow = Awaited<
  ReturnType<ReturnType<SltQueries['selectColumns']>['executeTakeFirstOrThrow']>
>;

/** `product_lock` vắng ở dòng vừa tạo (hóa đơn gia hạn chưa thanh toán) — coi như không khóa. */
function toRecord(
  row: Omit<SlotRentalRow, 'product_lock'> & { product_lock?: ProductLock | null },
): SlotRentalRecord {
  return {
    id: row.id,
    slotId: row.slot_id,
    machineId: row.machine_id,
    brandId: row.brand_id,
    fragranceProductId: row.fragrance_product_id,
    productAssignedAt: row.product_assigned_at,
    requestId: row.request_id,
    previousRentalId: row.previous_rental_id,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    graceEndsAt: row.grace_ends_at,
    pricePerSpray: row.price_per_spray,
    currency: row.currency,
    fixedFee: row.fixed_fee,
    revenueSharePercent: row.revenue_share_percent,
    terminatedReason: row.terminated_reason,
    checkoutId: row.checkout_id,
    invoiceNumber: row.invoice_number,
    rentalPackageId: row.rental_package_id,
    storagePlanId: row.storage_plan_id,
    durationMonths: row.duration_months,
    monthlyRentPrice: row.monthly_rent_price,
    discountPercent: row.discount_percent,
    storageMonthlyPrice: row.storage_monthly_price,
    storageCoveragePercent: row.storage_coverage_percent,
    storageCoverageCap: row.storage_coverage_cap,
    rentAmount: row.rent_amount,
    storageAmount: row.storage_amount,
    graceFeeAmount: row.grace_fee_amount,
    graceFeePerDay: row.grace_fee_per_day,
    totalAmount: row.total_amount,
    holdExpiresAt: row.hold_expires_at,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    swappedFromSlotId: row.swapped_from_slot_id ?? null,
    swappedAt: row.swapped_at ?? null,
    nonRenewalRequestedAt: row.non_renewal_requested_at ?? null,
    returnMethod: row.return_method ?? null,
    productLock: row.product_lock ?? null,
  };
}

const AGREEMENT_VERSION_COLUMNS = [
  'id',
  'version',
  'title',
  'content',
  'content_hash',
  'is_current',
  'published_at',
  'created_at',
] as const;

const AGREEMENT_ACCEPTANCE_COLUMNS = [
  'id',
  'brand_id',
  'accepted_by',
  'kind',
  'agreement_version_id',
  'rental_checkout_id',
  'content_hash',
  'accepted_at',
] as const;

function toAgreementVersion(row: {
  id: string;
  version: string;
  title: string;
  content: string;
  content_hash: string;
  is_current: boolean;
  published_at: Date | null;
  created_at: Date;
}): AgreementVersionRecord {
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    content: row.content,
    contentHash: row.content_hash,
    isCurrent: row.is_current,
    publishedAt: row.published_at,
    createdAt: row.created_at,
  };
}

function toAgreementAcceptance(row: {
  id: string;
  brand_id: string;
  accepted_by: string;
  kind: 'FRAMEWORK' | 'ANNEX';
  agreement_version_id: string;
  rental_checkout_id: string | null;
  content_hash: string;
  accepted_at: Date;
}): AgreementAcceptanceRecord {
  return {
    id: row.id,
    brandId: row.brand_id,
    acceptedBy: row.accepted_by,
    kind: row.kind,
    agreementVersionId: row.agreement_version_id,
    rentalCheckoutId: row.rental_checkout_id,
    contentHash: row.content_hash,
    acceptedAt: row.accepted_at,
  };
}
