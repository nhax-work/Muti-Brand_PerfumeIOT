import { DatePicker, Empty, Select, Statistic, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { TimeSeriesChart, type TimeSeriesDatum } from '@/shared/charts';
import { codeLabel } from '@/shared/codes';
import { type CsvColumn, ExportCsvButton } from '@/shared/csv';
import {
  formatCompact,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatVnd,
} from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import { Page, PageCard, PageHead, PageSwitch, TwoLine } from '@/shared/ui';
import {
  type RevenueBreakdownRow,
  type RevenueOrder,
  useMachineOptions,
  useRevenueOrders,
  useRevenueSplit,
} from './api';

type DetailView = 'brand' | 'machine' | 'product' | 'day' | 'orders';
type Owner = 'BRAND' | 'PLATFORM';

const ORDERS_PAGE_SIZE = 20;

const total = (r: { brandRevenue: string; platformRevenue: string }) =>
  Number(r.brandRevenue) + Number(r.platformRevenue);
const orderCount = (r: { orderCountBrand?: number; orderCountPlatform?: number }) =>
  (r.orderCountBrand ?? 0) + (r.orderCountPlatform ?? 0);

/** Máy chủ chỉ trả ngày có đơn; biểu đồ điền 0 cho mọi ngày trong khoảng để thấy ngày không bán. */
function fillDays(
  rows: readonly RevenueBreakdownRow[],
  start: string,
  end: string,
): RevenueBreakdownRow[] {
  const byDay = new Map(rows.map((r) => [r.key, r]));
  const filled: RevenueBreakdownRow[] = [];
  for (
    let d = dayjs(start);
    !d.isAfter(dayjs(end), 'day') && filled.length <= 400;
    d = d.add(1, 'day')
  ) {
    const key = d.format('YYYY-MM-DD');
    filled.push(
      byDay.get(key) ?? {
        key,
        label: key,
        sublabel: null,
        brandRevenue: '0',
        platformRevenue: '0',
        orderCountBrand: 0,
        orderCountPlatform: 0,
        forfeitedCount: 0,
      },
    );
  }
  return filled.length > 400 ? [...rows] : filled;
}

/**
 * Doanh thu tách hai nguồn (FR-REV-04): phần thuộc thương hiệu và phần thuộc nền tảng (hàng đã thanh
 * lý, FR-REV-02), kèm chi tiết theo ngày, thương hiệu, máy, sản phẩm và từng đơn. Mọi con số tính trên
 * cùng một tập đơn. Chỉ Super Admin — Brand Admin không bao giờ thấy phần PLATFORM (FR-REV-06).
 */
export default function RevenuePage() {
  const { t, locale } = useI18n();
  const [range, setRange] = useState<[string, string] | undefined>();
  const [machineId, setMachineId] = useState<string | undefined>();
  const [view, setView] = useState<DetailView>('brand');
  const [owner, setOwner] = useState<Owner | undefined>();
  const [page, setPage] = useState(1);

  const filter = { from: range?.[0], to: range?.[1], machineId };
  const split = useRevenueSplit(filter);
  const orders = useRevenueOrders(
    { ...filter, page, pageSize: ORDERS_PAGE_SIZE, revenueOwner: owner },
    view === 'orders',
  );
  const machines = useMachineOptions();
  const data = split.data;

  const grandTotal = data ? total(data) : 0;
  const counted = data ? orderCount(data) : 0;
  const forfeited = data?.forfeitedCount ?? 0;

  const days = useMemo(
    () => (data ? fillDays(data.byDay ?? [], data.periodStart, data.periodEnd) : []),
    [data],
  );
  const chartData: TimeSeriesDatum[] = days.map((d) => ({
    key: d.key,
    label: dayjs(d.key).format('DD/MM'),
    value: total(d),
    detail: t('ui.revenueOrderCount', { count: formatNumber(orderCount(d)) }),
  }));

  // Đổi bộ lọc thì danh sách đơn quay về trang 1.
  const resetPage = () => setPage(1);

  const breakdownRows: readonly RevenueBreakdownRow[] =
    view === 'brand'
      ? (data?.byBrand ?? [])
      : view === 'machine'
        ? (data?.byMachine ?? [])
        : view === 'product'
          ? (data?.byProduct ?? [])
          : [...(data?.byDay ?? [])].reverse();

  const nameTitle =
    view === 'brand'
      ? t('ui.revenueColBrand')
      : view === 'machine'
        ? t('ui.revenueColMachine')
        : view === 'product'
          ? t('ui.revenueColProduct')
          : t('ui.revenueColDay');
  const rowName = (r: RevenueBreakdownRow) => (view === 'day' ? formatDate(r.key) : r.label);

  const breakdownColumns: ColumnsType<RevenueBreakdownRow> = [
    {
      title: nameTitle,
      key: 'name',
      width: 260,
      render: (_, r) =>
        r.sublabel ? <TwoLine main={rowName(r)} sub={r.sublabel} /> : <strong>{rowName(r)}</strong>,
    },
    {
      title: t('ui.revenueColBrandRevenue'),
      key: 'brandRevenue',
      align: 'right',
      width: 150,
      render: (_, r) => (
        <TwoLine
          main={formatVnd(r.brandRevenue)}
          sub={t('ui.revenueOrderCount', { count: formatNumber(r.orderCountBrand) })}
        />
      ),
      sorter: (a, b) => Number(a.brandRevenue) - Number(b.brandRevenue),
    },
    {
      title: t('ui.revenueColPlatformRevenue'),
      key: 'platformRevenue',
      align: 'right',
      width: 150,
      render: (_, r) => (
        <TwoLine
          main={formatVnd(r.platformRevenue)}
          sub={t('ui.revenueOrderCount', { count: formatNumber(r.orderCountPlatform) })}
        />
      ),
      sorter: (a, b) => Number(a.platformRevenue) - Number(b.platformRevenue),
    },
    {
      title: t('ui.revenueColTotal'),
      key: 'total',
      align: 'right',
      width: 150,
      render: (_, r) => <strong className="text-nowrap">{formatVnd(total(r))}</strong>,
      sorter: (a, b) => total(a) - total(b),
      defaultSortOrder: view === 'day' ? undefined : 'descend',
    },
    {
      title: t('ui.revenueColOrders'),
      key: 'orders',
      align: 'right',
      width: 100,
      render: (_, r) => formatNumber(orderCount(r)),
      sorter: (a, b) => orderCount(a) - orderCount(b),
    },
    {
      title: t('ui.revenueColForfeited'),
      key: 'forfeited',
      align: 'right',
      width: 100,
      render: (_, r) => formatNumber(r.forfeitedCount),
      sorter: (a, b) => a.forfeitedCount - b.forfeitedCount,
    },
    {
      title: t('ui.revenueColShare'),
      key: 'share',
      align: 'right',
      width: 100,
      render: (_, r) => (grandTotal > 0 ? formatPercent(total(r) / grandTotal) : '—'),
    },
  ];

  const orderColumns: ColumnsType<RevenueOrder> = [
    {
      title: t('ui.revenueColPaidAt'),
      key: 'paidAt',
      width: 170,
      render: (_, o) => (
        <TwoLine
          main={formatDateTime(o.paidAt)}
          sub={<span className="text-nowrap">{o.paymentReference}</span>}
        />
      ),
    },
    {
      title: t('ui.rentalMachineSlot'),
      key: 'machine',
      width: 200,
      render: (_, o) => (
        <TwoLine
          main={o.machineDisplayName}
          sub={`${o.machineSerial} · ${t('ui.revenueSlotShort', { n: o.slotNumber })}`}
        />
      ),
    },
    {
      title: t('ui.revenueColProduct'),
      key: 'product',
      width: 220,
      render: (_, o) => <TwoLine main={o.productName} sub={o.brandName} />,
    },
    {
      title: t('ui.revenueColResult'),
      key: 'status',
      width: 120,
      render: (_, o) => (
        <Tag color={o.status === 'DISPENSED' ? 'green' : 'purple'}>
          {t(ORDER_STATUS_LABEL[o.status])}
        </Tag>
      ),
    },
    {
      title: t('ui.revenueOwnerLabel'),
      key: 'owner',
      width: 130,
      render: (_, o) => (
        <Tag color={o.revenueOwner === 'BRAND' ? 'blue' : 'gold'}>
          {codeLabel(t, 'revenueOwner', o.revenueOwner)}
        </Tag>
      ),
    },
    {
      title: t('ui.orderAmount'),
      key: 'amount',
      align: 'right',
      width: 130,
      render: (_, o) => <strong className="text-nowrap">{formatVnd(o.amount)}</strong>,
    },
  ];

  // CSV theo đúng phần chi tiết đang mở; "Từng đơn" xuất trang đang xem.
  const breakdownCsv: CsvColumn<RevenueBreakdownRow>[] = [
    { header: nameTitle, value: (r) => (view === 'day' ? r.key : r.label) },
    ...(view === 'machine' || view === 'brand' || view === 'product'
      ? [
          {
            header: view === 'product' ? t('ui.revenueColBrand') : t('ui.machineCode'),
            value: (r: RevenueBreakdownRow) => r.sublabel ?? '',
          },
        ]
      : []),
    { header: t('ui.revenueColBrandRevenue'), value: (r) => Number(r.brandRevenue) },
    { header: t('ui.revenueColPlatformRevenue'), value: (r) => Number(r.platformRevenue) },
    { header: t('ui.revenueColTotal'), value: (r) => total(r) },
    { header: t('ui.revenueColOrders'), value: (r) => orderCount(r) },
    { header: t('ui.revenueColForfeited'), value: (r) => r.forfeitedCount },
  ];
  const ordersCsv: CsvColumn<RevenueOrder>[] = [
    { header: t('ui.revenueColPaidAt'), value: (o) => o.paidAt },
    { header: t('ui.claimPaymentReference'), value: (o) => o.paymentReference },
    { header: t('ui.revenueColMachine'), value: (o) => o.machineDisplayName },
    { header: t('ui.machineCode'), value: (o) => o.machineSerial },
    { header: 'Slot', value: (o) => o.slotNumber },
    { header: t('ui.revenueColProduct'), value: (o) => o.productName },
    { header: t('ui.revenueColBrand'), value: (o) => o.brandName },
    { header: t('ui.revenueColResult'), value: (o) => t(ORDER_STATUS_LABEL[o.status]) },
    {
      header: t('ui.revenueOwnerLabel'),
      value: (o) => codeLabel(t, 'revenueOwner', o.revenueOwner),
    },
    { header: t('ui.orderAmount'), value: (o) => Number(o.amount) },
  ];
  const viewLabel: Record<DetailView, string> = {
    brand: t('ui.revenueViewBrand'),
    machine: t('ui.revenueViewMachine'),
    product: t('ui.revenueViewProduct'),
    day: t('ui.revenueViewDay'),
    orders: t('ui.revenueViewOrders'),
  };
  const csvName = `${t('ui.revenueSplit')} - ${viewLabel[view]}${data ? ` ${data.periodStart}_${data.periodEnd}` : ''}`;

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead title={t('ui.revenueSplit')} />
        <PageCard
          lead={t('ui.revenueSplitHint')}
          filters={
            <>
              {' '}
              <DatePicker.RangePicker
                onChange={(dates) => {
                  resetPage();
                  setRange(
                    dates?.[0] && dates[1]
                      ? [
                          dates[0].startOf('day').toISOString(),
                          dates[1].add(1, 'day').startOf('day').toISOString(),
                        ]
                      : undefined,
                  );
                }}
              />{' '}
              <Select<string>
                style={{ width: 260 }}
                value={machineId ?? 'ALL'}
                showSearch
                optionFilterProp="label"
                onChange={(v) => {
                  resetPage();
                  setMachineId(v === 'ALL' ? undefined : v);
                }}
                options={[
                  { value: 'ALL', label: t('ui.allMachines') },
                  ...(machines.data?.items ?? []).map((m) => ({
                    value: m.id,
                    label: `${m.displayName} (${m.serialNumber})`,
                  })),
                ]}
              />
            </>
          }
        >
          {data && (
            <Typography.Paragraph type="secondary" className="page-note">
              {t('ui.revenuePeriod', {
                from: formatDate(data.periodStart),
                to: formatDate(data.periodEnd),
              })}
            </Typography.Paragraph>
          )}
          <div className="dash-metrics">
            <div>
              <Statistic
                title={t('ui.revenueTotal')}
                value={formatVnd(grandTotal)}
                loading={split.isLoading}
              />
              <Typography.Text type="secondary">
                {t('ui.revenueOrderCount', { count: formatNumber(counted) })}
                {counted > 0 &&
                  ` · ${t('ui.revenueAvgOrder', { amount: formatVnd(grandTotal / counted) })}`}
              </Typography.Text>
            </div>
            <div>
              <Statistic
                title={t('ui.revenueBrand')}
                value={formatVnd(data?.brandRevenue)}
                loading={split.isLoading}
              />
              <Typography.Text type="secondary">
                {t('ui.revenueOrderCount', { count: data?.orderCountBrand ?? 0 })}
              </Typography.Text>
            </div>
            <div>
              <Statistic
                title={t('ui.revenuePlatform')}
                value={formatVnd(data?.platformRevenue)}
                loading={split.isLoading}
              />
              <Typography.Text type="secondary">
                {t('ui.revenueOrderCount', { count: data?.orderCountPlatform ?? 0 })}
              </Typography.Text>
            </div>
            <div>
              <Statistic
                title={t('ui.revenueForfeited')}
                value={formatNumber(forfeited)}
                loading={split.isLoading}
              />
              <Typography.Text type="secondary">
                {t('ui.revenueForfeitedShare', {
                  share: counted > 0 ? formatPercent(forfeited / counted) : '—',
                })}
              </Typography.Text>
            </div>
          </div>
        </PageCard>

        <PageCard title={t('ui.revenueByDay')} lead={t('ui.revenueByDayLead')}>
          {grandTotal > 0 ? (
            <TimeSeriesChart
              data={chartData}
              seriesName={t('ui.revenueTotal')}
              formatValue={(v) => formatVnd(v)}
              formatTick={(v) => formatCompact(v, locale)}
              ariaLabel={t('ui.revenueChartAria')}
            />
          ) : (
            <Empty description={t('ui.revenueNoOrders')} />
          )}
        </PageCard>

        <PageSwitch<DetailView>
          label={t('ui.revenueDetailSections')}
          value={view}
          onChange={setView}
          options={(['brand', 'machine', 'product', 'day', 'orders'] as const).map((v) => ({
            value: v,
            label: viewLabel[v],
          }))}
        />

        {view === 'orders' ? (
          <PageCard
            lead={t('ui.revenueViewOrdersLead')}
            actions={
              <ExportCsvButton fileName={csvName} columns={ordersCsv} rows={orders.data?.items} />
            }
            filters={
              <Select<Owner | 'ALL'>
                style={{ width: 200 }}
                value={owner ?? 'ALL'}
                aria-label={t('ui.revenueOwnerLabel')}
                onChange={(v) => {
                  resetPage();
                  setOwner(v === 'ALL' ? undefined : v);
                }}
                options={[
                  { value: 'ALL', label: t('ui.revenueOwnerAll') },
                  { value: 'BRAND', label: codeLabel(t, 'revenueOwner', 'BRAND') },
                  { value: 'PLATFORM', label: codeLabel(t, 'revenueOwner', 'PLATFORM') },
                ]}
              />
            }
          >
            <Table<RevenueOrder>
              rowKey="id"
              loading={orders.isLoading}
              columns={orderColumns}
              dataSource={orders.data?.items ?? []}
              scroll={{ x: 970 }}
              locale={{ emptyText: <Empty description={t('ui.revenueNoOrders')} /> }}
              pagination={{
                current: page,
                pageSize: ORDERS_PAGE_SIZE,
                total: orders.data?.meta.total ?? 0,
                showSizeChanger: false,
                showTotal: (count, [from, to]) =>
                  t('ui.orderTotalCount', { from, to, total: count }),
                onChange: setPage,
              }}
            />
          </PageCard>
        ) : (
          <PageCard
            lead={view === 'brand' ? t('ui.revenueViewBrandLead') : undefined}
            actions={
              <ExportCsvButton
                fileName={csvName}
                columns={breakdownCsv}
                rows={data && breakdownRows}
              />
            }
          >
            <Table<RevenueBreakdownRow>
              key={view}
              rowKey="key"
              loading={split.isLoading}
              columns={breakdownColumns}
              dataSource={[...breakdownRows]}
              scroll={{ x: 1010 }}
              locale={{ emptyText: <Empty description={t('ui.revenueNoOrders')} /> }}
              pagination={
                breakdownRows.length > 20 ? { pageSize: 20, showSizeChanger: false } : false
              }
            />
          </PageCard>
        )}
      </Page>
    </RequireRole>
  );
}
