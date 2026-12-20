import { Alert, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { errorMessage } from '@/shared/api';
import { formatDateTime, formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';
import { type SlotReconciliation, useSlotReconciliation } from '../api';

const { Text } = Typography;

const PRESENCE = {
  PRESENT: { color: 'green', key: 'ui.mqttBottlePresent' },
  ABSENT: { color: 'red', key: 'ui.mqttBottleAbsent' },
  UNKNOWN: { color: 'default', key: 'ui.mqttBottleUnknown' },
} as const;

const RESULT = {
  MATCH: { color: 'green', key: 'ui.slotReconciliationMatch' },
  MISMATCH: { color: 'red', key: 'ui.slotReconciliationMismatch' },
  UNKNOWN: { color: 'default', key: 'ui.slotReconciliationUnknown' },
} as const;

/**
 * Đối chiếu bình theo slot (FR-IOT-16, ADR-0062 mục 3): chai hệ thống ghi đặt cạnh công tắc bình máy báo,
 * kèm số lượt và số ml đã xịt của chai đang lắp. Mọi phán định do máy chủ làm (FE5).
 */
export function SlotReconciliationCard({ machineId }: { machineId: string }) {
  const { t } = useI18n();
  const { data = [], isLoading, error } = useSlotReconciliation(machineId);

  const sprays = (count: number, ml: number) =>
    t('ui.slotReconciliationSprays', {
      count: formatNumber(count),
      ml: formatNumber(ml, 2),
    });

  const columns: ColumnsType<SlotReconciliation> = [
    { title: t('ui.slot'), key: 'slot', width: 70, render: (_, r) => `#${r.slotNumber}` },
    {
      title: t('ui.slotReconciliationSystem'),
      key: 'system',
      render: (_, r) =>
        r.bottle ? (
          <Space direction="vertical" size={0}>
            <Text>{r.bottle.identifier}</Text>
            {r.bottle.productName && <Text type="secondary">{r.bottle.productName}</Text>}
          </Space>
        ) : (
          <Text type="secondary">{t('ui.slotReconciliationNoBottle')}</Text>
        ),
    },
    {
      title: t('ui.slotReconciliationReported'),
      key: 'reported',
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Tag color={PRESENCE[r.reportedPresence].color}>
            {t(PRESENCE[r.reportedPresence].key)}
          </Tag>
          {r.reportedAt && <Text type="secondary">{formatDateTime(r.reportedAt)}</Text>}
        </Space>
      ),
    },
    {
      title: t('ui.slotReconciliationResult'),
      key: 'result',
      render: (_, r) => <Tag color={RESULT[r.result].color}>{t(RESULT[r.result].key)}</Tag>,
    },
    {
      title: t('ui.slotReconciliationCustomer'),
      key: 'customer',
      align: 'right',
      render: (_, r) => sprays(r.customerDispenseCount, r.customerDispensedMl),
    },
    {
      title: t('ui.slotReconciliationTest'),
      key: 'test',
      align: 'right',
      render: (_, r) => sprays(r.testDispenseCount, r.testDispensedMl),
    },
    {
      title: t('ui.slotReconciliationRemaining'),
      key: 'remaining',
      align: 'right',
      render: (_, r) => (r.remainingMl === null ? '—' : `${formatNumber(r.remainingMl, 2)} ml`),
    },
  ];

  return (
    <PageCard title={t('ui.slotReconciliationTitle')} lead={t('ui.slotReconciliationLead')}>
      {error && <Alert type="error" showIcon message={errorMessage(error, t)} />}
      <Table
        rowKey="slotId"
        size="small"
        loading={isLoading}
        columns={columns}
        dataSource={data}
        pagination={false}
        scroll={{ x: 860 }}
        locale={{ emptyText: t('ui.slotReconciliationEmpty') }}
      />
    </PageCard>
  );
}
