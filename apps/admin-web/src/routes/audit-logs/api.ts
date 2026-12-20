import type { components } from '@scentstation/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/shared/api';

export type AuditLogEntry = components['schemas']['AuditLogEntry'];

export function useAuditLogs(query?: {
  page?: number;
  pageSize?: number;
  from?: string;
  to?: string;
  actorId?: string;
  action?: string;
  targetType?: string;
}) {
  return useQuery({
    queryKey: ['audit-logs', query],
    queryFn: () =>
      unwrap(
        api.GET('/audit-logs', {
          params: { query },
        }),
      ),
  });
}

/**
 * Tài khoản để lọc nhật ký theo người làm (ADR-0066 mục 8) — chọn tên thay vì gõ mã. Trang chỉ dành
 * cho Super Admin nên đọc được danh sách tài khoản.
 */
export function useAuditActorOptions() {
  return useQuery({
    queryKey: ['users', 'audit-actors'],
    staleTime: 5 * 60 * 1000,
    queryFn: () => unwrap(api.GET('/users', { params: { query: { page: 1, pageSize: 200 } } })),
    select: (data) => data.items.map((u) => ({ value: u.id, label: `${u.fullName} — ${u.email}` })),
  });
}
