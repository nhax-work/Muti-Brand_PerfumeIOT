/**
 * Nghiệp vụ báo cáo (module RPT).
 *
 * Sơ đồ máy (FR-RPT-12) — đường DUY NHẤT để Brand Admin nhìn thấy slot của mình trên một máy dùng
 * chung —, báo cáo theo slot (FR-RPT-08), xếp hạng sản phẩm (FR-RPT-06), doanh thu bán gói
 * (FR-SLT-47, chỉ Super Admin), dashboard nền tảng (FR-RPT-01, 03, 04), chuỗi thời gian đơn hàng
 * (FR-RPT-02), báo cáo tồn kho (FR-INV-21, FR-RPT-07) và tổng quan theo thương hiệu (FR-RPT-16).
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Schema } from '@scentstation/contracts';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { AppError, invalidField, notFoundFor } from '../../shared/errors/index.js';
import type { BrandScope, MachineScope, Principal } from '../../shared/scoping/index.js';
import {
  availabilityPercent,
  splitUptime,
  toMinutes,
  type StatusChange,
} from './machine-uptime.js';
import {
  RptQueries,
  type BrandOverviewSlotRow,
  type MachineMapRow,
  type ProductRankingFilter,
  type ReportPeriod,
  type RentalSalesGroupBy,
} from './rpt.queries.js';

export type MachineMapSlotDto = Schema<'MachineMapSlot'>;
export type BrandSlotReportDto = Schema<'BrandSlotReportItem'>;
export type BrandOverviewDto = Schema<'BrandOverviewItem'>;
export type BrandOverviewSlotDto = Schema<'BrandOverviewSlot'>;
export type ProductRankingDto = Schema<'ProductRankingItem'>;
export type RentalSalesReportDto = Schema<'RentalSalesReport'>;
export type MachineUptimeReportDto = Schema<'MachineUptimeReport'>;

/** FR-RPT-13: thiếu `from` thì lấy 30 ngày gần nhất (ADR-0038 mục 6.1). */
const UPTIME_DEFAULT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Việt Nam không có giờ mùa hè — lệch cố định UTC+7. */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày đầu tháng chứa `at`, theo giờ Việt Nam, dưới dạng mốc UTC. */
function vnMonthStart(at: Date): Date {
  const local = new Date(at.getTime() + VN_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - VN_OFFSET_MS);
}

/**
 * Slot ngoài phạm vi khai thác: đúng ba trường, không hơn.
 *
 * Dựng một object MỚI thay vì xóa trường khỏi object đã có — thêm cột vào truy vấn sau này sẽ
 * không âm thầm chảy ra ngoài qua đường này (FR-RPT-12, FR-BND-08 AC3, BR-012).
 */
function toForeignSlotDto(row: MachineMapRow): MachineMapSlotDto {
  return { slotNumber: row.slotNumber, mine: false, available: false };
}

function toOwnSlotDto(row: MachineMapRow): MachineMapSlotDto {
  return {
    slotNumber: row.slotNumber,
    mine: true,
    available: row.status === 'AVAILABLE',
    slotId: row.slotId,
    productName: row.productName,
    estimatedRemainingSprays: row.estimatedRemainingSprays,
    lowStock: row.lowStock,
  };
}

/** FR-SLT-41 AC1: cùng cách suy nhãn với `stageOf` của SLT (openapi `RentalInvoiceStage`). */
function invoiceStage(row: BrandOverviewSlotRow): BrandOverviewSlotDto['stage'] {
  switch (row.status) {
    case 'DRAFT':
      return row.paidAt ? 'AWAITING_STOCK' : 'AWAITING_PAYMENT';
    case 'RENEWED':
    case 'CLOSED':
    case 'TERMINATED':
      return 'ENDED';
    default:
      return row.status;
  }
}

function assertPeriod(period: ReportPeriod): void {
  if (period.from && period.to && period.from >= period.to) {
    throw invalidField('to', 'validation.periodEndBeforeStart');
  }
}

@Injectable()
export class RptService {
  constructor(
    @Inject(RptQueries) private readonly queries: RptQueries,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * FR-RPT-12: Brand Admin chỉ thấy slot thuộc hợp đồng của mình; slot còn lại là `mine = false`,
   * `available = false` và không kèm thông tin nào khác.
   *
   * Máy mà người gọi không còn khai thác slot nào bị từ chối như thể không tồn tại. Nếu không,
   * thương hiệu chỉ cần duyệt id máy là đếm được toàn bộ máy và số slot của nền tảng — đúng thứ
   * BR-012 cấm. Tài khoản mức nền tảng không bị chặn này (FR-BND-07).
   */
  async getMachineMap(
    principal: Principal,
    scope: BrandScope,
    machineId: string,
  ): Promise<MachineMapSlotDto[]> {
    if (!(await this.queries.machineExists(machineId))) {
      throw notFoundFor(principal);
    }
    if (!(await this.queries.holdsAnySlotOnMachine(scope, machineId))) {
      throw notFoundFor(principal);
    }

    const rows = await this.queries.machineMap(scope, machineId);
    return rows.map((row) => (row.mine ? toOwnSlotDto(row) : toForeignSlotDto(row)));
  }

  /**
   * FR-RPT-08, FR-RPT-10: số đơn và doanh thu theo từng slot thương hiệu thuê, trong `[from, to)`
   * theo thời điểm khách trả tiền. Bỏ trống mốc nào thì không giới hạn phía đó. Tài khoản mức nền
   * tảng thấy mọi thương hiệu (FR-BND-07).
   */
  async getBrandSlotReport(scope: BrandScope, period: ReportPeriod): Promise<BrandSlotReportDto[]> {
    if (period.from && period.to && period.from >= period.to) {
      throw invalidField('to', 'validation.periodEndBeforeStart');
    }
    const rows = await this.queries.brandSlotReport(scope, period);
    return rows.map((row) => ({
      slotRentalId: row.slotRentalId,
      slotId: row.slotId,
      machineId: row.machineId,
      locationName: row.locationName,
      ...(row.productName !== null ? { productName: row.productName } : {}),
      orderCount: row.orderCount,
      revenue: row.revenue,
    }));
  }

  /**
   * FR-RPT-16 (ADR-0062 mục 6): mỗi thương hiệu một dòng. Tài khoản nền tảng thấy mọi thương hiệu,
   * Brand Admin chỉ thấy thương hiệu mình (FR-RPT-10).
   */
  async getBrandOverview(
    scope: BrandScope,
    period: ReportPeriod,
    machineScope?: MachineScope,
  ): Promise<BrandOverviewDto[]> {
    assertPeriod(period);
    const rows = await this.queries.brandOverview(scope, period, machineScope);
    return rows.map((row) => ({
      ...row,
      machines: [...row.machines],
      nextExpiry: row.nextExpiry
        ? { ...row.nextExpiry, endsAt: row.nextExpiry.endsAt.toISOString() }
        : null,
    }));
  }

  /**
   * FR-RPT-16 AC5: từng slot của một thương hiệu. Brand Admin hỏi thương hiệu khác nhận FORBIDDEN_SCOPE
   * trước cả khi biết thương hiệu đó có tồn tại hay không.
   */
  async getBrandOverviewSlots(
    scope: BrandScope,
    brandId: string,
    period: ReportPeriod,
    machineScope?: MachineScope,
  ): Promise<BrandOverviewSlotDto[]> {
    if (scope.kind === 'BRAND' && scope.brandId !== brandId) {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }
    assertPeriod(period);
    if (!(await this.queries.brandExists(brandId))) {
      throw new AppError('NOT_FOUND', 'common.notFound');
    }
    const rows = await this.queries.brandOverviewSlots(scope, brandId, period, machineScope);
    return rows.map((row) => ({
      slotRentalId: row.slotRentalId,
      invoiceNumber: row.invoiceNumber,
      stage: invoiceStage(row),
      machineId: row.machineId,
      machineDisplayName: row.machineDisplayName,
      locationName: row.locationName,
      slotId: row.slotId,
      slotNumber: row.slotNumber,
      fragranceProductId: row.fragranceProductId,
      productName: row.productName,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      remainingMl: row.remainingMl,
      remainingSprays: row.remainingSprays,
      lowStock: row.lowStock,
      orderCount: row.orderCount,
      revenue: row.revenue,
      outstandingGraceFee: row.outstandingGraceFee,
    }));
  }

  /**
   * FR-RPT-06: xếp hạng sản phẩm theo lượt được chọn trên kiosk. Brand Admin chỉ thấy sản phẩm của mình
   * (BR-007, BR-012) — phạm vi áp ở truy vấn.
   */
  async getProductRanking(
    scope: BrandScope,
    filter: ProductRankingFilter,
  ): Promise<ProductRankingDto[]> {
    if (filter.from && filter.to && filter.from >= filter.to) {
      throw invalidField('to', 'validation.periodEndBeforeStart');
    }
    return this.queries.productRanking(scope, filter);
  }

  /**
   * FR-SLT-47, FR-RPT-15: doanh thu bán gói của nền tảng. Mặc định từ đầu tháng hiện tại (giờ Việt Nam)
   * tới hiện tại. Quyền `revenue.manage` chỉ Super Admin có; kiểm phạm vi thêm một lần để tài khoản
   * thương hiệu không bao giờ thấy doanh thu nền tảng dù được cấp nhầm quyền.
   */
  async getRentalSales(
    scope: BrandScope,
    filter: {
      readonly from?: Date | undefined;
      readonly to?: Date | undefined;
      readonly groupBy: RentalSalesGroupBy;
      readonly machineId?: string | undefined;
      readonly locationId?: string | undefined;
    },
  ): Promise<RentalSalesReportDto> {
    if (scope.kind !== 'UNRESTRICTED') {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }
    const now = this.clock.now();
    const to = filter.to ?? now;
    const from = filter.from ?? vnMonthStart(now);
    if (from >= to) throw invalidField('to', 'validation.periodEndBeforeStart');
    const { totals, items } = await this.queries.rentalSales({ ...filter, from, to });
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      currency: 'VND',
      groupBy: filter.groupBy,
      totals,
      items,
    };
  }

  /**
   * FR-RPT-01, FR-RPT-03, FR-RPT-04, FR-RPT-15: Dashboard nền tảng (chỉ Platform Super Admin).
   */
  async getPlatformDashboard(scope: BrandScope, period: ReportPeriod, machineScope?: MachineScope) {
    if (scope.kind !== 'UNRESTRICTED') {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }
    if (period.from && period.to && period.from >= period.to) {
      throw invalidField('to', 'validation.periodEndBeforeStart');
    }
    return this.queries.platformDashboard(period, machineScope);
  }

  /**
   * FR-RPT-13, FR-RPT-15 (ADR-0038 mục 6.1): thời gian bán được, mất kết nối, bảo trì, vô hiệu hóa, tỷ lệ
   * sẵn sàng, số cảnh báo theo mức độ và số phiếu bảo trì của từng máy. Chỉ tài khoản mức nền tảng: báo
   * cáo không có dữ liệu thương hiệu, nhưng là số liệu toàn nền tảng.
   *
   * `to` ở tương lai được cắt về hiện tại — chưa xảy ra thì không tính là chạy hay ngừng.
   */
  async getMachineUptime(
    scope: BrandScope,
    filter: {
      readonly from?: Date | undefined;
      readonly to?: Date | undefined;
      readonly locationId?: string | undefined;
    },
    machineScope?: MachineScope,
  ): Promise<MachineUptimeReportDto> {
    if (scope.kind !== 'UNRESTRICTED') {
      throw new AppError('FORBIDDEN_SCOPE', 'common.outOfScope');
    }
    const now = this.clock.now();
    const requestedTo = filter.to ?? now;
    const from = filter.from ?? new Date(requestedTo.getTime() - UPTIME_DEFAULT_DAYS * DAY_MS);
    if (from >= requestedTo) throw invalidField('to', 'validation.periodEndBeforeStart');
    const to = requestedTo > now ? now : requestedTo;

    const machines = await this.queries.uptimeMachines(from, to, filter.locationId, machineScope);
    const ids = machines.map((m) => m.machineId);
    const [connections, modes, changes, alerts, tickets] = await Promise.all([
      this.queries.uptimeStateAt(ids, from, 'connection'),
      this.queries.uptimeStateAt(ids, from, 'mode'),
      this.queries.uptimeChanges(ids, from, to),
      this.queries.uptimeAlertCounts(ids, from, to),
      this.queries.uptimeTicketCounts(ids, from, to),
    ]);

    const connectionAt = new Map(connections.map((r) => [r.machineId, r.value]));
    const modeAt = new Map(modes.map((r) => [r.machineId, r.value]));
    const changesOf = new Map<string, StatusChange[]>();
    for (const c of changes) {
      const list = changesOf.get(c.machineId) ?? [];
      list.push({ at: c.at, connection: c.connection, mode: c.mode });
      changesOf.set(c.machineId, list);
    }
    const ticketsOf = new Map(tickets.map((r) => [r.machineId, r.count]));

    const items = machines.map((m) => {
      const start = m.createdAt > from ? m.createdAt : from;
      const end = m.decommissionedAt && m.decommissionedAt < to ? m.decommissionedAt : to;
      // Máy chưa từng đổi trạng thái thì trạng thái hiện tại là trạng thái suốt khoảng. Dòng đầu tiên
      // không ghi `from_*` (máy mới tạo) thì lấy mặc định lúc tạo máy: OFFLINE, NORMAL.
      const connection = connectionAt.has(m.machineId)
        ? (connectionAt.get(m.machineId) ?? 'OFFLINE')
        : m.connection;
      const mode = modeAt.has(m.machineId) ? (modeAt.get(m.machineId) ?? 'NORMAL') : m.mode;
      const split = splitUptime({
        start,
        end,
        connection,
        mode,
        changes: changesOf.get(m.machineId) ?? [],
      });
      const alertCounts = { INFO: 0, WARNING: 0, HIGH: 0, CRITICAL: 0 };
      for (const a of alerts) if (a.machineId === m.machineId) alertCounts[a.key] = a.count;
      return {
        machineId: m.machineId,
        displayName: m.displayName,
        serialNumber: m.serialNumber,
        locationId: m.locationId,
        locationName: m.locationName,
        decommissionedAt: m.decommissionedAt?.toISOString() ?? null,
        periodMinutes: toMinutes(split.periodMs),
        sellableMinutes: toMinutes(split.sellableMs),
        offlineMinutes: toMinutes(split.offlineMs),
        maintenanceMinutes: toMinutes(split.maintenanceMs),
        disabledMinutes: toMinutes(split.disabledMs),
        availabilityPercent: availabilityPercent(split),
        alertCounts,
        ticketCount: ticketsOf.get(m.machineId) ?? 0,
      };
    });
    return { from: from.toISOString(), to: to.toISOString(), items };
  }

  /**
   * FR-RPT-02, FR-RPT-10: Chuỗi thời gian đơn hàng và doanh thu.
   */
  async getOrdersTimeseries(
    scope: BrandScope,
    period: ReportPeriod,
    granularity: 'DAY' | 'WEEK' | 'MONTH' = 'DAY',
    machineScope?: MachineScope,
  ) {
    if (period.from && period.to && period.from >= period.to) {
      throw invalidField('to', 'validation.periodEndBeforeStart');
    }
    return this.queries.ordersTimeseries(scope, period, granularity, machineScope);
  }

  /**
   * FR-INV-21, FR-RPT-07: Báo cáo tồn kho slot và máy.
   */
  async getInventoryReport(
    scope: BrandScope,
    filter: { lowStockOnly?: boolean; machineId?: string; fragranceProductId?: string },
    machineScope?: MachineScope,
  ) {
    return this.queries.inventoryReport(scope, {
      ...filter,
      ...(machineScope ? { machineScope } : {}),
    });
  }
}
