import type { components } from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';
import { useReauth } from '@/shared/auth';

export type RentalRelocation = components['schemas']['RentalRelocation'];
export type RentalRelocationDetail = components['schemas']['RentalRelocationDetail'];
export type RentalRelocationStatus = components['schemas']['RentalRelocationStatus'];
export type RentalRelocationChoice = components['schemas']['RentalRelocationChoice'];
export type MachineDecommission = components['schemas']['MachineDecommission'];

export interface RelocationSearch {
  readonly page: number;
  readonly pageSize: number;
  readonly status?: RentalRelocationStatus;
  readonly slotRentalId?: string;
}

/** FR-SLT-60: Brand Admin chỉ nhận bản ghi của thương hiệu mình (máy chủ lọc). */
export function useRentalRelocations(search: RelocationSearch, enabled = true) {
  return useQuery({
    queryKey: ['rental-relocations', search],
    queryFn: () => unwrap(api.GET('/rental-relocations', { params: { query: search } })),
    enabled,
  });
}

export function useRentalRelocation(id: string) {
  return useQuery({
    queryKey: ['rental-relocations', 'detail', id],
    queryFn: () => unwrap(api.GET('/rental-relocations/{id}', { params: { path: { id } } })),
  });
}

function useInvalidateRelocations() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ['rental-relocations', 'slot-rentals', 'rental-invoice', 'my-slots']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

/** FR-SLT-60: thương hiệu chọn chuyển slot hoặc hoàn tiền. */
export function useChooseRelocation() {
  const invalidate = useInvalidateRelocations();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RentalRelocationChoice }) =>
      unwrap(api.POST('/rental-relocations/{id}/choose', { params: { path: { id } }, body })),
    onSettled: invalidate,
  });
}

/** FR-SLT-61: ghi mã giao dịch hoàn tiền — cần xác thực lại. */
export function useRefundRelocation() {
  const requestReauth = useReauth();
  const invalidate = useInvalidateRelocations();
  return useMutation({
    mutationFn: async (input: { id: string; refundReference: string }) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/rental-relocations/{id}/refund', {
          params: { path: { id: input.id }, header: { 'X-Reauth-Token': reauthToken } },
          body: { refundReference: input.refundReference },
        }),
      );
    },
    onSuccess: invalidate,
  });
}

/** FR-SLT-59: lần ngừng bán chưa kết thúc của máy, để hiện số ngày bù trước khi báo gỡ. */
export function useOngoingOutage(machineId: string) {
  return useQuery({
    queryKey: ['machine-outages', 'ongoing', machineId],
    queryFn: async () => {
      const { items } = await unwrap(
        api.GET('/machine-outages', {
          params: { query: { page: 1, pageSize: 20, status: 'PENDING', machineId } },
        }),
      );
      const ongoing = items.find((o) => o.endedAt === null);
      if (!ongoing) return null;
      return unwrap(api.GET('/machine-outages/{id}', { params: { path: { id: ongoing.id } } }));
    },
  });
}

/** FR-SLT-59: báo gỡ máy — không hủy được, cần xác thực lại. */
export function useDecommissionMachine() {
  const requestReauth = useReauth();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateRelocations();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: MachineDecommission }) => {
      const reauthToken = await requestReauth();
      return unwrap(
        api.POST('/machines/{id}/decommission', {
          params: { path: { id }, header: { 'X-Reauth-Token': reauthToken } },
          body,
        }),
      );
    },
    onSuccess: () => {
      invalidate();
      for (const key of ['machine', 'machines', 'machine-outages']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}
