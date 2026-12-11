import {
  AlertOutlined,
  AppstoreAddOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  LineChartOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  ToolOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Empty,
  Radio,
  Result,
  Row,
  Segmented,
  Skeleton,
  Space,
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
import { useAuth } from '@/shared/auth';
import {
  CHART_OUTCOME_COLORS,
  RankedBars,
  StackedShareBars,
  TimeSeriesChart,
  type StackedSeries,
} from '@/shared/charts';
import { codeLabel } from '@/shared/codes';
import { MACHINE_CONNECTION_COLOR, MACHINE_MODE_COLOR } from '@/shared/status-colors';
import { formatCompact, formatNumber, formatPercent, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import { useBrandComplaints } from '@/routes/brand-complaints/api';
import { useMyBrand } from '@/routes/brand-profile/api';
import { LEGAL_PROFILE_ANCHOR } from '@/routes/brand-profile/legal';
import { PORTAL_OVERVIEW, portalOf } from '@/app/portal';
import { LegalStatusAlert } from '@/routes/brand-profile/LegalStatusAlert';
import { InventoryReportTab } from '@/routes/shipments/InventoryReportTab';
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

/** Nút gạt Biểu đồ | Bảng: biểu đồ để thấy xu hướng, bảng để đọc từng con số. */
function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  const { t } = useI18n();
  return (
    <Segmented<ViewMode>
      size="small"
      aria-label={t('ui.chartViewMode')}
      value={value}
      onChange={onChange}
      options={[
        { value: 'chart', label: t('ui.chartView'), icon: <BarChartOutlined /> },
        { value: 'table', label: t('ui.tableView') },
      ]}
    />
  );
}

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
  const waitingComplaints =
    useBrandComplaints({ page: 1, pageSize: 1, status: 'OPEN' }, isSuperAdmin).data?.meta.total ??
    0;

  const [dateRange, setDateRange] = useState<[string | undefined, string | undefined]>([
    dayjs().subtract(29, 'day').format('YYYY-MM-DD'),
    dayjs().format('YYYY-MM-DD'),
  ]);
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
  const offlineMachines = platformData?.machinesByConnectionStatus?.['OFFLINE'] ?? 0;
  const totalMachines = Object.values(platformData?.machinesByConnectionStatus ?? {}).reduce(
    (acc, count) => acc + count,
    0,
  );

  const handleDatePreset = (days: number | 'all') => {
    if (days === 'all') {
      setDateRange([undefined, undefined]);
    } else if (days === 0) {
      const today = dayjs().format('YYYY-MM-DD');
      setDateRange([today, today]);
    } else {
      setDateRange([
        dayjs()
          .subtract(days - 1, 'day')
          .format('YYYY-MM-DD'),
        dayjs().format('YYYY-MM-DD'),
      ]);
    }
  };

  const [metric, setMetric] = useState<Metric>('revenue');
  const [timeseriesView, setTimeseriesView] = useState<ViewMode>('chart');
  const [machineView, setMachineView] = useState<ViewMode>('chart');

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
  }));

  const ordersByStatus = Object.entries(orders?.byStatus ?? {})
    // Chỉ vẽ trạng thái có đơn và có nhãn tiếng Việt — không bao giờ hiện mã trạng thái thô.
    .filter(([status, count]) => count > 0 && status in ORDER_STATUS_LABEL)
    .map(([status, count]) => ({
      key: status,
      label: t(ORDER_STATUS_LABEL[status as OrderStatus]),
      value: count,
    }));

  const outcomeSeries: StackedSeries<Outcome>[] = [
    { key: 'success', label: t('ui.successDispenses'), color: CHART_OUTCOME_COLORS.success },
    { key: 'forfeited', label: t('ui.forfeitedOrders'), color: CHART_OUTCOME_COLORS.forfeited },
    { key: 'failure', label: t('ui.techFailures'), color: CHART_OUTCOME_COLORS.failure },
  ];
  const outcomeRows = [...machineBreakdown]
    .sort((a, b) => b.totalPaidOrders - a.totalPaidOrders)
    .map((m) => ({
      key: m.machineId,
      label: m.displayName,
      sublabel: (
        <>
          {m.serialNumber} · {m.locationName}
          {m.forfeitedAlert && (
            <Typography.Text type="warning" className="chart-row-flag">
              <WarningOutlined /> {t('ui.forfeitedAlertShort')}
            </Typography.Text>
          )}
        </>
      ),
      values: { success: m.successCount, forfeited: m.forfeitedCount, failure: m.failureCount },
      endLabel: formatPercent(m.successRate),
    }));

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

  const breakdownColumns: ColumnsType<BreakdownItem> = [
    {
      title: t('ui.machine'),
      dataIndex: 'displayName',
      key: 'displayName',
      render: (_: unknown, record) => (
        <div>
          <span style={{ fontWeight: 600 }}>{record.displayName}</span>
          <Typography.Text type="secondary" className="table-subline">
            {record.serialNumber} · {record.locationName}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: t('ui.connectionStatus'),
      dataIndex: 'connectionStatus',
      key: 'connectionStatus',
      render: (status: MachineConnectionStatus) => (
        <Tag color={MACHINE_CONNECTION_COLOR[status]}>{codeLabel(t, 'machineStatus', status)}</Tag>
      ),
    },
    {
      title: t('ui.operatingMode'),
      dataIndex: 'operatingMode',
      key: 'operatingMode',
      render: (mode: MachineOperatingMode) => (
        <Tag color={MACHINE_MODE_COLOR[mode]}>{codeLabel(t, 'machineOperatingMode', mode)}</Tag>
      ),
    },
    {
      title: t('ui.paidOrders'),
      dataIndex: 'totalPaidOrders',
      key: 'totalPaidOrders',
      align: 'right',
      render: (val: number) => formatNumber(val),
      sorter: (a, b) => a.totalPaidOrders - b.totalPaidOrders,
    },
    {
      title: t('ui.successDispenses'),
      dataIndex: 'successCount',
      key: 'successCount',
      align: 'right',
      render: (val: number) => formatNumber(val),
    },
    {
      title: (
        <span>
          {t('ui.forfeitedOrders')}{' '}
          <Tooltip title={t('ui.forfeitedNotice')}>
            <QuestionCircleOutlined />
          </Tooltip>
        </span>
      ),
      dataIndex: 'forfeitedCount',
      key: 'forfeitedCount',
      align: 'right',
      render: (val: number) => formatNumber(val),
    },
    {
      title: t('ui.techFailures'),
      dataIndex: 'failureCount',
      key: 'failureCount',
      align: 'right',
      render: (val: number) =>
        val > 0 ? <Typography.Text type="danger">{formatNumber(val)}</Typography.Text> : '0',
    },
    {
      title: t('ui.dispenseSuccessRate'),
      dataIndex: 'successRate',
      key: 'successRate',
      align: 'right',
      render: (rate: number) => <strong>{formatPercent(rate)}</strong>,
      sorter: (a, b) => a.successRate - b.successRate,
    },
    {
      title: t('ui.forfeitedRate'),
      dataIndex: 'forfeitedRate',
      key: 'forfeitedRate',
      align: 'right',
      render: (rate: number, record) =>
        record.forfeitedAlert ? (
          <Tooltip title={t('ui.forfeitedAlertNotice')}>
            <Typography.Text type="warning" strong>
              <WarningOutlined /> {formatPercent(rate)}
            </Typography.Text>
          </Tooltip>
        ) : (
          formatPercent(rate)
        ),
      sorter: (a, b) => a.forfeitedRate - b.forfeitedRate,
    },
  ];

  const timeseriesCard = (
    <Card
      title={
        <Space>
          <LineChartOutlined />
          <span>{t('ui.revenueTimeseries')}</span>
        </Space>
      }
      style={{ height: '100%' }}
    >
      <div className="chart-toolbar">
        <Space wrap size={8}>
          <Segmented<Metric>
            size="small"
            aria-label={t('ui.chartMetric')}
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'revenue', label: t('ui.chartRevenue') },
              { value: 'orders', label: t('ui.chartOrders') },
            ]}
          />
          <Segmented<Granularity>
            size="small"
            aria-label={t('ui.period')}
            value={granularity}
            onChange={setGranularity}
            options={[
              { value: 'DAY', label: t('ui.day') },
              { value: 'WEEK', label: t('ui.week') },
              { value: 'MONTH', label: t('ui.month') },
            ]}
          />
        </Space>
        <ViewToggle value={timeseriesView} onChange={setTimeseriesView} />
      </div>
      {timeseriesView === 'table' ? (
        <Table<TimeSeriesPoint>
          rowKey="bucket"
          size="small"
          columns={timeseriesColumns}
          dataSource={timeseriesPoints}
          loading={loadingTimeseries}
          pagination={{ pageSize: 15, showSizeChanger: true }}
        />
      ) : loadingTimeseries ? (
        <Skeleton active paragraph={{ rows: 5 }} />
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
    </Card>
  );

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <Card size="small">
        <Row justify="space-between" align="middle" gutter={[16, 16]}>
          <Col>
            <Typography.Title level={3} style={{ margin: 0 }}>
              {t(overview.title)}
            </Typography.Title>
            <Typography.Text type="secondary">{t(overview.subtitle)}</Typography.Text>
          </Col>
          {canSeeTimeseries && (
            <Col>
              <Space wrap>
                <Radio.Group
                  defaultValue="30"
                  onChange={(e) =>
                    handleDatePreset(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                >
                  <Radio.Button value="0">{t('ui.today')}</Radio.Button>
                  <Radio.Button value="7">{t('ui.last7Days')}</Radio.Button>
                  <Radio.Button value="30">{t('ui.last30Days')}</Radio.Button>
                  <Radio.Button value="all">{t('ui.allTime')}</Radio.Button>
                </Radio.Group>
                <RangePicker
                  value={
                    dateRange[0] && dateRange[1] ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null
                  }
                  onChange={(dates) => {
                    if (dates && dates[0] && dates[1]) {
                      setDateRange([dates[0].format('YYYY-MM-DD'), dates[1].format('YYYY-MM-DD')]);
                    } else {
                      setDateRange([undefined, undefined]);
                    }
                  }}
                />
                <Button
                  icon={<ReloadOutlined />}
                  onClick={() => {
                    void refetchPlatform();
                    void refetchTimeseries();
                  }}
                  loading={loadingPlatform || loadingTimeseries}
                >
                  {t('ui.refresh')}
                </Button>
              </Space>
            </Col>
          )}
        </Row>
      </Card>

      {isSuperAdmin && waitingComplaints > 0 && (
        <Alert
          type="warning"
          showIcon
          title={t('ui.complaintWaiting')}
          description={t('ui.complaintWaitingDesc', { count: waitingComplaints })}
          action={
            <Link to="/brand-complaints">
              <Button>{t('ui.complaintOpenList')}</Button>
            </Link>
          }
        />
      )}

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
        <Card>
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
        <>
          {/* Thẻ số liệu một màu: con số là nội dung chính, biểu tượng chỉ để nhận diện. */}
          <Row gutter={[16, 16]}>
            <Col xs={12} xl={6}>
              <Card className="dash-stat">
                <Statistic
                  title={t('ui.totalRevenue')}
                  value={orders ? formatVnd(orders.revenue) : '—'}
                  prefix={<DollarOutlined />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
            <Col xs={12} xl={6}>
              <Card className="dash-stat">
                <Statistic
                  title={t('ui.totalOrders')}
                  value={orders?.total ?? 0}
                  groupSeparator="."
                  prefix={<ShoppingCartOutlined />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
            <Col xs={12} xl={6}>
              <Card className="dash-stat">
                <Statistic
                  title={
                    <span>
                      {t('ui.dispenseSuccessRate')}{' '}
                      <Tooltip title={t('ui.forfeitedNotice')}>
                        <QuestionCircleOutlined />
                      </Tooltip>
                    </span>
                  }
                  value={formatPercent(dispense?.successRate ?? 0)}
                  prefix={<CheckCircleOutlined />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
            <Col xs={12} xl={6}>
              <Card className="dash-stat">
                <Statistic
                  title={t('ui.machineStatusOverview')}
                  value={totalMachines > 0 ? `${onlineMachines} / ${totalMachines}` : '—'}
                  suffix={
                    offlineMachines > 0 ? (
                      <Typography.Text type="danger" className="kpi-suffix">
                        {t('ui.machinesOfflineCount', { count: offlineMachines })}
                      </Typography.Text>
                    ) : undefined
                  }
                  prefix={<ShopOutlined />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
          </Row>

          {((platformData?.openAlerts ?? 0) > 0 || (platformData?.openTickets ?? 0) > 0) && (
            <Alert
              type="warning"
              showIcon
              icon={<AlertOutlined />}
              title={
                <Space size="large" wrap>
                  <span>
                    {t('ui.activeIncidents')}: <strong>{platformData?.openAlerts ?? 0}</strong>
                  </span>
                  <span>
                    {t('ui.maintenanceTickets')}: <strong>{platformData?.openTickets ?? 0}</strong>
                  </span>
                </Space>
              }
              action={
                <Link to="/maintenance-tickets">
                  <Button size="small" icon={<ToolOutlined />}>
                    {t('ui.viewMaintenanceTickets')}
                  </Button>
                </Link>
              }
            />
          )}

          <Row gutter={[16, 16]} align="stretch">
            <Col xs={24} xl={16}>
              {timeseriesCard}
            </Col>
            <Col xs={24} xl={8}>
              <Card title={t('ui.ordersByStatus')} style={{ height: '100%' }}>
                {loadingPlatform ? (
                  <Skeleton active paragraph={{ rows: 5 }} />
                ) : ordersByStatus.length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ui.chartNoOrders')} />
                ) : (
                  <RankedBars
                    data={ordersByStatus}
                    formatValue={(v) => formatNumber(v)}
                    ariaLabel={t('ui.ordersByStatus')}
                  />
                )}
              </Card>
            </Col>
          </Row>

          {/* Kết quả xịt theo máy (FR-RPT-04, ADR-0015): khách bỏ lượt tách riêng khỏi lỗi kỹ thuật. */}
          <Card title={t('ui.machineOutcomeTable')}>
            <div className="chart-toolbar">
              <Typography.Text type="secondary">{t('ui.machineOutcomeHint')}</Typography.Text>
              <ViewToggle value={machineView} onChange={setMachineView} />
            </div>
            {machineView === 'table' ? (
              <Table<BreakdownItem>
                rowKey="machineId"
                size="small"
                columns={breakdownColumns}
                dataSource={machineBreakdown}
                loading={loadingPlatform}
                pagination={{ pageSize: 10, showSizeChanger: true }}
                scroll={{ x: 'max-content' }}
              />
            ) : loadingPlatform ? (
              <Skeleton active paragraph={{ rows: 4 }} />
            ) : outcomeRows.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <StackedShareBars
                series={outcomeSeries}
                rows={outcomeRows}
                formatCount={(v) => formatNumber(v)}
                formatShare={formatPercent}
                emptyLabel={t('ui.chartNoOrders')}
                ariaLabel={t('ui.machineOutcomeTable')}
              />
            )}
          </Card>
        </>
      )}

      {isInventoryUser && (
        <Card>
          <InventoryReportTab />
        </Card>
      )}

      {/* Thương hiệu: chỉ có diễn biến doanh thu, trải hết chiều ngang. */}
      {canSeeTimeseries && !isPlatformUser && timeseriesCard}
    </Space>
  );
}
