import type { components } from '@scentstation/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type RevenueBreakdownRow = components['schemas']['RevenueBreakdownRow'];
export type RevenueOrder = components['schemas']['RevenueOrder'];

export interface RevenueFilter {
  readonly from?: string;
  readonly to?: string;
  readonly machineId?: string;
}

export interface RevenueOrdersFilter extends RevenueFilter {
  readonly page: number;
  readonly pageSize: number;
  readonly revenueOwner?: 'BRAND' | 'PLATFORM';
}

/**
 * FR-REV-04: tổng doanh thu BRAND và PLATFORM kèm chi tiết theo ngày, thương hiệu, máy, sản phẩm — chỉ
 * Super Admin. Bỏ trống khoảng = tháng hiện tại.
 */
export function useRevenueSplit(filter: RevenueFilter) {
  return useQuery({
    queryKey: ['revenue-split', filter],
    queryFn: () => unwrap(api.GET('/revenue/split', { params: { query: filter } })),
  });
}

/** Từng đơn được tính, cùng tập với `useRevenueSplit`, mới trước. */
export function useRevenueOrders(filter: RevenueOrdersFilter, enabled: boolean) {
  return useQuery({
    queryKey: ['revenue-orders', filter],
    queryFn: () => unwrap(api.GET('/revenue/orders', { params: { query: filter } })),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** Danh sách máy cho bộ lọc (Super Admin có `machine.manage`). */
export function useMachineOptions() {
  return useQuery({
    queryKey: ['machines', 'options'],
    queryFn: () => unwrap(api.GET('/machines', { params: { query: { page: 1, pageSize: 200 } } })),
  });
}
