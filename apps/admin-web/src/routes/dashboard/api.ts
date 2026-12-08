import type { components } from '@scentstation/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type PlatformDashboard = components['schemas']['PlatformDashboard'] & {
  readonly machineBreakdown?: Array<{
    readonly machineId: string;
    readonly serialNumber: string;
    readonly displayName: string;
    readonly locationName: string;
    readonly connectionStatus: string;
    readonly operatingMode: string;
    readonly totalPaidOrders: number;
    readonly successCount: number;
    readonly forfeitedCount: number;
    readonly failureCount: number;
    readonly successRate: number;
    readonly forfeitedRate: number;
    readonly failureRate: number;
    readonly forfeitedAlert: boolean;
  }>;
};

export type TimeSeriesPoint = components['schemas']['TimeSeriesPoint'];

/** `enabled = false` với vai trò không có report.platform — tránh gọi API chắc chắn trả 403. */
export function usePlatformDashboard(from?: string, to?: string, enabled = true) {
  return useQuery({
    queryKey: ['platform-dashboard', { from, to }],
    enabled,
    queryFn: () =>
      unwrap(
        api.GET('/reports/platform-dashboard', {
          params: { query: { from, to } },
        }),
      ) as Promise<PlatformDashboard>,
  });
}

/** Hóa đơn ở các giai đoạn này không còn giữ slot nào cho thương hiệu. */
const CLOSED_STAGES = new Set(['ENDED', 'CANCELLED']);

/**
 * Thương hiệu đã có slot đang thuê (kể cả đang chờ thanh toán / chờ lắp chai) hay chưa — để
 * Tổng quan mời thuê slot đầu tiên. `undefined` khi chưa tải xong hoặc không bật.
 */
export function useBrandHasSlot(enabled = true) {
  const query = useQuery({
    queryKey: ['slot-rentals', { purpose: 'dashboard-has-slot' }],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/slot-rentals', { params: { query: { page: 1, pageSize: 200 } } })),
  });
  const hasSlot = query.data
    ? query.data.items.some((rental) => !CLOSED_STAGES.has(rental.stage ?? ''))
    : undefined;
  return { hasSlot, isLoading: query.isLoading };
}

export function useOrdersTimeseries(
  from?: string,
  to?: string,
  granularity: 'DAY' | 'WEEK' | 'MONTH' = 'DAY',
  enabled = true,
) {
  return useQuery({
    queryKey: ['orders-timeseries', { from, to, granularity }],
    enabled,
    queryFn: () =>
      unwrap(
        api.GET('/reports/orders-timeseries', {
          params: { query: { from, to, granularity } },
        }),
      ),
  });
}
