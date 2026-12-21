import type { components } from '@scentstation/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';

const LIVE_OPTIONS = {
  refetchInterval: SPEC_CONSTRAINTS.ORDER_MONITOR_POLL_SEC * 1000,
  refetchIntervalInBackground: false,
} as const;

export type Order = components['schemas']['Order'];
export type OrderStatus = components['schemas']['OrderStatus'];
export type OrderStatusHistoryEntry = components['schemas']['OrderStatusHistoryEntry'];
export type OrderTrace = components['schemas']['OrderTrace'];

export interface OrderSearch {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: OrderStatus;
  readonly paymentReference?: string;
  readonly from?: string;
  readonly to?: string;
}

/**
 * Tra cứu đơn (FR-ORD-22). Brand Admin chỉ nhận đơn BRAND của slot mình, trong kỳ hạn hóa đơn —
 * máy chủ lọc, màn hình không lọc thêm (FE5).
 */
export function useOrders(search: OrderSearch) {
  return useQuery({
    ...LIVE_OPTIONS,
    queryKey: ['orders', search],
    queryFn: () => unwrap(api.GET('/orders', { params: { query: search } })),
  });
}

/** Một đơn theo id — mở từ thông báo khi đơn không nằm trong trang danh sách đang xem. */
export function useOrder(id: string | null) {
  return useQuery({
    ...LIVE_OPTIONS,
    queryKey: ['orders', id],
    queryFn: () => unwrap(api.GET('/orders/{id}', { params: { path: { id: id! } } })),
    enabled: id !== null,
  });
}

/** Đơn đã trả tiền mà lượt xịt thất bại hoặc không xác định, cũ nhất trước (FR-ORD-19). */
export function useManualReviewOrders(page: number, enabled: boolean) {
  return useQuery({
    ...LIVE_OPTIONS,
    queryKey: ['orders', 'manual-review', page],
    queryFn: () =>
      unwrap(api.GET('/orders/manual-review', { params: { query: { page, pageSize: 20 } } })),
    enabled,
  });
}

/** Lịch sử chuyển trạng thái kèm lý do (FR-ORD-18). */
export function useOrderHistory(orderId: string | undefined) {
  return useQuery({
    ...LIVE_OPTIONS,
    queryKey: ['orders', orderId, 'history'],
    queryFn: () => unwrap(api.GET('/orders/{id}/history', { params: { path: { id: orderId! } } })),
    enabled: Boolean(orderId),
  });
}

/** Truy vết đầu-cuối một đơn (FR-AUD-11) — chỉ người có `audit.read`. */
export function useOrderTrace(orderId: string | undefined) {
  return useQuery({
    ...LIVE_OPTIONS,
    queryKey: ['orders', orderId, 'trace'],
    queryFn: () =>
      unwrap(
        api.GET('/audit-logs/order-trace/{orderId}', { params: { path: { orderId: orderId! } } }),
      ),
    enabled: Boolean(orderId),
    retry: false,
  });
}

/**
 * Lệnh xịt của đơn kèm kết quả từ thiết bị (FR-DSP-16, FR-DSP-20). Đơn chưa từng được ghi lệnh thì
 * máy chủ trả NOT_FOUND — không thử lại.
 */
export function useOrderDispenseCommand(orderId: string | undefined) {
  return useQuery({
    ...LIVE_OPTIONS,
    queryKey: ['orders', orderId, 'dispense-command'],
    queryFn: () =>
      unwrap(api.GET('/orders/{id}/dispense-command', { params: { path: { id: orderId! } } })),
    enabled: Boolean(orderId),
    retry: false,
  });
}
