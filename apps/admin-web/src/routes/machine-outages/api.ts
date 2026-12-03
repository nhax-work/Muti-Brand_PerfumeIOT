import type { components } from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';
import { useReauth } from '@/shared/auth';

export type MachineOutage = components['schemas']['MachineOutage'];
export type MachineOutageDetail = components['schemas']['MachineOutageDetail'];
export type MachineOutageStatus = components['schemas']['MachineOutageStatus'];

export interface OutageSearch {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: MachineOutageStatus;
}

/** FR-SLT-57: các lần máy ngừng bán hệ thống tự ghi. */
export function useMachineOutages(search: OutageSearch) {
  return useQuery({
    queryKey: ['machine-outages', search],
    queryFn: () => unwrap(api.GET('/machine-outages', { params: { query: search } })),
  });
}

export function useMachineOutage(id: string | null) {
  return useQuery({
    queryKey: ['machine-outages', 'detail', id],
    queryFn: () => unwrap(api.GET('/machine-outages/{id}', { params: { path: { id: id! } } })),
    enabled: id !== null,
  });
}

function useInvalidateOutages() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: ['machine-outages'] });
}

/** FR-SLT-58: đồng ý cộng ngày — cần xác thực lại. */
export function useApproveOutage() {
  const requestReauth = useReauth();
  const invalidate = useInvalidateOutages();
  return useMutation({
    mutationFn: async (input: { id: string; note?: string }) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/machine-outages/{id}/approve', {
          params: { path: { id: input.id }, header: { 'X-Reauth-Token': reauthToken } },
          body: input.note ? { note: input.note } : {},
        }),
      );
    },
    onSuccess: invalidate,
  });
}

/** FR-SLT-58: từ chối kèm lý do. */
export function useRejectOutage() {
  const invalidate = useInvalidateOutages();
  return useMutation({
    mutationFn: (input: { id: string; reason: string }) =>
      unwrap(
        api.POST('/machine-outages/{id}/reject', {
          params: { path: { id: input.id } },
          body: { reason: input.reason },
        }),
      ),
    onSuccess: invalidate,
  });
}
