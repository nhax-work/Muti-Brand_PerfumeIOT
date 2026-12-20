/**
 * SQL của module REV: `brand_payouts` (kỳ chi trả, FR-SLT-52..54), `brand_payout_grace_fees` (phí ân hạn
 * đã trừ vào kỳ, FR-REV-08), bảng đối soát (FR-SLT-17, 18) và
 * doanh thu tách hai nguồn (FR-REV-04). Chỉ module rev được import file này (QT3, ADR-0003).
 *
 * Mọi con số tiền đều tính trên CÙNG một tập đơn — `countedOrders` — để kỳ chi trả, bảng đối soát và
 * báo cáo RPT không bao giờ lệch nhau (ADR-0013 mục 3).
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import { DATABASE, type Database, type DB } from '../../shared/db/index.js';
import type { BrandPayoutStatus } from '../../shared/db/types.generated.js';
import { brandScopedByColumn, type BrandScope } from '../../shared/scoping/index.js';
import { REVENUE_ORDER_STATUSES } from '../../shared/rentals/index.js';
import { renewalAllocatedFee } from '../../shared/rentals/grace-fee-sql.js';

type Executor = Kysely<DB>;

/** Kỳ là tháng dương lịch theo giờ Việt Nam (ADR-0013 mục 3) — không phụ thuộc múi giờ của máy. */
export const PAYOUT_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** Kỳ vừa chốt số — phần đủ để soạn thông báo. */
export type ConfirmedPayout = Pick<
  PayoutRecord,
  | 'id'
  | 'brandId'
  | 'periodMonth'
  | 'currency'
  | 'orderCount'
  | 'amount'
  | 'graceFeeAmount'
  | 'netAmount'
>;

export interface PayoutRecord {
  readonly id: string;
  readonly brandId: string;
  /** `YYYY-MM-DD` — đọc bằng to_char để không lệch ngày theo múi giờ của tiến trình Node. */
  readonly periodMonth: string;
  readonly status: BrandPayoutStatus;
  readonly currency: string;
  readonly orderCount: number;
  /** Doanh thu trước khi trừ phí ân hạn. */
  readonly amount: string;
  /** Phí ân hạn trừ vào kỳ; kỳ DRAFT là số dự kiến, chưa phân bổ (FR-REV-08). */
  readonly graceFeeAmount: string;
  readonly netAmount: string;
  /** Phí tới hết tháng của kỳ mà hiện chưa trừ được. */
  readonly outstandingGraceFee: string;
  readonly confirmedAt: Date | null;
  readonly paidAt: Date | null;
  readonly transferReference: string | null;
  readonly disputeNote: string | null;
  readonly disputedAt: Date | null;
  readonly disputeResponse: string | null;
  readonly disputeResolvedAt: Date | null;
  readonly createdAt: Date;
}

export interface PayoutFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly brandId?: string | undefined;
  readonly status?: BrandPayoutStatus | undefined;
}

export interface SettlementLineRecord {
  readonly rentalId: string;
  readonly slotId: string;
  readonly machineId: string;
  readonly orderCount: number;
  readonly sprayRevenue: string;
  /** Phí ân hạn phát sinh trong khoảng, không gồm phần được miễn. */
  readonly graceFee: string;
}

export interface RevenueSplitRecord {
  readonly brandRevenue: string;
  readonly platformRevenue: string;
  readonly orderCountBrand: number;
  readonly orderCountPlatform: number;
  readonly forfeitedCount: number;
}

export interface RevenueFilter {
  readonly from: Date;
  readonly to: Date;
  readonly machineId?: string | undefined;
}

/** Cách chia chi tiết doanh thu tách hai nguồn (FR-REV-04). */
export type RevenueDimension = 'day' | 'brand' | 'machine' | 'slot' | 'product';

export interface RevenueBreakdownRecord extends RevenueSplitRecord {
  readonly key: string;
  readonly label: string;
  readonly sublabel: string | null;
}

export interface RevenueOrderFilter extends RevenueFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly brandId?: string | undefined;
  readonly revenueOwner?: 'BRAND' | 'PLATFORM' | undefined;
}

export interface RevenueOrderRecord {
  readonly id: string;
  readonly paidAt: Date;
  readonly paymentReference: string;
  readonly status: 'DISPENSED' | 'FORFEITED';
  readonly revenueOwner: 'BRAND' | 'PLATFORM';
  readonly amount: string;
  readonly currency: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly machineSerial: string;
  readonly slotNumber: number;
  readonly productName: string;
}

/** Khóa, nhãn, nhãn phụ của từng cách chia; nhãn lấy max() vì chỉ nhóm theo khóa. */
const DIMENSIONS: Record<
  RevenueDimension,
  { key: RawBuilder<string>; label: RawBuilder<string>; sublabel: RawBuilder<string | null> }
> = {
  day: {
    key: sql`to_char(o.paid_at at time zone ${PAYOUT_TIME_ZONE}, 'YYYY-MM-DD')`,
    label: sql`max(to_char(o.paid_at at time zone ${PAYOUT_TIME_ZONE}, 'YYYY-MM-DD'))`,
    sublabel: sql`null::text`,
  },
  brand: { key: sql`o.brand_id::text`, label: sql`max(b.name)`, sublabel: sql`max(b.code)` },
  machine: {
    key: sql`o.machine_id::text`,
    label: sql`max(m.display_name)`,
    sublabel: sql`max(m.serial_number)`,
  },
  // ADR-0065 mục 5: một slot có thể qua nhiều thương hiệu trong khoảng (hóa đơn mới), nên nhãn phụ liệt kê đủ.
  slot: {
    key: sql`o.slot_id::text`,
    label: sql`max(m.display_name) || ' · #' || max(s.slot_number)`,
    sublabel: sql`max(m.serial_number) || ' · ' || string_agg(distinct b.name, ', ' order by b.name)`,
  },
  product: {
    key: sql`o.fragrance_product_id::text`,
    label: sql`max(o.product_name_snapshot)`,
    sublabel: sql`max(b.name)`,
  },
};

/** Tổng tiền và số đơn theo hai nguồn của nhóm đơn hiện tại. */
const SPLIT_TOTALS = sql`coalesce(sum(o.amount) filter (where o.revenue_owner = 'BRAND'), 0)::numeric(19, 4) as brand_revenue,
       coalesce(sum(o.amount) filter (where o.revenue_owner = 'PLATFORM'), 0)::numeric(19, 4) as platform_revenue,
       count(*) filter (where o.revenue_owner = 'BRAND') as count_brand,
       count(*) filter (where o.revenue_owner = 'PLATFORM') as count_platform,
       count(*) filter (where o.status = 'FORFEITED') as count_forfeited`;

interface SplitTotalsRow {
  readonly brand_revenue: string;
  readonly platform_revenue: string;
  readonly count_brand: string;
  readonly count_platform: string;
  readonly count_forfeited: string;
}

function toSplitRecord(row: SplitTotalsRow): RevenueSplitRecord {
  return {
    brandRevenue: row.brand_revenue,
    platformRevenue: row.platform_revenue,
    orderCountBrand: Number(row.count_brand),
    orderCountPlatform: Number(row.count_platform),
    forfeitedCount: Number(row.count_forfeited),
  };
}

/** Điều kiện chung của mọi số liệu doanh thu tách hai nguồn: đơn được tính, trong khoảng, đúng máy. */
function revenueWhere(filter: RevenueFilter): RawBuilder<boolean> {
  return sql<boolean>`${countedOrders('o')}
     and o.paid_at >= ${filter.from} and o.paid_at < ${filter.to}
     ${filter.machineId ? sql`and o.machine_id = ${filter.machineId}` : sql``}`;
}

/**
 * Đơn được tính tiền (FR-SLT-18, ADR-0013 mục 3): DISPENSED hoặc FORFEITED, theo `paid_at`. Không trừ
 * phí cổng hay khoản hoàn — đơn FAILED/REFUND_PENDING/REFUNDED vốn không thuộc tập này.
 */
function countedOrders(alias: string): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(`${alias}.status`)} = any(${sql.val(REVENUE_ORDER_STATUSES)}::order_status[])
    and ${sql.ref(`${alias}.paid_at`)} is not null`;
}

/** Ngày đầu tháng (giờ Việt Nam) chứa mốc `at`. */
function vnMonthOf(at: RawBuilder<unknown>): RawBuilder<string> {
  return sql<string>`date_trunc('month', ${at} at time zone ${PAYOUT_TIME_ZONE})::date`;
}

/** Mốc kết thúc (không gồm) của tháng `month` theo giờ Việt Nam. */
function vnMonthEnd(month: RawBuilder<unknown>): RawBuilder<Date> {
  return sql<Date>`((${month} + interval '1 month') at time zone ${PAYOUT_TIME_ZONE})`;
}

/** Phần của khoản phí `f` đã trừ vào các kỳ đã chốt. */
const deducted = (at?: Date) => sql`((select coalesce(sum(a.amount), 0)
                       from brand_payout_grace_fees a where a.rental_grace_fee_id = f.id) + ${renewalAllocatedFee(at)})`;
const DEDUCTED = deducted();

/**
 * Phí ân hạn của kỳ `bp`. Kỳ DRAFT tính số sẽ trừ nếu chốt ngay với doanh thu hiện có; kỳ đã chốt dùng số
 * đã khóa. `outstanding` luôn là dư nợ hiện tại.
 */
const PAYOUT_FEES = sql<{ grace_fee: string; net: string; outstanding: string }>`lateral (
  select fee.grace_fee,
         (bp.amount - fee.grace_fee)::numeric(19, 4) as net,
         (open.amount - case when bp.status = 'DRAFT' then fee.grace_fee else 0 end)::numeric(19, 4)
           as outstanding
    from (select coalesce(sum(f.amount - ${DEDUCTED}), 0)::numeric(19, 4) as amount
            from rental_grace_fees f
           where f.brand_id = bp.brand_id
             and f.waived_at is null
             and f.period_start < ${vnMonthEnd(sql`bp.period_month`)}) open
   cross join lateral (
     select (case when bp.status = 'DRAFT' then least(bp.amount, open.amount)
                  else bp.grace_fee_amount end)::numeric(19, 4) as grace_fee) fee)`;

const PAYOUT_COLUMNS = [
  'bp.id',
  'bp.brand_id',
  'bp.status',
  'bp.currency',
  'bp.order_count',
  'bp.amount',
  'bp.confirmed_at',
  'bp.paid_at',
  'bp.transfer_reference',
  'bp.dispute_note',
  'bp.disputed_at',
  'bp.dispute_response',
  'bp.dispute_resolved_at',
  'bp.created_at',
] as const;

@Injectable()
export class RevQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(work: (tx: Transaction<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(work);
  }

  // -----------------------------------------------------------------------------------
  // Job kỳ chi trả (FR-SLT-52 AC3, AC4)
  // -----------------------------------------------------------------------------------

  /**
   * Tính lại mọi kỳ còn DRAFT từ đầu và tạo kỳ mới cho tháng có đơn mà chưa có kỳ. Kỳ đã CONFIRMED
   * hay PAID không bao giờ bị ghi lại (`WHERE status = 'DRAFT'` ở nhánh ON CONFLICT).
   *
   * Không giới hạn khoảng thời gian: tháng bị bỏ lỡ vì dịch vụ tắt lâu vẫn được tạo kỳ ở lần chạy sau.
   *
   * @returns số kỳ được tạo mới hoặc đổi số liệu
   */
  async refreshDraftPayouts(executor: Executor): Promise<number> {
    const result = await sql`
      insert into brand_payouts (brand_id, period_month, order_count, amount)
      select o.brand_id, ${vnMonthOf(sql`o.paid_at`)}, count(*), sum(o.amount)
        from orders o
       where o.revenue_owner = 'BRAND'
         and ${countedOrders('o')}
       group by 1, 2
      on conflict (brand_id, period_month) do update
         set order_count = excluded.order_count,
             amount = excluded.amount
       where brand_payouts.status = 'DRAFT'
         and (brand_payouts.order_count, brand_payouts.amount)
             is distinct from (excluded.order_count, excluded.amount)`.execute(executor);
    return Number(result.numAffectedRows ?? 0);
  }

  /**
   * Khóa mọi kỳ DRAFT của tháng đã kết thúc (giờ Việt Nam) tính tới `now`, tháng cũ trước. Gọi ngay sau
   * `refreshDraftPayouts` trong cùng transaction để số được chốt là số vừa tính lại.
   */
  async lockEndedDrafts(now: Date, tx: Executor): Promise<string[]> {
    const rows = await tx
      .selectFrom('brand_payouts')
      .select('id')
      .where('status', '=', 'DRAFT')
      .where(sql<boolean>`period_month < ${vnMonthOf(sql`${now}::timestamptz`)}`)
      .orderBy('period_month')
      .orderBy('brand_id')
      .forUpdate()
      .execute();
    return rows.map((r) => r.id);
  }

  /**
   * FR-REV-08: trừ phí ân hạn rồi chốt một kỳ. Lấy phí phát sinh trước cuối tháng của kỳ, chưa miễn và
   * chưa trừ hết, cũ trước, tới khi hết doanh thu; khoản cuối có thể chỉ trừ một phần.
   *
   * Phải gọi lần lượt từ tháng cũ: kỳ sau chỉ thấy phần kỳ trước chưa trừ.
   */
  async confirmPayout(payoutId: string, now: Date, tx: Executor): Promise<ConfirmedPayout> {
    // Khóa ở câu lệnh riêng để câu phân bổ phía sau đọc được số mới nhất sau khi chờ khóa.
    await sql`
      select f.id
        from rental_grace_fees f
        join brand_payouts p on p.brand_id = f.brand_id
       where p.id = ${payoutId}
         and f.waived_at is null
         and f.period_start < ${vnMonthEnd(sql`p.period_month`)}
       order by f.id
         for update of f`.execute(tx);
    await sql`
      insert into brand_payout_grace_fees (payout_id, rental_grace_fee_id, brand_id, amount)
      select due.payout_id, due.id, due.brand_id, least(due.remaining, due.revenue - due.before)
        from (
          select o.*,
                 coalesce(sum(o.remaining) over (
                   order by o.period_start, o.id
                   rows between unbounded preceding and 1 preceding), 0) as before
            from (
              select f.id, f.brand_id, f.period_start, f.amount - ${deducted(now)} as remaining,
                     p.id as payout_id, p.amount as revenue
                from rental_grace_fees f
                join brand_payouts p on p.brand_id = f.brand_id
               where p.id = ${payoutId}
                 and f.waived_at is null
                 and f.period_start < ${vnMonthEnd(sql`p.period_month`)}) o
           where o.remaining > 0) due
       where due.before < due.revenue`.execute(tx);
    const row = await tx
      .updateTable('brand_payouts')
      .set((eb) => ({
        status: 'CONFIRMED',
        confirmed_at: now,
        grace_fee_amount: eb
          .selectFrom('brand_payout_grace_fees as a')
          .select((sub) => sub.fn.coalesce(sub.fn.sum<string>('a.amount'), sql<string>`0`).as('s'))
          .where('a.payout_id', '=', payoutId),
      }))
      .where('id', '=', payoutId)
      .returning(['id', 'brand_id', 'currency', 'order_count', 'amount', 'grace_fee_amount'])
      .returning([
        sql<string>`to_char(period_month, 'YYYY-MM-DD')`.as('period_month'),
        sql<string>`(amount - grace_fee_amount)::numeric(19, 4)`.as('net'),
      ])
      .executeTakeFirstOrThrow();
    return {
      id: row.id,
      brandId: row.brand_id,
      periodMonth: row.period_month,
      currency: row.currency,
      orderCount: Number(row.order_count),
      amount: row.amount,
      graceFeeAmount: row.grace_fee_amount,
      netAmount: row.net,
    };
  }

  // -----------------------------------------------------------------------------------
  // Kỳ chi trả — đọc và chuyển trạng thái
  // -----------------------------------------------------------------------------------

  async listPayouts(
    scope: BrandScope,
    filter: PayoutFilter,
  ): Promise<{ items: PayoutRecord[]; total: number }> {
    let base = this.db
      .selectFrom('brand_payouts as bp')
      .where(brandScopedByColumn(scope, 'bp.brand_id'));
    // Lọc theo thương hiệu chỉ có nghĩa với Super Admin; Brand Admin đã bị khóa vào thương hiệu mình.
    if (filter.brandId && scope.kind === 'UNRESTRICTED') {
      base = base.where('bp.brand_id', '=', filter.brandId);
    }
    if (filter.status) base = base.where('bp.status', '=', filter.status);

    const [count, rows] = await Promise.all([
      base.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
      base
        .innerJoin(PAYOUT_FEES.as('fees'), (join) => join.onTrue())
        .select(PAYOUT_COLUMNS)
        .select(['fees.grace_fee', 'fees.net', 'fees.outstanding'])
        .select(sql<string>`to_char(bp.period_month, 'YYYY-MM-DD')`.as('period_month'))
        .orderBy('bp.period_month', 'desc')
        .orderBy('bp.brand_id')
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize)
        .execute(),
    ]);
    return { items: rows.map(toPayoutRecord), total: Number(count.total) };
  }

  async findPayout(scope: BrandScope, id: string): Promise<PayoutRecord | null> {
    const row = await this.db
      .selectFrom('brand_payouts as bp')
      .innerJoin(PAYOUT_FEES.as('fees'), (join) => join.onTrue())
      .select(PAYOUT_COLUMNS)
      .select(['fees.grace_fee', 'fees.net', 'fees.outstanding'])
      .select(sql<string>`to_char(bp.period_month, 'YYYY-MM-DD')`.as('period_month'))
      .where('bp.id', '=', id)
      .where(brandScopedByColumn(scope, 'bp.brand_id'))
      .executeTakeFirst();
    return row ? toPayoutRecord(row) : null;
  }

  /** Khóa kỳ để chuyển trạng thái — hai thao tác cùng lúc trên một kỳ chạy tuần tự. */
  async lockPayout(
    scope: BrandScope,
    id: string,
    executor: Executor,
  ): Promise<PayoutRecord | null> {
    const row = await executor
      .selectFrom('brand_payouts as bp')
      .innerJoin(PAYOUT_FEES.as('fees'), (join) => join.onTrue())
      .select(PAYOUT_COLUMNS)
      .select(['fees.grace_fee', 'fees.net', 'fees.outstanding'])
      .select(sql<string>`to_char(bp.period_month, 'YYYY-MM-DD')`.as('period_month'))
      .where('bp.id', '=', id)
      .where(brandScopedByColumn(scope, 'bp.brand_id'))
      .forUpdate('bp')
      .executeTakeFirst();
    return row ? toPayoutRecord(row) : null;
  }

  async markPaid(
    id: string,
    change: { readonly transferReference: string; readonly paidBy: string; readonly at: Date },
    executor: Executor,
  ): Promise<void> {
    await executor
      .updateTable('brand_payouts')
      .set({
        status: 'PAID',
        paid_at: change.at,
        paid_by: change.paidBy,
        transfer_reference: change.transferReference,
      })
      .where('id', '=', id)
      .execute();
  }

  async markDisputed(
    id: string,
    change: { readonly note: string; readonly by: string; readonly at: Date },
    executor: Executor,
  ): Promise<void> {
    await executor
      .updateTable('brand_payouts')
      .set({ dispute_note: change.note, disputed_at: change.at, disputed_by: change.by })
      .where('id', '=', id)
      .execute();
  }

  async markDisputeResolved(
    id: string,
    change: { readonly response: string; readonly by: string; readonly at: Date },
    executor: Executor,
  ): Promise<void> {
    await executor
      .updateTable('brand_payouts')
      .set({
        dispute_response: change.response,
        dispute_resolved_at: change.at,
        dispute_resolved_by: change.by,
      })
      .where('id', '=', id)
      .execute();
  }

  /**
   * Điều kiện chuyển PAID (ADR-0013 mục 3, schema.sql §13 mục 13): đã xác minh pháp nhân VÀ có tài
   * khoản nhận doanh thu. Chỉ đọc hai cờ, không bao giờ đọc bản mã hóa tài khoản.
   */
  async brandPayoutReadiness(
    brandId: string,
    executor: Executor,
  ): Promise<{ readonly verified: boolean; readonly hasPayoutAccount: boolean } | null> {
    const row = await executor
      .selectFrom('brands')
      .select((eb) => [
        eb('legal_verified_at', 'is not', null).as('verified'),
        eb('payout_account_ciphertext', 'is not', null).as('has_payout_account'),
      ])
      .where('id', '=', brandId)
      .executeTakeFirst();
    if (!row) return null;
    return { verified: Boolean(row.verified), hasPayoutAccount: Boolean(row.has_payout_account) };
  }

  // -----------------------------------------------------------------------------------
  // Người nhận thông báo
  // -----------------------------------------------------------------------------------

  async activeUserIdsWithRole(
    roleCode: 'PLATFORM_SUPER_ADMIN' | 'BRAND_ADMIN',
    brandId: string | null,
    executor: Executor,
  ): Promise<string[]> {
    let query = executor
      .selectFrom('users as u')
      .innerJoin('user_roles as ur', 'ur.user_id', 'u.id')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .select('u.id')
      .distinct()
      .where('r.code', '=', roleCode)
      .where('u.status', '=', 'ACTIVE');
    query =
      brandId === null
        ? query.where('u.brand_id', 'is', null)
        : query.where('u.brand_id', '=', brandId);
    return (await query.execute()).map((r) => r.id);
  }

  // -----------------------------------------------------------------------------------
  // Bảng đối soát (FR-SLT-17, 18, FR-REV-05) và doanh thu tách hai nguồn (FR-REV-04)
  // -----------------------------------------------------------------------------------

  /**
   * Một dòng cho mỗi hóa đơn của thương hiệu có đơn được tính hoặc có phí ân hạn phát sinh trong kỳ. Ngày
   * đầu/cuối là ngày theo giờ Việt Nam, cả hai đều bao gồm.
   *
   * Lọc đơn bằng `o.brand_id = :brand AND o.revenue_owner = 'BRAND'` (FR-REV-05) — đơn bán hàng thanh
   * lý mang brand_id cũ nhưng tiền thuộc nền tảng.
   */
  async settlementLines(
    brandId: string,
    periodStart: string,
    periodEnd: string,
  ): Promise<SettlementLineRecord[]> {
    const from = sql`(${periodStart}::date)::timestamp at time zone ${PAYOUT_TIME_ZONE}`;
    const to = sql`(${periodEnd}::date + 1)::timestamp at time zone ${PAYOUT_TIME_ZONE}`;
    const { rows } = await sql<{
      slot_rental_id: string;
      slot_id: string;
      machine_id: string;
      order_count: string;
      spray_revenue: string;
      grace_fee: string;
    }>`
      with revenue as (
        select o.slot_rental_id, o.slot_id, count(*) as order_count, sum(o.amount) as spray_revenue
          from orders o
         where o.brand_id = ${brandId}
           and o.revenue_owner = 'BRAND'
           and ${countedOrders('o')}
           and o.paid_at >= ${from} and o.paid_at < ${to}
         group by 1, 2
      ), fees as (
        select f.slot_rental_id, r.slot_id, sum(f.amount) as grace_fee
          from rental_grace_fees f
          join slot_rentals r on r.id = f.slot_rental_id
         where f.brand_id = ${brandId}
           and f.waived_at is null
           and f.period_start >= ${from} and f.period_start < ${to}
         group by 1, 2
      )
      select slot_rental_id, slot_id, s.machine_id,
             coalesce(revenue.order_count, 0)                    as order_count,
             coalesce(revenue.spray_revenue, 0)::numeric(19, 4) as spray_revenue,
             coalesce(fees.grace_fee, 0)::numeric(19, 4)        as grace_fee
        from revenue
        full join fees using (slot_rental_id, slot_id)
        join machine_slots s on s.id = slot_id
       order by s.machine_id, s.slot_number`.execute(this.db);
    return rows.map((r) => ({
      rentalId: r.slot_rental_id,
      slotId: r.slot_id,
      machineId: r.machine_id,
      orderCount: Number(r.order_count),
      sprayRevenue: r.spray_revenue,
      graceFee: r.grace_fee,
    }));
  }

  /** FR-REV-04: tổng hai nguồn trên cùng tập đơn được tính, khoảng `[from, to)` theo `paid_at`. */
  async revenueSplit(filter: RevenueFilter): Promise<RevenueSplitRecord> {
    const { rows } = await sql<SplitTotalsRow>`
      select ${SPLIT_TOTALS}
        from orders o
       where ${revenueWhere(filter)}`.execute(this.db);
    return toSplitRecord(rows[0]!);
  }

  /** Cùng tập đơn với `revenueSplit`, chia theo ngày (cũ trước) hoặc theo thương hiệu, máy, sản phẩm (nhiều tiền trước). */
  async revenueBreakdown(
    filter: RevenueFilter,
    dimension: RevenueDimension,
  ): Promise<RevenueBreakdownRecord[]> {
    const dim = DIMENSIONS[dimension];
    const order = dimension === 'day' ? sql`key` : sql`sum(o.amount) desc, count(*) desc, 2`;
    const { rows } = await sql<
      SplitTotalsRow & { key: string; label: string; sublabel: string | null }
    >`
      select ${dim.key} as key, ${dim.label} as label, ${dim.sublabel} as sublabel, ${SPLIT_TOTALS}
        from orders o
        join brands b on b.id = o.brand_id
        join machines m on m.id = o.machine_id
        join machine_slots s on s.id = o.slot_id
       where ${revenueWhere(filter)}
       group by 1
       order by ${order}`.execute(this.db);
    return rows.map((r) => ({
      key: r.key,
      label: r.label,
      sublabel: r.sublabel,
      ...toSplitRecord(r),
    }));
  }

  /** Từng đơn trong tập của `revenueSplit`, mới trước. */
  async revenueOrders(
    filter: RevenueOrderFilter,
  ): Promise<{ items: RevenueOrderRecord[]; total: number }> {
    const where = sql<boolean>`${revenueWhere(filter)}
      ${filter.brandId ? sql`and o.brand_id = ${filter.brandId}` : sql``}
      ${filter.revenueOwner ? sql`and o.revenue_owner = ${filter.revenueOwner}` : sql``}`;
    const [{ rows: items }, { rows: counted }] = await Promise.all([
      sql<RevenueOrderRecord>`
        select o.id, o.paid_at as "paidAt", o.payment_reference as "paymentReference",
               o.status, o.revenue_owner as "revenueOwner", o.amount, o.currency,
               o.brand_id as "brandId", b.name as "brandName", o.machine_id as "machineId",
               m.display_name as "machineDisplayName", m.serial_number as "machineSerial",
               s.slot_number as "slotNumber", o.product_name_snapshot as "productName"
          from orders o
          join brands b on b.id = o.brand_id
          join machines m on m.id = o.machine_id
          join machine_slots s on s.id = o.slot_id
         where ${where}
         order by o.paid_at desc, o.id
         limit ${filter.pageSize} offset ${(filter.page - 1) * filter.pageSize}`.execute(this.db),
      sql<{ total: string }>`select count(*) as total from orders o where ${where}`.execute(
        this.db,
      ),
    ]);
    return { items, total: Number(counted[0]?.total ?? 0) };
  }
}

interface PayoutRow {
  readonly id: string;
  readonly brand_id: string;
  readonly period_month: string;
  readonly status: BrandPayoutStatus;
  readonly currency: string;
  readonly order_count: number;
  readonly amount: string;
  readonly grace_fee: string;
  readonly net: string;
  readonly outstanding: string;
  readonly confirmed_at: Date | null;
  readonly paid_at: Date | null;
  readonly transfer_reference: string | null;
  readonly dispute_note: string | null;
  readonly disputed_at: Date | null;
  readonly dispute_response: string | null;
  readonly dispute_resolved_at: Date | null;
  readonly created_at: Date;
}

function toPayoutRecord(r: PayoutRow): PayoutRecord {
  return {
    id: r.id,
    brandId: r.brand_id,
    periodMonth: r.period_month,
    status: r.status,
    currency: r.currency,
    orderCount: r.order_count,
    amount: r.amount,
    graceFeeAmount: r.grace_fee,
    netAmount: r.net,
    outstandingGraceFee: r.outstanding,
    confirmedAt: r.confirmed_at,
    paidAt: r.paid_at,
    transferReference: r.transfer_reference,
    disputeNote: r.dispute_note,
    disputedAt: r.disputed_at,
    disputeResponse: r.dispute_response,
    disputeResolvedAt: r.dispute_resolved_at,
    createdAt: r.created_at,
  };
}
