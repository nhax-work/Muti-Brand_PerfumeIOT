/**
 * Cửa vào HTTP của module RPT.
 * Đường dẫn và dữ liệu theo spec/contracts/openapi.yaml, nhóm tag RPT.
 */

import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../shared/http/validation.js';
import type { BrandScope, MachineScope } from '../../shared/scoping/index.js';
import {
  CurrentBrandScope,
  CurrentMachineScope,
  CurrentUser,
  RequireAnyPermission,
  RequirePermissions,
  type AuthenticatedUser,
} from '../auth/index.js';
import { RptService } from './rpt.service.js';

const REPORT_BRAND = 'report.brand';
const REPORT_PLATFORM = 'report.platform';
const REVENUE_MANAGE = 'revenue.manage';
const INVENTORY_MANAGE = 'inventory.manage';

const IdParam = z.string().uuid();

/** openapi `components.parameters.from/to` — ISO-8601 có offset; `from` bao gồm, `to` không. */
const PeriodQuery = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict();

const ProductRankingQuery = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    slotId: z.string().uuid().optional(),
    machineId: z.string().uuid().optional(),
    locationId: z.string().uuid().optional(),
  })
  .strict();

const RentalSalesQuery = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    groupBy: z.enum(['PACKAGE', 'STORAGE_PLAN', 'MACHINE', 'LOCATION']).default('PACKAGE'),
    machineId: z.string().uuid().optional(),
    locationId: z.string().uuid().optional(),
  })
  .strict();

const MachineUptimeQuery = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    locationId: z.string().uuid().optional(),
  })
  .strict();

const TimeseriesQuery = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    granularity: z.enum(['DAY', 'WEEK', 'MONTH']).optional(),
  })
  .strict();

const InventoryReportQuery = z
  .object({
    lowStockOnly: z.union([z.boolean(), z.string().transform((v) => v === 'true')]).optional(),
    machineId: z.string().uuid().optional(),
    fragranceProductId: z.string().uuid().optional(),
  })
  .strict();

@Controller('reports')
export class RptController {
  constructor(@Inject(RptService) private readonly reports: RptService) {}

  /**
   * FR-RPT-01, FR-RPT-03, FR-RPT-04, FR-RPT-15: Dashboard nền tảng.
   * Chỉ Platform Super Admin và Operations Staff.
   */
  @Get('platform-dashboard')
  @RequirePermissions(REPORT_PLATFORM)
  getPlatformDashboard(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() query: unknown,
  ) {
    return this.reports.getPlatformDashboard(scope, parseBody(PeriodQuery, query), machineScope);
  }

  /**
   * FR-RPT-02, FR-RPT-10: Chuỗi thời gian số giao dịch và doanh thu.
   * Brand Admin xem trong phạm vi hóa đơn của mình; Operations Staff xem toàn nền tảng trên dashboard.
   */
  @Get('orders-timeseries')
  @RequireAnyPermission(REPORT_BRAND, REPORT_PLATFORM)
  getOrdersTimeseries(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() query: unknown,
  ) {
    const q = parseBody(TimeseriesQuery, query);
    return this.reports.getOrdersTimeseries(
      scope,
      { from: q.from, to: q.to },
      q.granularity,
      machineScope,
    );
  }

  /**
   * FR-INV-21, FR-RPT-07: Báo cáo tồn kho.
   * Brand Admin (report.brand) chỉ thấy slot mình thuê; Inventory Staff (inventory.manage) và
   * Operations Staff (report.platform) thấy toàn bộ — đây là màn hình làm việc hằng ngày của họ.
   */
  @Get('inventory')
  @RequireAnyPermission(REPORT_BRAND, REPORT_PLATFORM, INVENTORY_MANAGE)
  getInventoryReport(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() query: unknown,
  ) {
    const q = parseBody(InventoryReportQuery, query);
    return this.reports.getInventoryReport(scope, q, machineScope);
  }

  /**
   * FR-RPT-12: Sơ đồ slot của một máy.
   *
   * Quyền `report.brand` chứ không phải `machine.manage`: đây là màn hình của Brand Admin.
   * Platform Super Admin có đủ mọi quyền nên vẫn gọi được, và phạm vi UNRESTRICTED làm mọi slot
   * hiện `mine = true` (FR-BND-07).
   */
  @Get('machine-map/:machineId')
  @RequirePermissions(REPORT_BRAND)
  getMachineMap(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentBrandScope() scope: BrandScope,
    @Param('machineId') machineId: string,
  ) {
    return this.reports.getMachineMap(actor, scope, parseBody(IdParam, machineId));
  }

  /** FR-RPT-08, FR-RPT-10: số đơn và doanh thu theo từng slot thương hiệu thuê. */
  @Get('brand-slots')
  @RequirePermissions(REPORT_BRAND)
  getBrandSlots(@CurrentBrandScope() scope: BrandScope, @Query() query: unknown) {
    return this.reports.getBrandSlotReport(scope, parseBody(PeriodQuery, query));
  }

  /** FR-RPT-16 (ADR-0062 mục 6): tổng quan theo thương hiệu, Brand Admin chỉ thấy thương hiệu mình. */
  @Get('brand-overview')
  @RequireAnyPermission(REPORT_BRAND, REPORT_PLATFORM)
  getBrandOverview(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() query: unknown,
  ) {
    return this.reports.getBrandOverview(scope, parseBody(PeriodQuery, query), machineScope);
  }

  /** FR-RPT-16 AC5: từng slot của một thương hiệu. */
  @Get('brand-overview/:brandId/slots')
  @RequireAnyPermission(REPORT_BRAND, REPORT_PLATFORM)
  getBrandOverviewSlots(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Param('brandId') brandId: string,
    @Query() query: unknown,
  ) {
    return this.reports.getBrandOverviewSlots(
      scope,
      parseBody(IdParam, brandId),
      parseBody(PeriodQuery, query),
      machineScope,
    );
  }

  /** FR-RPT-06, FR-RPT-10: xếp hạng sản phẩm theo lượt được chọn trên kiosk. */
  @Get('product-ranking')
  @RequirePermissions(REPORT_BRAND)
  getProductRanking(@CurrentBrandScope() scope: BrandScope, @Query() query: unknown) {
    return this.reports.getProductRanking(scope, parseBody(ProductRankingQuery, query));
  }

  /**
   * FR-RPT-13, FR-RPT-15 (ADR-0038 mục 6.1): thời gian chạy/ngừng và cảnh báo theo máy. Quyền như dashboard
   * nền tảng; service từ chối thêm mọi tài khoản thương hiệu.
   */
  @Get('machine-uptime')
  @RequirePermissions(REPORT_PLATFORM)
  getMachineUptime(
    @CurrentBrandScope() scope: BrandScope,
    @CurrentMachineScope() machineScope: MachineScope,
    @Query() query: unknown,
  ) {
    return this.reports.getMachineUptime(scope, parseBody(MachineUptimeQuery, query), machineScope);
  }

  /** FR-SLT-47, FR-RPT-15: doanh thu bán gói — chỉ Super Admin (`revenue.manage`). */
  @Get('rental-sales')
  @RequirePermissions(REVENUE_MANAGE)
  getRentalSales(@CurrentBrandScope() scope: BrandScope, @Query() query: unknown) {
    return this.reports.getRentalSales(scope, parseBody(RentalSalesQuery, query));
  }
}
