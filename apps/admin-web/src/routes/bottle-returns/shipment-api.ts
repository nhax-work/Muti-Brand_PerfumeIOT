import type { components } from '@scentstation/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';
import { useReauth } from '@/shared/auth';

export type DamageReport = components['schemas']['BottleReturnDamageReport'];
export type DamageReportCreate = components['schemas']['BottleReturnDamageReportCreate'];

function useInvalidateReturns() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ['bottle-returns', 'bottle-return', 'return-damage-reports']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

/** FR-EXP-29: gửi FormData nguyên trạng để trình duyệt tự đặt Content-Type kèm boundary. */
export function useAddPackingPhoto() {
  const invalidate = useInvalidateReturns();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('file', file);
      return unwrap(
        api.POST('/bottle-returns/{id}/packing-photos', {
          params: { path: { id } },
          body: form as unknown as { file: string },
        }),
      );
    },
    onSuccess: invalidate,
  });
}

/** FR-EXP-30: Brand Admin xác nhận đã nhận hàng. */
export function useReceiveReturn() {
  const invalidate = useInvalidateReturns();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/bottle-returns/{id}/receive', { params: { path: { id } } })),
    onSuccess: invalidate,
  });
}

/** FR-EXP-31: chỉ Super Admin và Brand Admin xem được. */
export function useDamageReports(returnId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['return-damage-reports', returnId],
    queryFn: () =>
      unwrap(
        api.GET('/bottle-returns/{id}/damage-reports', { params: { path: { id: returnId } } }),
      ),
    enabled,
  });
}

export function useCreateDamageReport() {
  const invalidate = useInvalidateReturns();
  return useMutation({
    mutationFn: ({ returnId, body }: { returnId: string; body: DamageReportCreate }) =>
      unwrap(
        api.POST('/bottle-returns/{id}/damage-reports', {
          params: { path: { id: returnId } },
          body,
        }),
      ),
    onSuccess: invalidate,
  });
}

/** FR-EXP-31: duyệt hoặc từ chối — cần xác thực lại. Từ chối bắt buộc có ghi chú. */
export function useDecideDamageReport() {
  const requestReauth = useReauth();
  const invalidate = useInvalidateReturns();
  return useMutation({
    mutationFn: async (input: { id: string; approve: boolean; note: string }) => {
      const reauthToken = await requestReauth();
      const params = {
        path: { id: input.id },
        header: { 'X-Reauth-Token': reauthToken },
      };
      return input.approve
        ? unwrap(
            api.POST('/bottle-return-damage-reports/{id}/approve', {
              params,
              body: input.note ? { note: input.note } : {},
            }),
          )
        : unwrap(
            api.POST('/bottle-return-damage-reports/{id}/reject', {
              params,
              body: { reason: input.note },
            }),
          );
    },
    onSuccess: invalidate,
  });
}
