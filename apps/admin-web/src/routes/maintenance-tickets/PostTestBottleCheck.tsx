import { Alert, Space, Tag, Typography } from 'antd';
import { useEffect } from 'react';
import { useSlotReconciliation } from '@/routes/machines/api';
import { useI18n } from '@/shared/i18n';

const PRESENCE = {
  PRESENT: { color: 'green', key: 'ui.mqttBottlePresent' },
  ABSENT: { color: 'red', key: 'ui.mqttBottleAbsent' },
  UNKNOWN: { color: 'default', key: 'ui.mqttBottleUnknown' },
} as const;

/**
 * FR-MNT-21 (ADR-0065 mục 4): trước khi đạt kiểm tra sau bảo trì, mọi slot đang có chai phải được công tắc
 * thấy bình như lúc đóng phiếu nạp. Bảng chỉ để người sửa biết còn thiếu bình ở đâu; máy chủ mới là nơi
 * quyết định (FE5). `UNKNOWN` (chưa đấu công tắc, máy mất kết nối) không chặn, giống FR-INV-43.
 */
export function PostTestBottleCheck({
  machineId,
  onMissingChange,
}: {
  machineId: string;
  onMissingChange: (missingSlots: readonly number[]) => void;
}) {
  const { t } = useI18n();
  const { data = [], isLoading } = useSlotReconciliation(machineId);
  const withBottle = data.filter((s) => s.systemHasBottle);
  const missing = withBottle
    .filter((s) => s.reportedPresence === 'ABSENT')
    .map((s) => s.slotNumber);
  const missingKey = missing.join(',');

  useEffect(() => {
    onMissingChange(missingKey ? missingKey.split(',').map(Number) : []);
  }, [missingKey, onMissingChange]);

  if (isLoading || withBottle.length === 0) return null;
  return (
    <Space orientation="vertical" size={8} style={{ width: '100%', marginBottom: 16 }}>
      <Typography.Text strong>{t('ui.postTestBottleSwitches')}</Typography.Text>
      <Space wrap size={[6, 6]}>
        {withBottle.map((s) => (
          <Tag key={s.slotId} color={PRESENCE[s.reportedPresence].color}>
            {`#${s.slotNumber} · ${t(PRESENCE[s.reportedPresence].key)}`}
          </Tag>
        ))}
      </Space>
      {missing.length > 0 ? (
        <Alert
          type="error"
          showIcon
          message={t('mnt.bottlesMissingAtPass', {
            slots: missing.map((n) => `#${n}`).join(', '),
          })}
        />
      ) : (
        <Typography.Text type="secondary">{t('ui.postTestBottleSwitchesHint')}</Typography.Text>
      )}
    </Space>
  );
}
