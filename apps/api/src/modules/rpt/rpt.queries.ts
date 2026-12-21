/**
 * Truy vấn của module RPT. Chỉ module rpt được import file này (QT3, ADR-0003).
 */

import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE, type Database } from '../../shared/db/index.js';
import {
  brandHoldsSlotNow,
  brandScopedByColumn,
  brandScopedOrders,
  HOLDING_RENTAL_STATUSES,
  machineScopedById,
  type BrandScope,
  type MachineScope,
} from '../../shared/scoping/index.js';
import type {
  AlertSeverity,
  MachineConnectionStatus,
  MachineOperatingMode,
  SlotRentalStatus,
  SlotStatus,
} from '../../shared/db/types.generated.js';
import { REVENUE_ORDER_STATUSES } from '../../shared/rentals/index.js';
import { renewalPaidFee } from '../../shared/rentals/grace-fee-sql.js';

export interface BrandSlotReportRow {
  readonly slotRentalId: string;
  readonly slotId: string;
  readonly machineId: string;
  readonly locationName: string;
  readonly productName: string | null;
  readonly orderCount: number;
  readonly revenue: string;
}

export interface ReportPeriod {
  /** Bao gồm. */
  readonly from?: Date | undefined;
  /** Không bao gồm. */
  readonly to?: Date | undefined;
}

/**
 * Hóa đơn `r` đã trả tiền và còn giữ slot: chờ lắp chai, ACTIVE, EXPIRING, GRACE (FR-RPT-16). Hóa đơn
 * LIQUIDATED không tính: hàng trên slot đã thuộc nền tảng.
 */
const HELD_RENTAL = sql<boolean>`(r.status = any(${sql.val([...HOLDING_RENTAL_STATUSES])}::slot_rental_status[])
  or (r.status = 'DRAFT' and r.paid_at is not null))`;

/** Hóa đơn `r` đang đứng bán trên slot, nên tồn kho của slot là của nó. */
const SELLING_RENTAL = sql<boolean>`(r.status = any(${sql.val([...HOLDING_RENTAL_STATUSES])}::slot_rental_status[]))`;

/** Slot `s` sắp hết hoặc đã hết: cùng điều kiện với báo cáo tồn kho của INV (FR-RPT-07). */
const SLOT_LOW_STOCK = sql<boolean>`(coalesce((select ab.status in ('LOW', 'EMPTY') from bottles ab
    where ab.id = s.active_bottle_id), false)
  or (s.low_stock_threshold_ml is not null and s.estimated_remaining_ml <= s.low_stock_threshold_ml))`;

/**
 * Phần còn nợ của khoản phí lưu kho `f` chưa miễn: trừ phần đã trừ vào kỳ chi trả và phần đã thu qua hóa
 * đơn gia hạn. Cùng công thức với `graceFeeSummary` của SLT (FR-EXP-12).
 */
const OUTSTANDING_GRACE_FEE = sql<string>`(f.amount
  - (select coalesce(sum(pg.amount), 0) from brand_payout_grace_fees pg where pg.rental_grace_fee_id = f.id)
  - ${renewalPaidFee})`;

/** Đơn `o` có doanh thu thuộc thương hiệu, trả tiền trong kỳ (FR-REV-06). */
function countedOrder(scope: BrandScope, period: ReportPeriod) {
  return sql<boolean>`o.status = any(${sql.val(REVENUE_ORDER_STATUSES)}::order_status[])
    and o.revenue_owner = 'BRAND'
    and ${brandScopedOrders(scope, 'o')}
    and (${period.from ?? null}::timestamptz is null or o.paid_at >= ${period.from ?? null})
    and (${period.to ?? null}::timestamptz is null or o.paid_at < ${period.to ?? null})`;
}

export interface BrandOverviewRow {
  readonly brandId: string;
  readonly brandName: string;
  readonly rentedSlotCount: number;
  readonly machines: readonly { machineId: string; displayName: string }[];
  readonly nextExpiry: { slotRentalId: string; invoiceNumber: string; endsAt: Date } | null;
  readonly overdueRentalCount: number;
  readonly outstandingGraceFee: string;
  readonly lowStockSlotCount: number;
  readonly orderCount: number;
  readonly revenue: string;
}

export interface BrandOverviewSlotRow {
  readonly slotRentalId: string;
  readonly invoiceNumber: string;
  readonly status: SlotRentalStatus;
  readonly paidAt: Date | null;
  readonly machineId: string;
  readonly machineDisplayName: string;
  readonly locationName: string;
  readonly slotId: string;
  readonly slotNumber: number;
  readonly fragranceProductId: string | null;
  readonly productName: string | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly remainingMl: number | null;
  readonly remainingSprays: number | null;
  readonly lowStock: boolean;
  readonly orderCount: number;
  readonly revenue: string;
  readonly outstandingGraceFee: string;
}

/** Nhóm của báo cáo doanh thu bán gói (openapi `RentalSalesReport.groupBy`). */
export type RentalSalesGroupBy = 'PACKAGE' | 'STORAGE_PLAN' | 'MACHINE' | 'LOCATION';

export interface RentalSalesFilter {
  /** Bao gồm, theo `paid_at`. */
  readonly from: Date;
  /** Không bao gồm. */
  readonly to: Date;
  readonly groupBy: RentalSalesGroupBy;
  readonly machineId?: string | undefined;
  readonly locationId?: string | undefined;
}

export interface RentalSalesAmountsRow {
  readonly invoiceCount: number;
  readonly rentAmount: string;
  readonly storageAmount: string;
  readonly graceFeeAmount: string;
  readonly totalAmount: string;
}

/** Một hóa đơn đã thanh toán, hoặc một phần phí ân hạn đã trừ vào kỳ chi trả. */
interface RentalSalesEntry {
  readonly rental_id: string;
  readonly invoices: number;
  readonly rent_amount: string;
  readonly storage_amount: string;
  readonly grace_fee_amount: string;
}

export interface RentalSalesRow extends RentalSalesAmountsRow {
  readonly key: string;
  readonly label: string;
}

export interface ProductRankingFilter extends ReportPeriod {
  readonly slotId?: string | undefined;
  readonly machineId?: string | undefined;
  readonly locationId?: string | undefined;
}

export interface ProductRankingRow {
  readonly fragranceProductId: string;
  readonly productName: string;
  readonly impressionCount: number;
  readonly selectionCount: number;
  readonly orderCount: number;
}

/** Cột khóa và nhãn theo từng cách nhóm — chỉ chọn từ danh sách cố định này, không nối chuỗi vào SQL. */
const RENTAL_SALES_GROUP_COLUMNS: Readonly<
  Record<RentalSalesGroupBy, { readonly key: string; readonly label: string }>
> = {
  PACKAGE: { key: 'rp.id', label: 'rp.name' },
  STORAGE_PLAN: { key: 'sp.id', label: 'sp.name' },
  MACHINE: { key: 'm.id', label: 'm.display_name' },
  LOCATION: { key: 'l.id', label: 'l.name' },
};

/** Một máy trong báo cáo thời gian chạy/ngừng (FR-RPT-13). */
export interface UptimeMachineRow {
  readonly machineId: string;
  readonly displayName: string;
  readonly serialNumber: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly createdAt: Date;
  readonly decommissionedAt: Date | null;
  /** Trạng thái hiện tại — chỉ dùng khi máy chưa có dòng lịch sử nào. */
  readonly connection: MachineConnectionStatus;
  readonly mode: MachineOperatingMode;
}

export interface UptimeHistoryRow {
  readonly machineId: string;
  readonly at: Date;
  readonly connection: MachineConnectionStatus | null;
  readonly mode: MachineOperatingMode | null;
}

/** Trạng thái một chiều (kết nối hoặc chế độ) của máy, đọc từ lịch sử. */
export interface UptimeStateRow<T> {
  readonly machineId: string;
  readonly value: T | null;
}

export interface UptimeCountRow {
  readonly machineId: string;
  readonly key: string;
  readonly count: number;
}

export interface MachineMapRow {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly status: SlotStatus;
  readonly mine: boolean;
  /** Chỉ khác null khi slot thuộc phạm vi khai thác của người gọi — xem ghi chú dưới. */
  readonly productName: string | null;
  readonly estimatedRemainingSprays: number;
  /**
   * Chai đang lắp ở LOW/EMPTY, hoặc lượng còn lại chạm `low_stock_threshold_ml` của slot — gợi ý tạo
   * yêu cầu bổ sung (FR-RFQ-03, ADR-0018). Chỉ được đưa ra ngoài cho slot của người gọi.
   */
  readonly lowStock: boolean;
}

@Injectable()
export class RptQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async machineExists(machineId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('machines')
      .select('id')
      .where('id', '=', machineId)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Người gọi có còn khai thác ít nhất một slot trên máy này không (FR-RPT-12, BR-012). */
  async holdsAnySlotOnMachine(scope: BrandScope, machineId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('machine_slots as s')
      .select('s.id')
      .where('s.machine_id', '=', machineId)
      .where(brandHoldsSlotNow(scope, 's.id'))
      .executeTakeFirst();
    return row !== undefined;
  }

  /**
   * Sơ đồ slot của một máy.
   *
   * `product_name` lấy qua truy vấn con ĐÃ gắn phạm vi: tên sản phẩm của thương hiệu khác không
   * bao giờ được CSDL trả về, thay vì trả về rồi trông chờ tầng trên xóa đi. Một lớp chặn ở tầng
   * trình bày là một lớp chặn có thể quên (BR-012).
   */
  async machineMap(scope: BrandScope, machineId: string): Promise<MachineMapRow[]> {
    const rows = await this.db
      .selectFrom('machine_slots as s')
      .select([
        's.id as slot_id',
        's.slot_number',
        's.status',
        's.admin_enabled',
        's.estimated_remaining_sprays',
      ])
      .select(sql<boolean>`${brandHoldsSlotNow(scope, 's.id')}`.as('mine'))
      .select(
        sql<boolean>`coalesce((select b.status in ('LOW', 'EMPTY') from bottles b
                                where b.id = s.active_bottle_id), false)
          or (s.low_stock_threshold_ml is not null
              and s.estimated_remaining_ml <= s.low_stock_threshold_ml)`.as('low_stock'),
      )
      .select((eb) =>
        eb
          .selectFrom('slot_rentals as r')
          .innerJoin('fragrance_products as fp', 'fp.id', 'r.fragrance_product_id')
          .whereRef('r.slot_id', '=', 's.id')
          // Hai điều kiện, thiếu cái nào cũng rò: trạng thái để không bốc phải hợp đồng DRAFT hay
          // CLOSED của bên khác trên cùng slot, và brand_id để tên sản phẩm luôn là của người gọi.
          .where('r.status', 'in', [...HOLDING_RENTAL_STATUSES])
          .where(brandScopedByColumn(scope, 'r.brand_id'))
          .select('fp.name')
          .limit(1)
          .as('product_name'),
      )
      .where('s.machine_id', '=', machineId)
      .orderBy('s.slot_number', 'asc')
      .execute();

    return rows.map((r) => ({
      slotId: r.slot_id,
      slotNumber: r.slot_number,
      status: r.admin_enabled ? r.status : 'UNAVAILABLE',
      mine: r.mine,
      productName: r.product_name ?? null,
      estimatedRemainingSprays: r.estimated_remaining_sprays,
      lowStock: r.low_stock,
    }));
  }

  /**
   * FR-RPT-08, FR-RPT-10: số đơn và doanh thu theo từng hóa đơn thuê slot của thương hiệu.
   *
   * Phạm vi đặt ở HAI chỗ, cùng lúc: hóa đơn lọc theo `r.brand_id`, đơn lọc bằng `brandScopedOrders`
   * (kèm `revenue_owner = BRAND`) — đơn bán hàng đã thanh lý của slot cũ mang `brand_id` của thương
   * hiệu nhưng tiền thuộc nền tảng, không được cộng vào (FR-REV-06, FR-EXP-20).
   *
   * Hóa đơn được liệt kê khi thương hiệu còn khai thác slot (ACTIVE, EXPIRING, GRACE), đã trả tiền
   * chờ nạp hàng, hoặc có đơn được tính trong kỳ — để xem lại kỳ cũ của hóa đơn đã kết thúc.
   */
  async brandSlotReport(scope: BrandScope, period: ReportPeriod): Promise<BrandSlotReportRow[]> {
    const counted = sql<boolean>`o.status = any(${sql.val(REVENUE_ORDER_STATUSES)}::order_status[])
        and ${brandScopedOrders(scope, 'o')}
        and o.revenue_owner = 'BRAND'
        and (${period.from ?? null}::timestamptz is null or o.paid_at >= ${period.from ?? null})
        and (${period.to ?? null}::timestamptz is null or o.paid_at < ${period.to ?? null})`;

    const rows = await this.db
      .selectFrom('slot_rentals as r')
      .innerJoin('machine_slots as s', 's.id', 'r.slot_id')
      .innerJoin('machines as m', 'm.id', 's.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .leftJoin('fragrance_products as fp', 'fp.id', 'r.fragrance_product_id')
      .leftJoin('orders as o', (join) =>
        join.onRef('o.slot_rental_id', '=', 'r.id').on(sql<boolean>`${counted}`),
      )
      .select([
        'r.id as rental_id',
        'r.slot_id',
        's.machine_id',
        's.slot_number',
        'l.name as location_name',
        'fp.name as product_name',
      ])
      .select(sql<string>`count(o.id)`.as('order_count'))
      .select(sql<string>`coalesce(sum(o.amount), 0)::numeric(19, 4)`.as('revenue'))
      .where(brandScopedByColumn(scope, 'r.brand_id'))
      .groupBy(['r.id', 'r.slot_id', 's.machine_id', 's.slot_number', 'l.name', 'fp.name'])
      .having((eb) =>
        eb.or([
          eb('r.status', 'in', [...HOLDING_RENTAL_STATUSES]),
          eb.and([eb('r.status', '=', 'DRAFT'), eb('r.paid_at', 'is not', null)]),
          sql<boolean>`count(o.id) > 0`,
        ]),
      )
      .orderBy('s.machine_id')
      .orderBy('s.slot_number')
      .execute();

    return rows.map((r) => ({
      slotRentalId: r.rental_id,
      slotId: r.slot_id,
      machineId: r.machine_id,
      locationName: r.location_name,
      productName: r.product_name ?? null,
      orderCount: Number(r.order_count),
      revenue: r.revenue,
    }));
  }

  /**
   * FR-RPT-16 (ADR-0062 mục 6): mỗi thương hiệu trong phạm vi một dòng. Thương hiệu chưa thuê slot nào vẫn
   * có dòng, các số đều bằng 0, để nền tảng thấy ai chưa bán.
   */
  async brandOverview(
    scope: BrandScope,
    period: ReportPeriod,
    machineScope: MachineScope = { kind: 'UNRESTRICTED' },
  ): Promise<BrandOverviewRow[]> {
    // ADR-0070: nhân sự chỉ thấy thương hiệu đang giữ slot trên máy mình, và số liệu của các máy đó.
    const staffOnly = machineScope.kind === 'STAFF';
    const { rows } = await sql<{
      brand_id: string;
      brand_name: string;
      rented_slot_count: string;
      machines: { machineId: string; displayName: string }[];
      next_rental_id: string | null;
      next_invoice_number: string | null;
      next_ends_at: Date | null;
      overdue_rental_count: string;
      outstanding_grace_fee: string;
      low_stock_slot_count: string;
      order_count: string;
      revenue: string;
    }>`
      WITH held AS (
        SELECT r.id, r.brand_id, r.status, r.invoice_number, r.ends_at,
               m.id AS machine_id, m.display_name, ${SLOT_LOW_STOCK} AS low_stock
          FROM slot_rentals r
          JOIN machine_slots s ON s.id = r.slot_id
          JOIN machines m ON m.id = s.machine_id
         WHERE ${HELD_RENTAL}
           AND ${machineScopedById(machineScope, 'm.id')}
      )
      SELECT b.id AS brand_id,
             b.name AS brand_name,
             (SELECT count(*) FROM held h WHERE h.brand_id = b.id) AS rented_slot_count,
             (SELECT coalesce(json_agg(json_build_object('machineId', x.machine_id,
                                                         'displayName', x.display_name)
                                       ORDER BY x.display_name, x.machine_id), '[]'::json)
                FROM (SELECT DISTINCT h.machine_id, h.display_name FROM held h
                       WHERE h.brand_id = b.id) x) AS machines,
             nx.id AS next_rental_id,
             nx.invoice_number AS next_invoice_number,
             nx.ends_at AS next_ends_at,
             (SELECT count(*) FROM held h
               WHERE h.brand_id = b.id AND h.status = 'GRACE') AS overdue_rental_count,
             (SELECT coalesce(sum(${OUTSTANDING_GRACE_FEE}), 0)::numeric(19, 4)
                FROM rental_grace_fees f
               WHERE f.brand_id = b.id AND f.waived_at IS NULL) AS outstanding_grace_fee,
             (SELECT count(*) FROM held h
               WHERE h.brand_id = b.id AND h.low_stock) AS low_stock_slot_count,
             coalesce(sales.order_count, 0) AS order_count,
             coalesce(sales.revenue, 0)::numeric(19, 4) AS revenue
        FROM brands b
        LEFT JOIN LATERAL (
          SELECT h.id, h.invoice_number, h.ends_at FROM held h
           WHERE h.brand_id = b.id AND h.status IN ('ACTIVE', 'EXPIRING')
           ORDER BY h.ends_at, h.id
           LIMIT 1
        ) nx ON true
        LEFT JOIN LATERAL (
          SELECT count(*) AS order_count, sum(o.amount) AS revenue
            FROM orders o
           WHERE o.brand_id = b.id AND ${countedOrder(scope, period)}
             AND ${machineScopedById(machineScope, 'o.machine_id')}
        ) sales ON true
       WHERE ${brandScopedByColumn(scope, 'b.id')}
         AND (${!staffOnly} OR EXISTS (SELECT 1 FROM held h WHERE h.brand_id = b.id))
       ORDER BY b.name, b.id`.execute(this.db);

    return rows.map((r) => ({
      brandId: r.brand_id,
      brandName: r.brand_name,
      rentedSlotCount: Number(r.rented_slot_count),
      machines: r.machines,
      nextExpiry:
        r.next_rental_id && r.next_ends_at
          ? {
              slotRentalId: r.next_rental_id,
              invoiceNumber: r.next_invoice_number ?? '',
              endsAt: r.next_ends_at,
            }
          : null,
      overdueRentalCount: Number(r.overdue_rental_count),
      outstandingGraceFee: r.outstanding_grace_fee,
      lowStockSlotCount: Number(r.low_stock_slot_count),
      orderCount: Number(r.order_count),
      revenue: r.revenue,
    }));
  }

  async brandExists(brandId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('brands')
      .select('id')
      .where('id', '=', brandId)
      .executeTakeFirst();
    return row !== undefined;
  }

  /**
   * FR-RPT-16 AC5: hóa đơn thương hiệu đang giữ slot, cộng hóa đơn đã thôi giữ nhưng có đơn trong kỳ. Tồn
   * kho chỉ hiện khi hóa đơn còn đứng bán trên slot (ACTIVE, EXPIRING, GRACE): sau đó chai trên slot không
   * còn là của hóa đơn này.
   */
  async brandOverviewSlots(
    scope: BrandScope,
    brandId: string,
    period: ReportPeriod,
    machineScope: MachineScope = { kind: 'UNRESTRICTED' },
  ): Promise<BrandOverviewSlotRow[]> {
    const { rows } = await sql<{
      slot_rental_id: string;
      invoice_number: string | null;
      status: SlotRentalStatus;
      machine_id: string;
      machine_display_name: string;
      location_name: string;
      slot_id: string;
      slot_number: number;
      fragrance_product_id: string | null;
      product_name: string | null;
      starts_at: Date;
      ends_at: Date;
      paid_at: Date | null;
      remaining_ml: string | null;
      remaining_sprays: number | null;
      low_stock: boolean;
      order_count: string;
      revenue: string;
      outstanding_grace_fee: string;
    }>`
      SELECT r.id AS slot_rental_id,
             r.invoice_number,
             r.status,
             m.id AS machine_id,
             m.display_name AS machine_display_name,
             l.name AS location_name,
             s.id AS slot_id,
             s.slot_number,
             r.fragrance_product_id,
             p.name AS product_name,
             r.starts_at,
             r.ends_at,
             r.paid_at,
             CASE WHEN ${SELLING_RENTAL} THEN s.estimated_remaining_ml END AS remaining_ml,
             CASE WHEN ${SELLING_RENTAL} THEN s.estimated_remaining_sprays END AS remaining_sprays,
             (${SELLING_RENTAL} AND ${SLOT_LOW_STOCK}) AS low_stock,
             coalesce(sales.order_count, 0) AS order_count,
             coalesce(sales.revenue, 0)::numeric(19, 4) AS revenue,
             (SELECT coalesce(sum(${OUTSTANDING_GRACE_FEE}), 0)::numeric(19, 4)
                FROM rental_grace_fees f
               WHERE f.slot_rental_id = r.id AND f.waived_at IS NULL) AS outstanding_grace_fee
        FROM slot_rentals r
        JOIN machine_slots s ON s.id = r.slot_id
        JOIN machines m ON m.id = s.machine_id
        JOIN locations l ON l.id = m.location_id
        LEFT JOIN fragrance_products p ON p.id = r.fragrance_product_id
        LEFT JOIN LATERAL (
          SELECT count(*) AS order_count, sum(o.amount) AS revenue
            FROM orders o
           WHERE o.slot_rental_id = r.id AND ${countedOrder(scope, period)}
        ) sales ON true
       WHERE r.brand_id = ${brandId}
         AND ${brandScopedByColumn(scope, 'r.brand_id')}
         AND ${machineScopedById(machineScope, 'm.id')}
         AND (${HELD_RENTAL} OR coalesce(sales.order_count, 0) > 0)
       ORDER BY m.display_name, m.id, s.slot_number, r.starts_at`.execute(this.db);

    return rows.map((r) => ({
      slotRentalId: r.slot_rental_id,
      invoiceNumber: r.invoice_number ?? '',
      status: r.status,
      paidAt: r.paid_at,
      machineId: r.machine_id,
      machineDisplayName: r.machine_display_name,
      locationName: r.location_name,
      slotId: r.slot_id,
      slotNumber: r.slot_number,
      fragranceProductId: r.fragrance_product_id,
      productName: r.product_name,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      remainingMl: r.remaining_ml === null ? null : Number(r.remaining_ml),
      remainingSprays: r.remaining_sprays,
      lowStock: r.low_stock,
      orderCount: Number(r.order_count),
      revenue: r.revenue,
      outstandingGraceFee: r.outstanding_grace_fee,
    }));
  }

  /**
   * FR-SLT-47: doanh thu bán gói thuê và gói bảo quản theo `paid_at` trong `[from, to)`, cộng phí ân hạn
   * đã trừ vào các kỳ chi trả chốt trong khoảng đó (ADR-0037). Phí mới phát sinh mà chưa trừ chưa phải là
   * doanh thu nên không tính. Hóa đơn cũ có phí nằm ngay trên hóa đơn thì tính theo `paid_at` như trước.
   *
   * Chỉ hóa đơn mua theo gói (`rental_package_id` có giá trị — ADR-0006) đã thanh toán và không bị hủy.
   * Hóa đơn mô hình cũ không có ảnh chụp số tiền gói nên không thuộc báo cáo này. Tổng và từng nhóm tính
   * trên cùng một tập dòng, nên cộng các nhóm luôn bằng tổng.
   */
  async rentalSales(
    filter: RentalSalesFilter,
  ): Promise<{ totals: RentalSalesAmountsRow; items: RentalSalesRow[] }> {
    const group = RENTAL_SALES_GROUP_COLUMNS[filter.groupBy];
    const entries = sql<RentalSalesEntry>`(
      select id as rental_id, 1 as invoices, rent_amount, storage_amount, grace_fee_amount
        from slot_rentals
       where paid_at >= ${filter.from} and paid_at < ${filter.to}
         and cancelled_at is null and status <> 'CANCELLED'
      union all
      select f.slot_rental_id, 0, 0, 0, a.amount
        from brand_payout_grace_fees a
        join brand_payouts p on p.id = a.payout_id
        join rental_grace_fees f on f.id = a.rental_grace_fee_id
       where p.confirmed_at >= ${filter.from} and p.confirmed_at < ${filter.to})`;
    const base = this.db
      .selectFrom(entries.as('e'))
      .innerJoin('slot_rentals as r', 'r.id', 'e.rental_id')
      .innerJoin('rental_packages as rp', 'rp.id', 'r.rental_package_id')
      .innerJoin('storage_plans as sp', 'sp.id', 'r.storage_plan_id')
      .innerJoin('machine_slots as s', 's.id', 'r.slot_id')
      .innerJoin('machines as m', 'm.id', 's.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .$if(filter.machineId !== undefined, (qb) => qb.where('m.id', '=', filter.machineId!))
      .$if(filter.locationId !== undefined, (qb) => qb.where('l.id', '=', filter.locationId!));

    const amounts = [
      sql<string>`coalesce(sum(e.invoices), 0)`.as('invoice_count'),
      sql<string>`coalesce(sum(e.rent_amount), 0)::numeric(19, 4)`.as('rent_amount'),
      sql<string>`coalesce(sum(e.storage_amount), 0)::numeric(19, 4)`.as('storage_amount'),
      sql<string>`coalesce(sum(e.grace_fee_amount), 0)::numeric(19, 4)`.as('grace_fee_amount'),
      sql<string>`coalesce(sum(e.rent_amount + e.storage_amount + e.grace_fee_amount), 0)::numeric(19, 4)`.as(
        'total_amount',
      ),
    ] as const;
    const [totals, rows] = await Promise.all([
      base.select(amounts).executeTakeFirstOrThrow(),
      base
        .select([
          sql<string>`${sql.ref(group.key)}`.as('group_key'),
          sql<string>`${sql.ref(group.label)}`.as('group_label'),
          ...amounts,
        ])
        .groupBy([sql.ref(group.key), sql.ref(group.label)])
        .orderBy(sql`total_amount`, 'desc')
        .orderBy(sql`group_label`, 'asc')
        .execute(),
    ]);
    return {
      totals: amountsOf(totals),
      items: rows.map((r) => ({ key: r.group_key, label: r.group_label, ...amountsOf(r) })),
    };
  }

  /**
   * FR-RPT-01, FR-RPT-03, FR-RPT-04, FR-RPT-15: Số liệu dashboard nền tảng.
   */
  async platformDashboard(
    period: ReportPeriod,
    machineScope: MachineScope = { kind: 'UNRESTRICTED' },
  ) {
    // ADR-0070: nhân sự chỉ thấy số liệu của máy mình phụ trách.
    const connRows = await this.db
      .selectFrom('machines')
      .where(machineScopedById(machineScope, 'machines.id'))
      .select(['status', sql<string>`count(id)`.as('count')])
      .groupBy('status')
      .execute();
    const machinesByConnectionStatus: Record<string, number> = {};
    for (const r of connRows) {
      machinesByConnectionStatus[r.status] = Number(r.count);
    }

    const modeRows = await this.db
      .selectFrom('machines')
      .where(machineScopedById(machineScope, 'machines.id'))
      .select(['operating_mode', sql<string>`count(id)`.as('count')])
      .groupBy('operating_mode')
      .execute();
    const machinesByOperatingMode: Record<string, number> = {};
    for (const r of modeRows) {
      machinesByOperatingMode[r.operating_mode] = Number(r.count);
    }

    let orderQuery = this.db
      .selectFrom('orders')
      .where(machineScopedById(machineScope, 'orders.machine_id'));
    if (period.from) orderQuery = orderQuery.where('created_at', '>=', period.from);
    if (period.to) orderQuery = orderQuery.where('created_at', '<', period.to);

    const statusRows = await orderQuery
      .select(['status', sql<string>`count(id)`.as('count')])
      .groupBy('status')
      .execute();
    const byStatus: Record<string, number> = {};
    let totalOrders = 0;
    for (const r of statusRows) {
      const c = Number(r.count);
      byStatus[r.status] = c;
      totalOrders += c;
    }

    let revQuery = this.db
      .selectFrom('orders')
      .where('status', 'in', ['DISPENSED', 'FORFEITED'])
      .where(machineScopedById(machineScope, 'orders.machine_id'));
    if (period.from) revQuery = revQuery.where('paid_at', '>=', period.from);
    if (period.to) revQuery = revQuery.where('paid_at', '<', period.to);
    const revRes = await revQuery
      .select(sql<string>`coalesce(sum(amount), 0)::numeric(19, 4)`.as('total_revenue'))
      .executeTakeFirst();
    const revenueAmount = revRes?.total_revenue ?? '0';

    // FR-RPT-04: Tách bạch DISPENSED, FAILED, FORFEITED (không tính FORFEITED vào lỗi kỹ thuật)
    const successCount = byStatus['DISPENSED'] ?? 0;
    const failureCount = byStatus['FAILED'] ?? 0;
    const unknownCount = byStatus['EXPIRED'] ?? 0;
    const totalTech = successCount + failureCount;
    const successRate = totalTech > 0 ? Number((successCount / totalTech).toFixed(4)) : 1;

    const alertRes = await this.db
      .selectFrom('alerts')
      .where('status', 'in', ['OPEN', 'ACKNOWLEDGED'])
      .where(machineScopedById(machineScope, 'alerts.machine_id'))
      .select((eb) => eb.fn.count<string>('id').as('count'))
      .executeTakeFirst();
    const openAlerts = Number(alertRes?.count ?? 0);

    const ticketRes = await this.db
      .selectFrom('maintenance_tickets')
      .where('status', 'in', ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PART', 'POST_TEST'])
      .where(machineScopedById(machineScope, 'maintenance_tickets.machine_id'))
      .select((eb) => eb.fn.count<string>('id').as('count'))
      .executeTakeFirst();
    const openTickets = Number(ticketRes?.count ?? 0);

    // Bảng tỷ lệ từng máy (FR-RPT-04, ADR-0015)
    const machineOutcomeRows = await this.db
      .selectFrom('machines as m')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .leftJoin('orders as o', (join) =>
        join
          .onRef('o.machine_id', '=', 'm.id')
          .on('o.status', 'in', ['DISPENSED', 'FORFEITED', 'FAILED'])
          .on(
            sql<boolean>`(${period.from ?? null}::timestamptz is null or o.paid_at >= ${period.from ?? null})`,
          )
          .on(
            sql<boolean>`(${period.to ?? null}::timestamptz is null or o.paid_at < ${period.to ?? null})`,
          ),
      )
      .where(machineScopedById(machineScope, 'm.id'))
      .select([
        'm.id as machine_id',
        'm.serial_number',
        'm.display_name',
        'm.status as connection_status',
        'm.operating_mode',
        'l.name as location_name',
        sql<string>`count(case when o.status = 'DISPENSED' then 1 end)`.as('success_count'),
        sql<string>`count(case when o.status = 'FORFEITED' then 1 end)`.as('forfeited_count'),
        sql<string>`count(case when o.status = 'FAILED' then 1 end)`.as('failure_count'),
        sql<string>`count(o.id)`.as('total_paid_orders'),
      ])
      .groupBy([
        'm.id',
        'm.serial_number',
        'm.display_name',
        'm.status',
        'm.operating_mode',
        'l.name',
      ])
      .orderBy('m.serial_number')
      .execute();

    const machineBreakdown = machineOutcomeRows.map((r) => {
      const sCount = Number(r.success_count);
      const forfCount = Number(r.forfeited_count);
      const fCount = Number(r.failure_count);
      const totalPaid = Number(r.total_paid_orders);

      const techTotal = sCount + fCount;
      const mSuccessRate = techTotal > 0 ? Number((sCount / techTotal).toFixed(4)) : 1;
      const mForfeitedRate = totalPaid > 0 ? Number((forfCount / totalPaid).toFixed(4)) : 0;
      const mFailureRate = techTotal > 0 ? Number((fCount / techTotal).toFixed(4)) : 0;

      return {
        machineId: r.machine_id,
        serialNumber: r.serial_number,
        displayName: r.display_name,
        locationName: r.location_name,
        connectionStatus: r.connection_status,
        operatingMode: r.operating_mode,
        totalPaidOrders: totalPaid,
        successCount: sCount,
        forfeitedCount: forfCount,
        failureCount: fCount,
        successRate: mSuccessRate,
        forfeitedRate: mForfeitedRate,
        failureRate: mFailureRate,
        forfeitedAlert: mForfeitedRate > 0.1, // Cảnh báo vượt ngưỡng 10%
      };
    });

    return {
      machinesByConnectionStatus,
      machinesByOperatingMode,
      orders: {
        total: totalOrders,
        byStatus,
        // Money trong contract là chuỗi thập phân, không phải object (openapi.yaml, OrderStats).
        revenue: revenueAmount,
        currency: 'VND' as const,
      },
      dispense: {
        successCount,
        failureCount,
        unknownCount,
        successRate,
      },
      openAlerts,
      openTickets,
      machineBreakdown,
    };
  }

  /**
   * FR-RPT-02, FR-RPT-10: Chuỗi thời gian đơn hàng và doanh thu.
   */
  async ordersTimeseries(
    scope: BrandScope,
    period: ReportPeriod,
    granularity: 'DAY' | 'WEEK' | 'MONTH',
    machineScope: MachineScope = { kind: 'UNRESTRICTED' },
  ): Promise<Array<{ bucket: string; orderCount: number; revenue: string }>> {
    const truncUnit = granularity === 'MONTH' ? 'month' : granularity === 'WEEK' ? 'week' : 'day';

    const counted = sql<boolean>`o.status in ('DISPENSED', 'FORFEITED')
      and ${brandScopedOrders(scope, 'o')}
      and ${machineScopedById(machineScope, 'o.machine_id')}
      and (${scope.kind === 'BRAND' ? sql`o.revenue_owner = 'BRAND'` : sql`1=1`})
      and (${period.from ?? null}::timestamptz is null or o.paid_at >= ${period.from ?? null})
      and (${period.to ?? null}::timestamptz is null or o.paid_at < ${period.to ?? null})`;

    const rows = await this.db
      .selectFrom('orders as o')
      .select([
        sql<string>`date_trunc(${sql.lit(truncUnit)}, o.paid_at)::text`.as('bucket'),
        sql<string>`count(o.id)`.as('order_count'),
        sql<string>`coalesce(sum(o.amount), 0)::numeric(19, 4)`.as('revenue'),
      ])
      .where(counted)
      .groupBy(sql`date_trunc(${sql.lit(truncUnit)}, o.paid_at)`)
      .orderBy(sql`date_trunc(${sql.lit(truncUnit)}, o.paid_at)`, 'asc')
      .execute();

    return rows.map((r) => ({
      bucket: new Date(r.bucket).toISOString(),
      orderCount: Number(r.order_count),
      revenue: r.revenue,
    }));
  }

  /**
   * FR-INV-21, FR-RPT-07: Báo cáo tồn kho slot và máy.
   */
  async inventoryReport(
    scope: BrandScope,
    filter: {
      lowStockOnly?: boolean;
      machineId?: string;
      fragranceProductId?: string;
      machineScope?: MachineScope;
    },
  ) {
    let base = this.db
      .selectFrom('machine_slots as s')
      .innerJoin('machines as m', 'm.id', 's.machine_id')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .leftJoin('slot_rentals as r', (join) =>
        join.onRef('r.slot_id', '=', 's.id').on('r.status', 'in', [...HOLDING_RENTAL_STATUSES]),
      )
      .leftJoin('fragrance_products as fp', 'fp.id', 'r.fragrance_product_id')
      .leftJoin('bottles as b', (join) => join.onRef('b.id', '=', 's.active_bottle_id'));

    if (scope.kind === 'BRAND') {
      base = base.where('r.brand_id', '=', scope.brandId);
    }
    if (filter.machineScope) base = base.where(machineScopedById(filter.machineScope, 'm.id'));
    if (filter.machineId) {
      base = base.where('m.id', '=', filter.machineId);
    }
    if (filter.fragranceProductId) {
      base = base.where('r.fragrance_product_id', '=', filter.fragranceProductId);
    }

    const rows = await base
      .select([
        'r.brand_id',
        'r.fragrance_product_id',
        'fp.name as product_name',
        'b.batch_id',
        's.machine_id',
        's.id as slot_id',
        's.slot_number',
        's.status as slot_status',
        's.estimated_remaining_sprays',
        's.estimated_remaining_ml',
        's.low_stock_threshold_ml',
        'm.serial_number as machine_serial',
        'l.name as location_name',
      ])
      .execute();

    const items = rows
      .filter((r) => r.brand_id && r.fragrance_product_id)
      .map((r) => {
        const sprays = r.estimated_remaining_sprays ?? 0;
        const remainingMl = Number(r.estimated_remaining_ml ?? (sprays * 0.1).toFixed(1));
        const threshold = Number(r.low_stock_threshold_ml ?? 10);
        const isLow = remainingMl <= threshold || sprays < 50;
        return {
          brandId: r.brand_id!,
          fragranceProductId: r.fragrance_product_id!,
          productName: r.product_name ?? undefined,
          batchId: r.batch_id ?? null,
          machineId: r.machine_id,
          slotId: r.slot_id,
          estimatedRemainingMl: remainingMl,
          estimatedRemainingSprays: sprays,
          lowStock: isLow,
        };
      });

    if (filter.lowStockOnly) {
      return items.filter((i) => i.lowStock);
    }

    return items;
  }

  /**
   * FR-RPT-06: xếp hạng sản phẩm theo số lượt được chọn trên kiosk (`kiosk_interaction_events`), kèm số
   * đơn đã thanh toán trong cùng khoảng và bộ lọc.
   *
   * Phạm vi ở cả hai nguồn: sự kiện lọc theo `e.brand_id`, đơn lọc bằng `brandScopedOrders` (kèm
   * `revenue_owner = BRAND`). Với tài khoản thương hiệu, sự kiện của hóa đơn đã LIQUIDATED bị loại hẳn:
   * bảng sự kiện không ghi chủ sở hữu doanh thu, mà sau thanh lý slot bán hàng của nền tảng. Mất phần lịch
   * sử trước thanh lý vẫn hơn để thương hiệu thấy hoạt động bán hàng của nền tảng (FR-EXP-20).
   */
  async productRanking(
    scope: BrandScope,
    filter: ProductRankingFilter,
  ): Promise<ProductRankingRow[]> {
    const { from, to, slotId, machineId, locationId } = filter;
    const rows = await this.db
      .selectFrom('kiosk_interaction_events as e')
      .innerJoin('fragrance_products as fp', 'fp.id', 'e.fragrance_product_id')
      .innerJoin('machines as m', 'm.id', 'e.machine_id')
      .innerJoin('slot_rentals as r', 'r.id', 'e.slot_rental_id')
      .where(brandScopedByColumn(scope, 'e.brand_id'))
      .$if(scope.kind === 'BRAND', (qb) => qb.where('r.status', '<>', 'LIQUIDATED'))
      .$if(from !== undefined, (qb) => qb.where('e.occurred_at', '>=', from!))
      .$if(to !== undefined, (qb) => qb.where('e.occurred_at', '<', to!))
      .$if(slotId !== undefined, (qb) => qb.where('e.slot_id', '=', slotId!))
      .$if(machineId !== undefined, (qb) => qb.where('e.machine_id', '=', machineId!))
      .$if(locationId !== undefined, (qb) => qb.where('m.location_id', '=', locationId!))
      .select([
        'e.fragrance_product_id',
        'fp.name as product_name',
        sql<string>`count(*) filter (where e.event_type = 'PRODUCT_IMPRESSION')`.as('impressions'),
        sql<string>`count(*) filter (where e.event_type = 'PRODUCT_SELECTED')`.as('selections'),
      ])
      .select((eb) =>
        eb
          .selectFrom('orders as o')
          .innerJoin('machines as om', 'om.id', 'o.machine_id')
          .whereRef('o.fragrance_product_id', '=', 'e.fragrance_product_id')
          .where(brandScopedOrders(scope, 'o'))
          .where('o.paid_at', 'is not', null)
          .$if(from !== undefined, (qb) => qb.where('o.paid_at', '>=', from!))
          .$if(to !== undefined, (qb) => qb.where('o.paid_at', '<', to!))
          .$if(slotId !== undefined, (qb) => qb.where('o.slot_id', '=', slotId!))
          .$if(machineId !== undefined, (qb) => qb.where('o.machine_id', '=', machineId!))
          .$if(locationId !== undefined, (qb) => qb.where('om.location_id', '=', locationId!))
          .select(sql<string>`count(*)`.as('n'))
          .as('order_count'),
      )
      .groupBy(['e.fragrance_product_id', 'fp.name'])
      .orderBy(sql`selections`, 'desc')
      .orderBy('fp.name', 'asc')
      .execute();
    return rows.map((r) => ({
      fragranceProductId: r.fragrance_product_id,
      productName: r.product_name,
      impressionCount: Number(r.impressions),
      selectionCount: Number(r.selections),
      orderCount: Number(r.order_count ?? 0),
    }));
  }

  /**
   * FR-RPT-13: máy tồn tại ít nhất một lúc trong `[from, to)` — tạo trước `to`, chưa gỡ hoặc gỡ sau `from`.
   */
  async uptimeMachines(
    from: Date,
    to: Date,
    locationId: string | undefined,
    machineScope: MachineScope = { kind: 'UNRESTRICTED' },
  ): Promise<UptimeMachineRow[]> {
    return this.db
      .selectFrom('machines as m')
      .innerJoin('locations as l', 'l.id', 'm.location_id')
      .where(machineScopedById(machineScope, 'm.id'))
      .where('m.created_at', '<', to)
      .where((eb) =>
        eb.or([eb('m.decommissioned_at', 'is', null), eb('m.decommissioned_at', '>', from)]),
      )
      .$if(locationId !== undefined, (qb) => qb.where('m.location_id', '=', locationId!))
      .select([
        'm.id as machineId',
        'm.display_name as displayName',
        'm.serial_number as serialNumber',
        'm.location_id as locationId',
        'l.name as locationName',
        'm.created_at as createdAt',
        'm.decommissioned_at as decommissionedAt',
        'm.status as connection',
        'm.operating_mode as mode',
      ])
      .orderBy('l.name')
      .orderBy('m.display_name')
      .execute();
  }

  /**
   * Trạng thái ở mốc `at` của từng máy, theo một chiều: giá trị `to_*` của dòng gần nhất tại hoặc trước
   * `at`. Máy chưa có dòng nào trước `at` thì lấy giá trị `from_*` của dòng đầu tiên sau `at` — đó là
   * trạng thái máy đang ở trước lần đổi đầu tiên. Máy không có dòng nào của chiều này thì không có mặt.
   */
  async uptimeStateAt(
    machineIds: readonly string[],
    at: Date,
    dimension: 'connection',
  ): Promise<UptimeStateRow<MachineConnectionStatus>[]>;
  async uptimeStateAt(
    machineIds: readonly string[],
    at: Date,
    dimension: 'mode',
  ): Promise<UptimeStateRow<MachineOperatingMode>[]>;
  async uptimeStateAt(
    machineIds: readonly string[],
    at: Date,
    dimension: 'connection' | 'mode',
  ): Promise<UptimeStateRow<string>[]> {
    if (machineIds.length === 0) return [];
    const toCol =
      dimension === 'connection' ? sql.ref('to_connection_status') : sql.ref('to_operating_mode');
    const fromCol =
      dimension === 'connection'
        ? sql.ref('from_connection_status')
        : sql.ref('from_operating_mode');
    const { rows } = await sql<{ machine_id: string; value: string | null }>`
      SELECT DISTINCT ON (machine_id) machine_id, value
        FROM (
          SELECT machine_id, ${toCol}::text AS value, 0 AS side, occurred_at AS sort_at
            FROM machine_status_histories
           WHERE machine_id = ANY(${[...machineIds]}::uuid[])
             AND ${toCol} IS NOT NULL
             AND occurred_at <= ${at}
          UNION ALL
          SELECT machine_id, ${fromCol}::text AS value, 1 AS side, occurred_at AS sort_at
            FROM machine_status_histories
           WHERE machine_id = ANY(${[...machineIds]}::uuid[])
             AND ${toCol} IS NOT NULL
             AND occurred_at > ${at}
        ) s
       ORDER BY machine_id, side,
                CASE WHEN side = 0 THEN sort_at END DESC,
                CASE WHEN side = 1 THEN sort_at END ASC
    `.execute(this.db);
    return rows.map((r) => ({ machineId: r.machine_id, value: r.value }));
  }

  /** Các lần đổi kết nối hoặc chế độ trong `(from, to)`, xếp theo thời gian. */
  async uptimeChanges(
    machineIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<UptimeHistoryRow[]> {
    if (machineIds.length === 0) return [];
    return this.db
      .selectFrom('machine_status_histories')
      .where('machine_id', 'in', [...machineIds])
      .where('occurred_at', '>', from)
      .where('occurred_at', '<', to)
      .select([
        'machine_id as machineId',
        'occurred_at as at',
        'to_connection_status as connection',
        'to_operating_mode as mode',
      ])
      .orderBy('occurred_at')
      .orderBy('id')
      .execute();
  }

  /** Số cảnh báo có `first_occurred_at` trong `[from, to)`, theo máy và mức độ. */
  async uptimeAlertCounts(
    machineIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<(UptimeCountRow & { key: AlertSeverity })[]> {
    if (machineIds.length === 0) return [];
    const rows = await this.db
      .selectFrom('alerts')
      .where('machine_id', 'in', [...machineIds])
      .where('first_occurred_at', '>=', from)
      .where('first_occurred_at', '<', to)
      .select(['machine_id', 'severity', sql<string>`count(*)`.as('count')])
      .groupBy(['machine_id', 'severity'])
      .execute();
    return rows.map((r) => ({ machineId: r.machine_id, key: r.severity, count: Number(r.count) }));
  }

  /** Số phiếu bảo trì tạo trong `[from, to)`, theo máy. */
  async uptimeTicketCounts(
    machineIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<UptimeCountRow[]> {
    if (machineIds.length === 0) return [];
    const rows = await this.db
      .selectFrom('maintenance_tickets')
      .where('machine_id', 'in', [...machineIds])
      .where('created_at', '>=', from)
      .where('created_at', '<', to)
      .select(['machine_id', sql<string>`count(*)`.as('count')])
      .groupBy('machine_id')
      .execute();
    return rows.map((r) => ({ machineId: r.machine_id, key: 'TICKET', count: Number(r.count) }));
  }
}

function amountsOf(r: {
  invoice_count: string;
  rent_amount: string;
  storage_amount: string;
  grace_fee_amount: string;
  total_amount: string;
}): RentalSalesAmountsRow {
  return {
    invoiceCount: Number(r.invoice_count),
    rentAmount: r.rent_amount,
    storageAmount: r.storage_amount,
    graceFeeAmount: r.grace_fee_amount,
    totalAmount: r.total_amount,
  };
}
