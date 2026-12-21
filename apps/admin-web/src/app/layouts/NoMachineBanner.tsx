import { useQuery } from '@tanstack/react-query';
import { Alert } from 'antd';
import { api, unwrap } from '@/shared/api';
import { useAuth } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';

/**
 * Nhân viên vận hành, nhân viên kho chỉ thấy máy mình phụ trách (ADR-0070, FR-AUTH-12). Chưa được giao máy nào thì
 * mọi trang máy, bảo trì, cảnh báo, kho đều rỗng — banner nói rõ lý do thay vì để bảng trống không lời giải thích.
 */
export function NoMachineBanner() {
  const { t } = useI18n();
  const { user } = useAuth();
  const isStaff =
    !!user &&
    !user.roles.includes('PLATFORM_SUPER_ADMIN') &&
    user.roles.some((r) => r === 'OPERATIONS_STAFF' || r === 'INVENTORY_STAFF') &&
    user.permissions.includes('machine.view');
  const assigned = useQuery({
    queryKey: ['machines', 'assigned-count'],
    enabled: isStaff,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await unwrap(
        api.GET('/machines', { params: { query: { page: 1, pageSize: 1 } } }),
      );
      return (res as unknown as { meta: { total: number } }).meta.total;
    },
  });
  if (!isStaff || assigned.data !== 0) return null;
  return (
    <Alert
      type="info"
      showIcon
      className="admin-notice"
      role="status"
      title={t('ui.noAssignedMachine')}
    />
  );
}
