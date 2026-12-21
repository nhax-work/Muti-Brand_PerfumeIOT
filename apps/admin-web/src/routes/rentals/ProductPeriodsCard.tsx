import { Empty, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { formatDateTime, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';
import { useSlotProductPeriods, type SlotProductPeriod } from './api';

/**
 * Lịch sử sản phẩm của hóa đơn (FR-SLT-63, ADR-0062 mục 5): mỗi dòng là một giai đoạn bán một sản phẩm
 * trên một slot, kèm số lượt xịt và doanh thu của đúng sản phẩm đó.
 */
export function ProductPeriodsCard({ rentalId }: { rentalId: string }) {
  const { t } = useI18n();
  return (
    <PageCard title={t('ui.productPeriodsTitle')} lead={t('ui.productPeriodsLead')}>
      <ProductPeriodsTable rentalId={rentalId} />
    </PageCard>
  );
}

/** Bảng giai đoạn của một hóa đơn; tổng quan theo thương hiệu cũng dùng (FR-RPT-16 AC5). */
export function ProductPeriodsTable({ rentalId }: { rentalId: string }) {
  const { t } = useI18n();
  const { data = [], isLoading } = useSlotProductPeriods(rentalId);

  const columns: ColumnsType<SlotProductPeriod> = [
    { title: t('ui.mySlotsProduct'), dataIndex: 'productName', key: 'product' },
    {
      title: t('ui.machine'),
      dataIndex: 'machineDisplayName',
      key: 'machine',
    },
    {
      title: t('ui.slot'),
      key: 'slot',
      align: 'center',
      width: 72,
      render: (_, p) => `#${p.slotNumber}`,
    },
    {
      title: t('ui.productPeriodFrom'),
      dataIndex: 'startedAt',
      key: 'from',
      render: (v: string) => formatDateTime(v),
    },
    {
      title: t('ui.productPeriodTo'),
      dataIndex: 'endedAt',
      key: 'to',
      render: (v: string | null) => (v ? formatDateTime(v) : '—'),
    },
    {
      title: t('ui.pricingStatus'),
      key: 'status',
      render: (_, p) =>
        p.endedAt ? (
          <Tag>{t('ui.productPeriodEnded')}</Tag>
        ) : (
          <Tag color="green">{t('ui.productPeriodSelling')}</Tag>
        ),
    },
    {
      title: t('ui.productPeriodSprays'),
      dataIndex: 'dispenseCount',
      key: 'sprays',
      align: 'right',
    },
    {
      title: t('ui.productPeriodRevenue'),
      dataIndex: 'revenue',
      key: 'revenue',
      align: 'right',
      render: (v: string) => formatVnd(v),
    },
  ];

  return (
    <Table
      rowKey="id"
      size="small"
      loading={isLoading}
      columns={columns}
      dataSource={data}
      pagination={false}
      scroll={{ x: 820 }}
      locale={{ emptyText: <Empty description={t('ui.productPeriodsEmpty')} /> }}
    />
  );
}
