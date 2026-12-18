import {
  AppstoreAddOutlined,
  BarChartOutlined,
  ReloadOutlined,
  RightOutlined,
  TableOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  DatePicker,
  Empty,
  Result,
  Segmented,
  Skeleton,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type {
  MachineConnectionStatus,
  MachineOperatingMode,
  OrderStatus,
} from '@scentstation/contracts';
import { useMachineSalesStops } from '@/app/layouts/status-api';
import { PORTAL_OVERVIEW, portalOf } from '@/app/portal';
import { useBrandComplaints } from '@/routes/brand-complaints/api';
import { LegalStatusAlert } from '@/routes/brand-profile/LegalStatusAlert';
import { useMyBrand } from '@/routes/brand-profile/api';
import { LEGAL_PROFILE_ANCHOR } from '@/routes/brand-profile/legal';
import { useManualReviewOrders } from '@/routes/orders/api';
import { InventoryReportTab } from '@/routes/shipments/InventoryReportTab';
import { useAuth } from '@/shared/auth';
import {
  CHART_OUTCOME_COLORS,
  RankedBars,
  ShareBar,
  ShareLegend,
  TimeSeriesChart,
  type ShareSeries,
} from '@/shared/charts';
import { codeLabel } from '@/shared/codes';
import { formatCompact, formatNumber, formatPercent, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import { MACHINE_CONNECTION_COLOR, MACHINE_MODE_COLOR } from '@/shared/status-colors';
import { Page, PageCard, PageHead, TwoLine } from '@/shared/ui';
import {
  type TimeSeriesPoint,
  useBrandHasSlot,
  useOrdersTimeseries,
  usePlatformDashboard,
} from './api';
import { fillTimeseries, type Granularity } from './fill-timeseries';

const { RangePicker } = DatePicker;

type ViewMode = 'chart' | 'table';
type Metric = 'revenue' | 'orders';
type Outcome = 'success' | 'forfeited' | 'failure';
type OutcomeView = 'outcome' | 'status';
/** Kỳ chọn nhanh; `custom` là khi người dùng tự chọn ngày, lúc đó không ô nào sáng. */
type Preset = '0' | '7' | '30' | 'all' | 'custom';

/** Nút gạt Biểu đồ | Bảng: biểu đồ để thấy xu hướng, bảng để đọc từng con số. */
function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  const { t } = useI18n();
  return (
    <Segmented<ViewMode>
      aria-label={t('ui.chartViewMode')}
      value={value}
      onChange={onChange}
      options={[
        {
          value: 'chart',
          title: t('ui.chartView'),
          icon: <BarChartOutlined aria-label={t('ui.chartView')} />,
        },
        {
          value: 'table',
          title: t('ui.tableView'),
          icon: <TableOutlined aria-label={t('ui.tableView')} />,
        },
      ]}
    />
  );
}

interface TodoItem {
  readonly key: string;
  readonly tone: 'err' | 'warn' | 'wait';
  readonly count: number;
  readonly title: string;
  readonly desc: string;
  readonly to: string;
}

/** Việc đang chờ người xử lý, mỗi dòng dẫn thẳng tới nơi xử lý. */
function TodoCard({ items, loading }: { items: readonly TodoItem[]; loading: boolean }) {
  const { t } = useI18n();
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return (
    <PageCard
      title={t('ui.dashTodo')}
      extra={
        total > 0 && (
          <Typography.Text type="secondary">
            {t('ui.dashTodoCount', { count: formatNumber(total) })}
          </Typography.Text>
        )
      }
    >
      {loading ? (
        <div className="dash-body">
          <Skeleton active paragraph={{ rows: 5 }} />
        </div>
      ) : items.length === 0 ? (
        <div className="dash-body">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ui.dashTodoEmpty')} />
        </div>
      ) : (
        <ul className="dash-todo">
          {items.map((item) => (
            <li key={item.key}>
              <Link to={item.to}>
                <span className={`dash-todo-count is-${item.tone}`}>
                  {formatNumber(item.count)}
                </span>
                <TwoLine main={item.title} sub={item.desc} />
                <RightOutlined className="dash-todo-go" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageCard>
  );
}

/** Máy mất kết nối, chập chờn, hoặc khách bỏ lượt nhiều đứng trước. */
const CONNECTION_RANK: Record<string, number> = { OFFLINE: 0, UNSTABLE: 1, ONLINE: 2 };

export default function DashboardPage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();

  // Chọn khối hiển thị theo QUYỀN báo cáo chứ không theo tên vai trò — đúng với cái máy chủ kiểm.
  const can = (code: string) => user?.permissions?.includes(code) ?? false;
  const isPlatformUser = can('report.platform');
  const canSeeTimeseries = isPlatformUser || can('report.brand');
  // Inventory Staff không có quyền báo cáo doanh thu: dashboard của họ là báo cáo tồn kho.
  const isInventoryUser = !canSeeTimeseries && can('inventory.manage');
  // Thương hiệu chưa có slot nào thì Tổng quan mời thuê slot đầu tiên thay vì chỉ một bảng trống.
  const isBrandAdmin = user?.roles?.includes('BRAND_ADMIN') ?? false;
  // Tiêu đề theo cổng của vai trò; khối số liệu bên dưới vẫn chọn theo quyền như trên.
  const overview = PORTAL_OVERVIEW[portalOf(user?.roles ?? [])];
  const { hasSlot } = useBrandHasSlot(isBrandAdmin);
  const { data: myBrand } = useMyBrand(isBrandAdmin);
  // ADR-0039: Super Admin thấy ngay số phiếu khiếu nại đang chờ nền tảng trả lời.
  const isSuperAdmin = user?.roles?.includes('PLATFORM_SUPER_ADMIN') ?? false;
  const canReview = isSuperAdmin || (user?.roles?.includes('OPERATIONS_STAFF') ?? false);
  const salesStops = useMachineSalesStops(isPlatformUser).data?.items ?? [];
  const waitingReview = useManualReviewOrders(1, canReview).data?.meta.total ?? 0;
  const waitingComplaints =
    useBrandComplaints({ page: 1, pageSize: 1, status: 'OPEN' }, isSuperAdmin).data?.meta.total ??
    0;

  const [dateRange, setDateRange] = useState<[string | undefined, string | undefined]>([
    dayjs().subtract(29, 'day').format('YYYY-MM-DD'),
    dayjs().format('YYYY-MM-DD'),
  ]);
  const [preset, setPreset] = useState<Preset>('30');
  const [granularity, setGranularity] = useState<Granularity>('DAY');

  const {
    data: platformData,
    isLoading: loadingPlatform,
    refetch: refetchPlatform,
  } = usePlatformDashboard(dateRange[0], dateRange[1], isPlatformUser);

  const {
    data: timeseriesData,
    isLoading: loadingTimeseries,
    refetch: refetchTimeseries,
  } = useOrdersTimeseries(dateRange[0], dateRange[1], granularity, canSeeTimeseries);

  const orders = platformData?.orders;
  const dispense = platformData?.dispense;
  const machineBreakdown = platformData?.machineBreakdown ?? [];

  const onlineMachines = platformData?.machinesByConnectionStatus?.['ONLINE'] ?? 0;
  const totalMachines = Object.values(platformData?.machinesByConnectionStatus ?? {}).reduce(
    (acc, count) => acc + count,
    0,
  );

  const handleDatePreset = (next: Preset) => {
    setPreset(next);
    if (next === 'all') {
      setDateRange([undefined, undefined]);
      return;
    }
    // "7 ngày" tính cả hôm nay; "Hôm nay" là khoảng một ngày.
    const days = Math.max(Number(next), 1);
    setDateRange([
      dayjs()
        .subtract(days - 1, 'day')
        .format('YYYY-MM-DD'),
      dayjs().format('YYYY-MM-DD'),
    ]);
  };

  const [metric, setMetric] = useState<Metric>('revenue');
  const [timeseriesView, setTimeseriesView] = useState<ViewMode>('chart');
  const [machineView, setMachineView] = useState<ViewMode>('chart');
  const [outcomeView, setOutcomeView] = useState<OutcomeView>('outcome');

  const timeseriesPoints = useMemo(
    () => [...(timeseriesData ?? [])].sort((a, b) => a.bucket.localeCompare(b.bucket)),
    [timeseriesData],
  );
  const bucketLabel = (bucket: string, long = false) =>
    dayjs(bucket).format(granularity === 'MONTH' ? 'MM/YYYY' : long ? 'DD/MM/YYYY' : 'DD/MM');
  const timeseriesChartData = fillTimeseries(
    timeseriesPoints,
    granularity,
    dateRange[0],
    dateRange[1],
  ).map((p) => ({
    key: p.bucket,
    label: bucketLabel(p.bucket),
    value: metric === 'revenue' ? Number(p.revenue) : p.orderCount,
    detail:
      metric === 'revenue'
        ? t('ui.dashOrdersDetail', { count: formatNumber(p.orderCount) })
        : formatVnd(p.revenue),
  }));

  // Nền tảng lấy tổng của báo cáo chung; thương hiệu cộng từ chuỗi thời gian của chính họ.
  const totalRevenue = isPlatformUser
    ? Number(orders?.revenue ?? 0)
    : timeseriesPoints.reduce((sum, p) => sum + Number(p.revenue), 0);
  const totalOrders = isPlatformUser
    ? (orders?.total ?? 0)
    : timeseriesPoints.reduce((sum, p) => sum + p.orderCount, 0);
  const peakDay = timeseriesPoints.reduce<TimeSeriesPoint | null>(
    (best, p) => (Number(p.revenue) > Number(best?.revenue ?? 0) ? p : best),
    null,
  );
  const expiredOrders = orders?.byStatus?.['EXPIRED'] ?? 0;

  const ordersByStatus = Object.entries(orders?.byStatus ?? {})
    // Chỉ vẽ trạng thái có đơn và có nhãn tiếng Việt — không bao giờ hiện mã trạng thái thô.
    .filter(([status, count]) => count > 0 && status in ORDER_STATUS_LABEL)
    .map(([status, count]) => ({
      key: status,
      label: t(ORDER_STATUS_LABEL[status as OrderStatus]),
      value: count,
    }));

  const outcomeSeries: ShareSeries<Outcome>[] = [
    { key: 'success', label: t('ui.successDispenses'), color: CHART_OUTCOME_COLORS.success },
    { key: 'forfeited', label: t('ui.forfeitedOrders'), color: CHART_OUTCOME_COLORS.forfeited },
    { key: 'failure', label: t('ui.techFailures'), color: CHART_OUTCOME_COLORS.failure },
  ];
  const outcomeTotals: Record<Outcome, number> = {
    success: dispense?.successCount ?? 0,
    forfeited: orders?.byStatus?.['FORFEITED'] ?? 0,
    failure: dispense?.failureCount ?? 0,
  };
  const outcomeTotal = outcomeTotals.success + outcomeTotals.forfeited + outcomeTotals.failure;

  const sortedMachines = [...machineBreakdown].sort(
    (a, b) =>
      (CONNECTION_RANK[a.connectionStatus] ?? 1) - (CONNECTION_RANK[b.connectionStatus] ?? 1) ||
      Number(b.forfeitedAlert) - Number(a.forfeitedAlert) ||
      b.totalPaidOrders - a.totalPaidOrders,
  );

  const todos: TodoItem[] = [
    {
      key: 'sales-stop',
      tone: 'err' as const,
      count: salesStops.length,
      title: t('ui.dashTodoSalesStop'),
      desc: t('ui.dashTodoSalesStopDesc', {
        name: salesStops.map((s) => s.machineName).join(', '),
      }),
      to: salesStops.length === 1 ? `/machines/${salesStops[0]!.machineId}` : '/machines',
    },
    {
      key: 'review',
      tone: 'warn' as const,
      count: waitingReview,
      title: t('ui.dashTodoReview'),
      desc: t('ui.dashTodoReviewDesc'),
      to: '/orders?tab=review',
    },
    {
      key: 'alerts',
      tone: 'warn' as const,
      count: platformData?.openAlerts ?? 0,
      title: t('ui.dashTodoAlerts'),
      desc: t('ui.dashTodoAlertsDesc'),
      to: '/alerts',
    },
    {
      key: 'tickets',
      tone: 'wait' as const,
      count: platformData?.openTickets ?? 0,
      title: t('ui.dashTodoTickets'),
      desc: t('ui.dashTodoTicketsDesc'),
      to: '/maintenance-tickets',
    },
    {
      key: 'complaints',
      tone: 'wait' as const,
      count: waitingComplaints,
      title: t('ui.complaintWaiting'),
      desc: t('ui.complaintWaitingDesc', { count: waitingComplaints }),
      to: '/brand-complaints',
    },
  ].filter((item) => item.count > 0);

  const timeseriesColumns: ColumnsType<TimeSeriesPoint> = [
    {
      title: t('ui.period'),
      dataIndex: 'bucket',
      key: 'bucket',
      render: (bucket: string) => <strong>{bucketLabel(bucket, true)}</strong>,
    },
    {
      title: t('ui.totalOrders'),
      dataIndex: 'orderCount',
      key: 'orderCount',
      align: 'right',
      render: (count: number) => formatNumber(count),
    },
    {
      title: t('ui.totalRevenue'),
      dataIndex: 'revenue',
      key: 'revenue',
      align: 'right',
      render: (rev: string) => <strong>{formatVnd(rev)}</strong>,
    },
  ];

  type BreakdownItem = NonNullable<typeof machineBreakdown>[number];

  const countColumn = (
    key: 'successCount' | 'forfeitedCount' | 'failureCount',
    title: string,
  ): ColumnsType<BreakdownItem>[number] => ({
    title,
    dataIndex: key,
    key,
    align: 'right',
    render: (val: number) => formatNumber(val),
  });

  const breakdownColumns: ColumnsType<BreakdownItem> = [
    {
      title: t('ui.machine'),
      dataIndex: 'displayName',
      key: 'displayName',
      render: (_: unknown, record) => (
        <TwoLine
          main={<Link to={`/machines/${record.machineId}`}>{record.displayName}</Link>}
          sub={
            <>
              {record.serialNumber} · {record.locationName}
              {record.forfeitedAlert && (
                <Tooltip title={t('ui.forfeitedAlertNotice')}>
                  <Typography.Text type="warning" className="dash-flag">
                    <WarningOutlined /> <span>{t('ui.forfeitedAlertShort')}</span>
                  </Typography.Text>
                </Tooltip>
              )}
            </>
          }
        />
      ),
    },
    {
      title: t('ui.dashConnection'),
      dataIndex: 'connectionStatus',
      key: 'connectionStatus',
      render: (status: MachineConnectionStatus, record) => (
        <>
          <Tag color={MACHINE_CONNECTION_COLOR[status]}>
            {codeLabel(t, 'machineStatus', status)}
          </Tag>
          {record.operatingMode !== 'NORMAL' && (
            <Tag color={MACHINE_MODE_COLOR[record.operatingMode as MachineOperatingMode]}>
              {codeLabel(t, 'machineOperatingMode', record.operatingMode)}
            </Tag>
          )}
        </>
      ),
    },
    ...(machineView === 'table'
      ? [
          countColumn('successCount', t('ui.successDispenses')),
          countColumn('forfeitedCount', t('ui.forfeitedOrders')),
          countColumn('failureCount', t('ui.techFailures')),
        ]
      : [
          {
            title: t('ui.dashOutcomeColumn'),
            key: 'outcome',
            width: '26%',
            render: (_: unknown, m: BreakdownItem) => (
              <ShareBar
                series={outcomeSeries}
                values={{
                  success: m.successCount,
                  forfeited: m.forfeitedCount,
                  failure: m.failureCount,
                }}
                formatCount={(v) => formatNumber(v)}
                formatShare={formatPercent}
                emptyLabel={t('ui.chartNoOrders')}
              />
            ),
          },
        ]),
    {
      title: t('ui.dashOrdersShort'),
      dataIndex: 'totalPaidOrders',
      key: 'totalPaidOrders',
      align: 'right',
      render: (val: number) => formatNumber(val),
      sorter: (a, b) => a.totalPaidOrders - b.totalPaidOrders,
    },
    {
      title: t('ui.dashSuccessShort'),
      dataIndex: 'successRate',
      key: 'successRate',
      align: 'right',
      render: (rate: number, m) =>
        m.totalPaidOrders > 0 ? <strong>{formatPercent(rate)}</strong> : '—',
      sorter: (a, b) => a.successRate - b.successRate,
    },
  ];

  const loadingTotals = isPlatformUser ? loadingPlatform : loadingTimeseries;
  const timeseriesCard = (
    <PageCard
      lead={t(isPlatformUser ? 'ui.dashPlatformLead' : 'ui.dashBrandLead')}
      actions={
        <>
          <Segmented<Metric>
            aria-label={t('ui.chartMetric')}
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'revenue', label: t('ui.chartRevenue') },
              { value: 'orders', label: t('ui.chartOrders') },
            ]}
          />
          <Segmented<Granularity>
            aria-label={t('ui.period')}
            value={granularity}
            onChange={setGranularity}
            options={[
              { value: 'DAY', label: t('ui.day') },
              { value: 'WEEK', label: t('ui.week') },
              { value: 'MONTH', label: t('ui.month') },
            ]}
          />
          <ViewToggle value={timeseriesView} onChange={setTimeseriesView} />
        </>
      }
    >
      <div className="dash-metrics">
        <div>
          <Statistic
            title={t('ui.totalRevenue')}
            value={totalRevenue}
            groupSeparator="."
            suffix="VND"
            loading={loadingTotals}
          />
          {granularity === 'DAY' && peakDay && (
            <Typography.Text type="secondary">
              {t('ui.dashPeakOn', { date: bucketLabel(peakDay.bucket) })}
            </Typography.Text>
          )}
        </div>
        <div>
          <Statistic
            title={t('ui.totalOrders')}
            value={totalOrders}
            groupSeparator="."
            loading={loadingTotals}
          />
          {isPlatformUser && expiredOrders > 0 && (
            <Typography.Text type="secondary">
              {t('ui.dashExpiredOrders', { count: formatNumber(expiredOrders) })}
            </Typography.Text>
          )}
        </div>
      </div>
      {timeseriesView === 'table' ? (
        <Table<TimeSeriesPoint>
          rowKey="bucket"
          size="small"
          columns={timeseriesColumns}
          dataSource={timeseriesPoints}
          loading={loadingTimeseries}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
        />
      ) : (
        <div className="dash-body">
          {loadingTimeseries ? (
            <Skeleton active paragraph={{ rows: 6 }} />
          ) : timeseriesChartData.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ui.chartNoOrders')} />
          ) : (
            <TimeSeriesChart
              data={timeseriesChartData}
              seriesName={metric === 'revenue' ? t('ui.chartRevenue') : t('ui.chartOrders')}
              formatValue={metric === 'revenue' ? formatVnd : (v) => formatNumber(v)}
              formatTick={(v) => formatCompact(v, locale)}
              ariaLabel={`${t('ui.revenueTimeseries')} — ${
                metric === 'revenue' ? t('ui.chartRevenue') : t('ui.chartOrders')
              }`}
            />
          )}
        </div>
      )}
    </PageCard>
  );

  // Kết quả xịt theo máy (FR-RPT-04, ADR-0015): khách bỏ lượt tách riêng khỏi lỗi kỹ thuật.
  const machinesCard = (
    <PageCard>
      <div className="dash-figure">
        <div>
          <div className="dash-figure-title">{t('ui.dashMachinesTitle')}</div>
          <Statistic
            value={totalMachines > 0 ? onlineMachines : '—'}
            suffix={t('ui.dashMachinesOnline', { total: totalMachines })}
            loading={loadingPlatform}
          />
        </div>
        <div className="page-lead-actions">
          {machineView === 'chart' && <ShareLegend series={outcomeSeries} />}
          <ViewToggle value={machineView} onChange={setMachineView} />
        </div>
      </div>
      <Table<BreakdownItem>
        rowKey="machineId"
        columns={breakdownColumns}
        dataSource={sortedMachines}
        loading={loadingPlatform}
        pagination={{ pageSize: 6, hideOnSinglePage: true }}
      />
      <div className="page-foot">
        <span>{t('ui.dashMachinesSorted')}</span>
        <Link to="/machines">
          {t('ui.dashMachinesAll')} <RightOutlined />
        </Link>
      </div>
    </PageCard>
  );

  const outcomeCard = (
    <PageCard>
      <div className="dash-figure">
        <div>
          <div className="dash-figure-title">{t('ui.dashOutcomeTitle')}</div>
          <Statistic
            value={formatPercent(dispense?.successRate ?? 0)}
            suffix={t('ui.dashSuccessSuffix')}
            loading={loadingPlatform}
          />
        </div>
        <Segmented<OutcomeView>
          aria-label={t('ui.dashOutcomeTitle')}
          value={outcomeView}
          onChange={setOutcomeView}
          options={[
            { value: 'outcome', label: t('ui.dashOutcomeView') },
            { value: 'status', label: t('ui.ordersByStatus') },
          ]}
        />
      </div>
      <div className="dash-body is-tight">
        {loadingPlatform ? (
          <Skeleton active paragraph={{ rows: 5 }} />
        ) : outcomeView === 'status' ? (
          ordersByStatus.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ui.chartNoOrders')} />
          ) : (
            <RankedBars
              data={ordersByStatus}
              formatValue={(v) => formatNumber(v)}
              ariaLabel={t('ui.ordersByStatus')}
            />
          )
        ) : (
          <>
            <ShareBar
              tall
              series={outcomeSeries}
              values={outcomeTotals}
              formatCount={(v) => formatNumber(v)}
              formatShare={formatPercent}
              emptyLabel={t('ui.chartNoOrders')}
            />
            <ul className="dash-outcome">
              {outcomeSeries.map((s) => (
                <li key={s.key}>
                  <i className="chart-swatch" style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <strong>{formatNumber(outcomeTotals[s.key])}</strong>
                  <span>
                    {outcomeTotal > 0 ? formatPercent(outcomeTotals[s.key] / outcomeTotal) : '—'}
                  </span>
                </li>
              ))}
            </ul>
            <p className="dash-note">{t('ui.dashOutcomeNote')}</p>
          </>
        )}
      </div>
    </PageCard>
  );

  return (
    <Page>
      <PageHead
        title={t(overview.title)}
        extra={
          canSeeTimeseries && (
            <>
              <Segmented<Preset>
                aria-label={t('ui.period')}
                value={preset}
                onChange={handleDatePreset}
                options={[
                  { value: '0', label: t('ui.today') },
                  { value: '7', label: t('ui.last7Days') },
                  { value: '30', label: t('ui.last30Days') },
                  { value: 'all', label: t('ui.allTime') },
                ]}
              />
              <RangePicker
                value={
                  dateRange[0] && dateRange[1] ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null
                }
                onChange={(dates) => {
                  if (dates?.[0] && dates[1]) {
                    setPreset('custom');
                    setDateRange([dates[0].format('YYYY-MM-DD'), dates[1].format('YYYY-MM-DD')]);
                  } else {
                    handleDatePreset('all');
                  }
                }}
              />
              <Tooltip title={t('ui.refresh')}>
                <Button
                  icon={<ReloadOutlined />}
                  aria-label={t('ui.refresh')}
                  onClick={() => {
                    void refetchPlatform();
                    void refetchTimeseries();
                  }}
                  loading={loadingPlatform || loadingTimeseries}
                />
              </Tooltip>
            </>
          )
        }
      />

      {isBrandAdmin && myBrand && (
        <LegalStatusAlert
          brand={myBrand}
          action={
            <Link to={`/brand-profile#${LEGAL_PROFILE_ANCHOR}`}>
              <Button type="primary">{t('ui.brandLegalDeclareNow')}</Button>
            </Link>
          }
        />
      )}

      {isBrandAdmin && hasSlot === false && (
        <Card variant="borderless">
          <Result
            icon={<AppstoreAddOutlined />}
            title={t('ui.dashboardNoSlotTitle')}
            subTitle={t('ui.dashboardNoSlotDesc')}
            extra={
              <Link to="/rentals/available">
                <Button type="primary" size="large" icon={<AppstoreAddOutlined />}>
                  {t('ui.dashboardRentNow')}
                </Button>
              </Link>
            }
          />
        </Card>
      )}

      {isPlatformUser && (
        <div className="dash-grid">
          {timeseriesCard}
          <TodoCard items={todos} loading={loadingPlatform} />
          {machinesCard}
          {outcomeCard}
        </div>
      )}

      {isInventoryUser && <InventoryReportTab lead={t(overview.subtitle)} />}

      {/* Thương hiệu: chỉ có diễn biến doanh thu, trải hết chiều ngang. */}
      {canSeeTimeseries && !isPlatformUser && timeseriesCard}
    </Page>
  );
}
