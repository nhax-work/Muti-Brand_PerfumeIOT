import { Alert, Empty, Space, Statistic, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { type Key, useState } from 'react';
import { ProductPeriodsTable } from '@/routes/rentals/ProductPeriodsCard';
import { RentalTermLabel } from '@/routes/rentals/RentalTermLabel';
import { STAGE_TAGS } from '@/routes/rentals/stage-tags';
import { errorMessage } from '@/shared/api';
import { type CsvColumn, ExportCsvButton } from '@/shared/csv';
import { formatDate, formatNumber, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { PageCard, TwoLine } from '@/shared/ui';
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
  if (!isPlatform) return <BrandSelfOverview />;
  return <PlatformBrandOverview />;
}

function PlatformBrandOverview() {
  const isPlatform = true;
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
export function BrandSlots({ brandId, period }: { brandId: string; period: ReportPeriod }) {
  const { t } = useI18n();
  const slots = useBrandOverviewSlots(brandId, period);

  const columns: ColumnsType<BrandOverviewSlot> = [
    {
      title: t('ui.machine'),
      key: 'machine',
      render: (_, s) => (
        <Space direction="vertical" size={0}>
          <Text>{s.machineDisplayName}</Text>
          <Text type="secondary">{s.locationName}</Text>
        </Space>
      ),
    },
    {
      title: t('ui.slot'),
      key: 'slot',
      align: 'center',
      render: (_, s) => <Text>{`#${s.slotNumber}`}</Text>,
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

/**
 * Tổng quan của chính thương hiệu (ADR-0065 mục 6). Bảng "mỗi thương hiệu một dòng" lồng hai tầng chỉ có nghĩa
 * với nền tảng; Brand Admin chỉ có một dòng nên số liệu tổng lên đầu trang, việc cần xử lý thành cảnh báo,
 * còn từng slot là một bảng gọn. Cùng hai endpoint, cùng con số máy chủ tính (FE5).
 */
function BrandSelfOverview() {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>();
  const period: ReportPeriod = { from: range?.[0], to: range?.[1] };
  const overview = useBrandOverview(period);
  const own = overview.data?.[0];
  const slots = useBrandOverviewSlots(own?.brandId ?? '', period, own !== undefined);
  const loading = overview.isLoading;

  const columns: ColumnsType<BrandOverviewSlot> = [
    {
      title: t('ui.machine'),
      key: 'machine',
      width: 210,
      render: (_, s) => <TwoLine main={s.machineDisplayName} sub={s.locationName} />,
    },
    {
      title: t('ui.slot'),
      key: 'slot',
      align: 'center',
      width: 72,
      render: (_, s) => <Text>{`#${s.slotNumber}`}</Text>,
    },
    {
      title: t('ui.brandSelfSelling'),
      key: 'product',
      width: 200,
      render: (_, s) => {
        const stage = STAGE_TAGS[s.stage];
        return (
          <Space direction="vertical" size={4}>
            <Text>{s.productName ?? '—'}</Text>
            <Tag color={stage.color}>{t(stage.labelKey as never)}</Tag>
          </Space>
        );
      },
    },
    {
      title: t('ui.rentalPeriod'),
      key: 'period',
      width: 230,
      render: (_, s) => (
        <Space direction="vertical" size={0}>
          <Text>{`${formatDate(s.startsAt)} – ${formatDate(s.endsAt)}`}</Text>
          <RentalTermLabel rental={s} />
          <Text type="secondary">{s.invoiceNumber}</Text>
        </Space>
      ),
    },
    {
      title: t('ui.brandOverviewRemaining'),
      key: 'remaining',
      width: 180,
      render: (_, s) =>
        s.remainingMl === null ? (
          '—'
        ) : (
          <Space direction="vertical" size={4}>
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
    {
      title: t('ui.brandOverviewOrders'),
      dataIndex: 'orderCount',
      key: 'orders',
      align: 'right',
      width: 90,
    },
    {
      title: t('ui.brandOverviewRevenue'),
      key: 'revenue',
      align: 'right',
      width: 160,
      render: (_, s) => (
        <TwoLine
          main={<strong className="text-nowrap">{formatVnd(s.revenue)}</strong>}
          sub={
            Number(s.outstandingGraceFee) > 0 ? (
              <Text type="danger">
                {t('ui.brandSelfGraceFeeShort', { amount: formatVnd(s.outstandingGraceFee) })}
              </Text>
            ) : undefined
          }
        />
      ),
    },
  ];

  const csvColumns: CsvColumn<BrandOverviewSlot>[] = [
    { header: t('ui.rentalMachineSlot'), value: (s) => `${s.machineDisplayName} #${s.slotNumber}` },
    { header: t('ui.brandOverviewLocation'), value: (s) => s.locationName },
    { header: t('ui.brandSelfSelling'), value: (s) => s.productName },
    { header: t('ui.invoiceNumber'), value: (s) => s.invoiceNumber },
    {
      header: t('ui.rentalPeriod'),
      value: (s) => `${formatDate(s.startsAt)} - ${formatDate(s.endsAt)}`,
    },
    { header: t('ui.brandOverviewRemaining'), value: (s) => s.remainingMl },
    { header: t('ui.brandOverviewOrders'), value: (s) => s.orderCount },
    { header: t('ui.brandOverviewRevenue'), value: (s) => Number(s.revenue) },
    { header: t('ui.brandOverviewGraceFee'), value: (s) => Number(s.outstandingGraceFee) },
  ];

  const error = overview.error ?? slots.error;
  return (
    <>
      <PageCard lead={t('ui.brandSelfHint')} filters={<RangeFilter onChange={setRange} />}>
        {error && <Alert type="error" showIcon message={errorMessage(error, t)} />}
        <div className="dash-metrics">
          <div>
            <Statistic
              title={t('ui.brandOverviewRevenue')}
              value={formatVnd(own?.revenue ?? 0)}
              loading={loading}
            />
            <Text type="secondary">
              {t('ui.revenueOrderCount', { count: formatNumber(own?.orderCount ?? 0) })}
            </Text>
          </div>
          <div>
            <Statistic
              title={t('ui.brandOverviewRented')}
              value={own?.rentedSlotCount ?? 0}
              loading={loading}
            />
            <Text type="secondary">
              {own && own.machines.length > 0
                ? own.machines.map((m) => m.displayName).join(', ')
                : '—'}
            </Text>
          </div>
          <div>
            <Statistic
              title={t('ui.brandOverviewNextExpiry')}
              value={own?.nextExpiry ? formatDate(own.nextExpiry.endsAt) : '—'}
              loading={loading}
            />
            <Text type="secondary">
              {own?.nextExpiry?.invoiceNumber ?? t('ui.brandSelfNoExpiry')}
            </Text>
          </div>
        </div>
        {own &&
          (own.overdueRentalCount > 0 ||
            own.lowStockSlotCount > 0 ||
            Number(own.outstandingGraceFee) > 0) && (
            <Space direction="vertical" size={8} style={{ width: '100%', marginTop: 16 }}>
              {own.overdueRentalCount > 0 && (
                <Alert
                  type="error"
                  showIcon
                  message={t('ui.brandSelfOverdueAlert', { count: own.overdueRentalCount })}
                />
              )}
              {Number(own.outstandingGraceFee) > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  message={t('ui.brandSelfGraceFeeAlert', {
                    amount: formatVnd(own.outstandingGraceFee),
                  })}
                />
              )}
              {own.lowStockSlotCount > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  message={t('ui.brandSelfLowStockAlert', { count: own.lowStockSlotCount })}
                />
              )}
            </Space>
          )}
      </PageCard>

      <PageCard
        title={t('ui.brandSelfSlotsTitle')}
        lead={t('ui.brandSelfSlotsLead')}
        actions={
          <ExportCsvButton
            fileName={t('ui.brandSelfSlotsTitle')}
            columns={csvColumns}
            rows={slots.data}
          />
        }
      >
        <Table<BrandOverviewSlot>
          rowKey="slotRentalId"
          loading={loading || slots.isLoading}
          columns={columns}
          dataSource={slots.data ?? []}
          pagination={false}
          tableLayout="fixed"
          scroll={{ x: 1090 }}
          locale={{ emptyText: <Empty description={t('ui.brandOverviewSlotsEmpty')} /> }}
          expandable={{
            expandedRowRender: (s) => (
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                <Text strong>{t('ui.brandSelfProductHistory')}</Text>
                <ProductPeriodsTable rentalId={s.slotRentalId} />
              </Space>
            ),
          }}
        />
      </PageCard>
    </>
  );
}
