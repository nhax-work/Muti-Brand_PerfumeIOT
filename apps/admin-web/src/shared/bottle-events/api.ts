import type { components } from '@scentstation/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type SlotBottleEvent = components['schemas']['SlotBottleEvent'];
export type SlotBottleEventKind = components['schemas']['SlotBottleEventKind'];

/** Nguồn nhật ký: toàn máy (nhân sự nền tảng) hoặc một hóa đơn thuê (thương hiệu và nhân sự). */
export type BottleEventSource = { readonly kind: 'machine' | 'rental'; readonly id: string };

/** FR-MCH-23 (ADR-0066 mục 3, 6): nhật ký rút, cắm lại, mở khóa và đóng phiếu nạp, mới nhất trước. */
export function useBottleEvents(source: BottleEventSource, page: number, pageSize = 10) {
  return useQuery({
    queryKey: ['bottle-events', source.kind, source.id, page, pageSize],
    queryFn: () => {
      const params = { params: { path: { id: source.id }, query: { page, pageSize } } };
      return source.kind === 'machine'
        ? unwrap(api.GET('/machines/{id}/bottle-events', params))
        : unwrap(api.GET('/slot-rentals/{id}/bottle-events', params));
    },
  });
}
