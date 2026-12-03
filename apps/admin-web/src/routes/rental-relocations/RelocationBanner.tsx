import { Alert, Button } from 'antd';
import { useNavigate } from 'react-router';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { useRentalRelocations } from './api';

/** Nhắc trên hóa đơn khi máy bị gỡ (FR-SLT-59 ÷ 61). Máy chủ lọc theo thương hiệu. */
export function RelocationBanner({ rentalId }: { rentalId: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const relocations = useRentalRelocations({ page: 1, pageSize: 1, slotRentalId: rentalId });
  const latest = relocations.data?.items[0];
  if (!latest) return null;

  const pending = latest.status === 'PENDING';
  const message = pending
    ? t('ui.relocationBannerPending', {
        machine: latest.machineDisplayName,
        respondBy: formatDateTime(latest.respondBy),
      })
    : latest.status !== 'RELOCATED'
      ? t('ui.relocationBannerRefund', { machine: latest.machineDisplayName })
      : latest.resumedAt
        ? t('ui.relocationBannerResumed', {
            machine: latest.machineDisplayName,
            resumedAt: formatDateTime(latest.resumedAt),
          })
        : t('ui.relocationBannerWaiting', { machine: latest.machineDisplayName });

  return (
    <Alert
      type={pending ? 'warning' : 'info'}
      showIcon
      style={{ marginBottom: 16 }}
      message={message}
      action={
        <Button size="small" onClick={() => void navigate(`/rental-relocations?id=${latest.id}`)}>
          {t(pending ? 'ui.relocationChooseNow' : 'ui.payoutDetail')}
        </Button>
      }
    />
  );
}
