import type { components } from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type BrandComplaint = components['schemas']['BrandComplaint'];
export type BrandComplaintDetail = components['schemas']['BrandComplaintDetail'];
export type BrandComplaintStatus = components['schemas']['BrandComplaintStatus'];
export type BrandComplaintCategory = components['schemas']['BrandComplaintCategory'];
export type BrandComplaintCreate = components['schemas']['BrandComplaintCreate'];

export const COMPLAINT_CATEGORIES: readonly BrandComplaintCategory[] = [
  'SLOT_RENTAL',
  'MACHINE',
  'INVENTORY',
  'ORDER',
  'PAYOUT',
  'ACCOUNT',
  'OTHER',
];

export interface ComplaintSearch {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: BrandComplaintStatus;
  readonly category?: BrandComplaintCategory;
  /** Chỉ tài khoản nền tảng — máy chủ bỏ qua với Brand Admin. */
  readonly brandId?: string;
}

const KEY = ['brand-complaints'] as const;

/** FR-BND-14: phiếu có tin mới nhất trước. Brand Admin chỉ nhận phiếu của thương hiệu mình (máy chủ lọc). */
export function useBrandComplaints(search: ComplaintSearch, enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'list', search],
    enabled,
    queryFn: () => unwrap(api.GET('/brand-complaints', { params: { query: search } })),
  });
}

export function useBrandComplaint(id: string | null) {
  return useQuery({
    queryKey: [...KEY, 'detail', id],
    enabled: id !== null,
    queryFn: () =>
      unwrap(api.GET('/brand-complaints/{id}', { params: { path: { id: id ?? '' } } })),
  });
}

/** Sau mỗi thao tác: đặt sẵn chi tiết vừa nhận và làm mới danh sách (trạng thái, thứ tự đổi). */
function useOnChanged() {
  const queryClient = useQueryClient();
  return (detail: BrandComplaintDetail) => {
    queryClient.setQueryData([...KEY, 'detail', detail.id], detail);
    void queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] });
  };
}

/** FR-BND-12: Brand Admin mở phiếu. */
export function useCreateBrandComplaint() {
  const onChanged = useOnChanged();
  return useMutation({
    mutationFn: (body: BrandComplaintCreate) => unwrap(api.POST('/brand-complaints', { body })),
    onSuccess: onChanged,
  });
}

/** FR-BND-13: nhắn thêm — thương hiệu đưa phiếu về OPEN, nền tảng đưa sang ANSWERED. */
export function useReplyBrandComplaint() {
  const onChanged = useOnChanged();
  return useMutation({
    mutationFn: (input: { id: string; body: string }) =>
      unwrap(
        api.POST('/brand-complaints/{id}/messages', {
          params: { path: { id: input.id } },
          body: { body: input.body },
        }),
      ),
    onSuccess: onChanged,
  });
}

/** FR-BND-13: đóng phiếu — không mở lại được. */
export function useCloseBrandComplaint() {
  const onChanged = useOnChanged();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/brand-complaints/{id}/close', { params: { path: { id } } })),
    onSuccess: onChanged,
  });
}
