import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

/** Các giai đoạn hóa đơn thuê slot được coi là đang thuê / có thể nhập hàng (khớp FR-RFQ-01 AC3). */
export const RENTED_SLOT_STAGES = ['AWAITING_STOCK', 'ACTIVE', 'EXPIRING', 'GRACE'] as const;

/** Đã từng thuê: hóa đơn hết hạn hay thanh lý vẫn còn lô, chai và phiếu trả hàng để xem lại. */
const PAST_RENTAL_STAGES = ['LIQUIDATED', 'ENDED'] as const;

/**
 * Kiểm tra thương hiệu hiện tại đã thuê slot nào còn hiệu lực chưa.
 * Dùng chung `queryKey` với `useMyRentals` ở trang Yêu cầu bổ sung để dùng lại cache.
 * Nếu truy vấn lỗi (`isError`), `needsSlot` trả `false` để không chặn nhầm khi mạng/máy chủ gặp sự cố.
 * `needsSlot` chỉ đúng với thương hiệu chưa từng thuê: hóa đơn đã kết thúc vẫn cần xem lại kho và trả hàng.
 */
export function useBrandHasRentedSlot(enabled: boolean) {
  const query = useQuery({
    queryKey: ['slot-rentals', { page: 1, pageSize: 100 }],
    queryFn: () =>
      unwrap(api.GET('/slot-rentals', { params: { query: { page: 1, pageSize: 100 } } })),
    enabled,
  });
  const items = query.data?.items ?? [];
  const inStages = (stages: readonly string[]) =>
    items.some((r) => r.stage !== undefined && stages.includes(r.stage));
  const hasSlot = inStages(RENTED_SLOT_STAGES);
  const hadSlot = hasSlot || inStages(PAST_RENTAL_STAGES);
  return {
    isLoading: enabled && query.isLoading,
    isError: query.isError,
    hasSlot,
    needsSlot:
      enabled && !query.isLoading && !query.isError && query.data !== undefined && !hadSlot,
  };
}
