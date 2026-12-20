import type { components } from '@scentstation/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type ProductRankingItem = components['schemas']['ProductRankingItem'];
export type RentalSalesReport = components['schemas']['RentalSalesReport'];
export type RentalSalesGroupBy = RentalSalesReport['groupBy'];
export type MachineUptimeReport = components['schemas']['MachineUptimeReport'];
export type MachineUptimeItem = components['schemas']['MachineUptimeItem'];
export type BrandOverviewItem = components['schemas']['BrandOverviewItem'];
export type BrandOverviewSlot = components['schemas']['BrandOverviewSlot'];

export interface ReportPeriod {
  readonly from?: string;
  readonly to?: string;
}

export interface RankingFilter extends ReportPeriod {
  readonly machineId?: string;
  readonly locationId?: string;
}

export interface RentalSalesFilter extends ReportPeriod {
  readonly groupBy: RentalSalesGroupBy;
  readonly machineId?: string;
  readonly locationId?: string;
}

/** FR-RPT-06: Brand Admin chỉ nhận sản phẩm của thương hiệu mình (máy chủ lọc). */
export function useProductRanking(filter: RankingFilter) {
  return useQuery({
    queryKey: ['product-ranking', filter],
    queryFn: () => unwrap(api.GET('/reports/product-ranking', { params: { query: filter } })),
  });
}

/** FR-RPT-16: tài khoản nền tảng nhận mọi thương hiệu, Brand Admin chỉ thương hiệu mình (máy chủ lọc). */
export function useBrandOverview(period: ReportPeriod) {
  return useQuery({
    queryKey: ['brand-overview', period],
    queryFn: () => unwrap(api.GET('/reports/brand-overview', { params: { query: period } })),
  });
}

/** FR-RPT-16 AC5: từng slot của một thương hiệu, chỉ gọi khi mở dòng thương hiệu đó. */
export function useBrandOverviewSlots(brandId: string, period: ReportPeriod, enabled = true) {
  return useQuery({
    queryKey: ['brand-overview', brandId, 'slots', period],
    enabled: enabled && brandId !== '',
    queryFn: () =>
      unwrap(
        api.GET('/reports/brand-overview/{brandId}/slots', {
          params: { path: { brandId }, query: period },
        }),
      ),
  });
}

/** FR-SLT-47: chỉ Super Admin. Bỏ trống khoảng = tháng hiện tại (máy chủ quyết). */
export function useRentalSales(filter: RentalSalesFilter, enabled: boolean) {
  return useQuery({
    queryKey: ['rental-sales', filter],
    queryFn: () => unwrap(api.GET('/reports/rental-sales', { params: { query: filter } })),
    enabled,
  });
}

export interface MachineUptimeFilter extends ReportPeriod {
  readonly locationId?: string;
}

/** FR-RPT-13: chỉ tài khoản nền tảng. Bỏ trống khoảng = 30 ngày gần nhất (máy chủ quyết). */
export function useMachineUptime(filter: MachineUptimeFilter, enabled: boolean) {
  return useQuery({
    queryKey: ['machine-uptime', filter],
    queryFn: () => unwrap(api.GET('/reports/machine-uptime', { params: { query: filter } })),
    enabled,
  });
}

/** Máy và địa điểm cho bộ lọc của tài khoản nền tảng; Brand Admin không gọi. */
export function useMachineOptions(enabled: boolean) {
  return useQuery({
    queryKey: ['machines', 'options'],
    queryFn: () => unwrap(api.GET('/machines', { params: { query: { page: 1, pageSize: 200 } } })),
    enabled,
  });
}

export function useLocationOptions(enabled: boolean) {
  return useQuery({
    queryKey: ['locations', 'options'],
    queryFn: () => unwrap(api.GET('/locations', { params: { query: { page: 1, pageSize: 200 } } })),
    enabled,
  });
}
