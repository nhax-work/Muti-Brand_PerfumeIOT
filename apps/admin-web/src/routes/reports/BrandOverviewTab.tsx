import { Alert, Empty, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { type Key, useState } from 'react';
import { ProductPeriodsTable } from '@/routes/rentals/ProductPeriodsCard';
import { RentalTermLabel } from '@/routes/rentals/RentalTermLabel';
import { STAGE_TAGS } from '@/routes/rentals/stage-tags';
import { errorMessage } from '@/shared/api';
import { type CsvColumn, ExportCsvButton } from '@/shared/csv';
import { formatDate, formatNumber, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';
import {
  type BrandOverviewItem,
  type BrandOverviewSlot,
  type ReportPeriod,
  useBrandOverview,
  useBrandOverviewSlots,
} from './api';
import { type Range, RangeFilter } from './RangeFilter';

const { Text } = Typography;

/** Số khác 0 thì tô màu để người xem thấy ngay việc cần xử lý. */
function Count({ value, type }: { value: number; type: 'danger' | 'warning' }) {
  return value > 0 ? <Text type={type}>{value}</Text> : <Text type="secondary">0</Text>;
}

/**
 * Tổng quan theo thương hiệu (FR-RPT-16, ADR-0062 mục 6). Tài khoản nền tảng thấy mọi thương hiệu, Brand Admin
 * chỉ thấy dòng của mình và dòng đó mở sẵn. Mở một dòng thấy từng slot, mở một slot thấy lịch sử sản phẩm
 * (FR-SLT-63). Mọi con số do máy chủ tính (FE5).
 */
export function BrandOverviewTab({ isPlatform }: { isPlatform: boolean }) {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>();
  const period: ReportPeriod = { from: range?.[0], to: range?.[1] };
  const overview = useBrandOverview(period);
  const rows = overview.data ?? [];
  const [expanded, setExpanded] = useState<readonly Key[]>();
  const expandedKeys = expanded ?? (isPlatform ? [] : rows.map((r) => r.brandId));

  const columns: ColumnsType<BrandOverviewItem> = [
    { title: t('ui.brandOverviewBrand'), dataIndex: 'brandName', key: 'brand' },
    {
      title: t('ui.brandOverviewRented'),
      dataIndex: 'rentedSlotCount',
      key: 'rented',
      align: 'right',
    },
    {
      title: t('ui.brandOverviewMachines'),
      key: 'machines',
      render: (_, r) => (r.machines.length ? r.machines.map((m) => m.displayName).join(', ') : '—'),
    },
    {
      title: t('ui.brandOverviewNextExpiry'),
      key: 'nextExpiry',
      render: (_, r) =>
        r.nextExpiry ? (
          <Space direction="vertical" size={0}>
            <Text>{formatDate(r.nextExpiry.endsAt)}</Text>
            <Text type="secondary">{r.nextExpiry.invoiceNumber}</Text>
          </Space>
        ) : (
          '—'
        ),
    },
    {
      title: t('ui.brandOverviewOverdue'),
      key: 'overdue',
      align: 'right',
      render: (_, r) => <Count value={r.overdueRentalCount} type="danger" />,
    },
    {
      title: t('ui.brandOverviewGraceFee'),
      key: 'graceFee',
      align: 'right',
      render: (_, r) =>
        Number(r.outstandingGraceFee) > 0 ? (
          <Text type="danger">{formatVnd(r.outstandingGraceFee)}</Text>
        ) : (
          <Text type="secondary">{formatVnd(r.outstandingGraceFee)}</Text>
        ),
    },
    {
      title: t('ui.brandOverviewLowStock'),
      key: 'lowStock',
      align: 'right',
      render: (_, r) => <Count value={r.lowStockSlotCount} type="warning" />,
    },
    { title: t('ui.brandOverviewOrders'), dataIndex: 'orderCount', key: 'orders', align: 'right' },
    {
      title: t('ui.brandOverviewRevenue'),
      key: 'revenue',
      align: 'right',
      render: (_, r) => formatVnd(r.revenue),
    },
  ];

  const csvColumns: CsvColumn<BrandOverviewItem>[] = [
    { header: t('ui.brandOverviewBrand'), value: (r) => r.brandName },
    { header: t('ui.brandOverviewRented'), value: (r) => r.rentedSlotCount },
    {
      header: t('ui.brandOverviewMachines'),
      value: (r) => r.machines.map((m) => m.displayName).join(', '),
    },
    {
      header: t('ui.brandOverviewNextExpiry'),
      value: (r) =>
        r.nextExpiry ? `${formatDate(r.nextExpiry.endsAt)} ${r.nextExpiry.invoiceNumber}` : null,
    },
    { header: t('ui.brandOverviewOverdue'), value: (r) => r.overdueRentalCount },
    { header: t('ui.brandOverviewGraceFee'), value: (r) => Number(r.outstandingGraceFee) },
    { header: t('ui.brandOverviewLowStock'), value: (r) => r.lowStockSlotCount },
    { header: t('ui.brandOverviewOrders'), value: (r) => r.orderCount },
    { header: t('ui.brandOverviewRevenue'), value: (r) => Number(r.revenue) },
  ];

  return (
    <PageCard
      lead={t('ui.brandOverviewHint')}
      actions={
        <ExportCsvButton
          fileName={t('ui.brandOverview')}
          columns={csvColumns}
          rows={overview.data}
        />
      }
      filters={<RangeFilter onChange={setRange} />}
    >
      {overview.error && <Alert type="error" showIcon message={errorMessage(overview.error, t)} />}
      <Table
        rowKey="brandId"
        loading={overview.isLoading}
        columns={columns}
        dataSource={rows}
        pagination={false}
        scroll={{ x: 1100 }}
        locale={{ emptyText: t('ui.brandOverviewEmpty') }}
        expandable={{
          expandedRowKeys: [...expandedKeys],
          onExpandedRowsChange: (keys) => setExpanded(keys),
          expandedRowRender: (r) => <BrandSlots brandId={r.brandId} period={period} />,
        }}
      />
    </PageCard>
  );
}

/** FR-RPT-16 AC5: từng slot của một thương hiệu; mở một slot thấy lịch sử sản phẩm của hóa đơn đó. */
function BrandSlots({ brandId, period }: { brandId: string; period: ReportPeriod }) {
  const { t } = useI18n();
  const slots = useBrandOverviewSlots(brandId, period);

  const columns: ColumnsType<BrandOverviewSlot> = [
    {
      title: t('ui.rentalMachineSlot'),
      key: 'slot',
      render: (_, s) => (
        <Space direction="vertical" size={0}>
          <Text>{`${s.machineDisplayName} · #${s.slotNumber}`}</Text>
          <Text type="secondary">{s.locationName}</Text>
        </Space>
      ),
    },
    {
      title: t('ui.mySlotsProduct'),
      key: 'product',
      render: (_, s) => s.productName ?? '—',
    },
    {
      title: t('ui.invoiceNumber'),
      key: 'invoice',
      render: (_, s) => {
        const stage = STAGE_TAGS[s.stage];
        return (
          <Space direction="vertical" size={0}>
            <Text>{s.invoiceNumber}</Text>
            <Tag color={stage.color}>{t(stage.labelKey as never)}</Tag>
          </Space>
        );
      },
    },
    {
      title: t('ui.rentalPeriod'),
      key: 'period',
      render: (_, s) => (
        <Space direction="vertical" size={0}>
          <Text>{`${formatDate(s.startsAt)} – ${formatDate(s.endsAt)}`}</Text>
          <RentalTermLabel rental={s} />
        </Space>
      ),
    },
    {
      title: t('ui.brandOverviewPaidAt'),
      key: 'paidAt',
      render: (_, s) => (s.paidAt ? formatDate(s.paidAt) : '—'),
    },
    {
      title: t('ui.brandOverviewRemaining'),
      key: 'remaining',
      render: (_, s) =>
        s.remainingMl === null ? (
          '—'
        ) : (
          <Space size={4} wrap>
            <Text>
              {t('ui.brandOverviewRemainingValue', {
                ml: formatNumber(s.remainingMl, 1),
                sprays: formatNumber(s.remainingSprays ?? 0),
              })}
            </Text>
            {s.lowStock && <Tag color="orange">{t('ui.lowStock')}</Tag>}
          </Space>
        ),
    },
    { title: t('ui.brandOverviewOrders'), dataIndex: 'orderCount', key: 'orders', align: 'right' },
    {
      title: t('ui.brandOverviewRevenue'),
      key: 'revenue',
      align: 'right',
      render: (_, s) => formatVnd(s.revenue),
    },
    {
      title: t('ui.brandOverviewGraceFee'),
      key: 'graceFee',
      align: 'right',
      render: (_, s) =>
        Number(s.outstandingGraceFee) > 0 ? (
          <Text type="danger">{formatVnd(s.outstandingGraceFee)}</Text>
        ) : (
          '—'
        ),
    },
  ];

  if (slots.error) {
    return <Alert type="error" showIcon message={errorMessage(slots.error, t)} />;
  }
  return (
    <Table
      rowKey="slotRentalId"
      size="small"
      loading={slots.isLoading}
      columns={columns}
      dataSource={slots.data ?? []}
      pagination={false}
      scroll={{ x: 1100 }}
      locale={{ emptyText: <Empty description={t('ui.brandOverviewSlotsEmpty')} /> }}
      expandable={{
        expandedRowRender: (s) => <ProductPeriodsTable rentalId={s.slotRentalId} />,
      }}
    />
  );
}
