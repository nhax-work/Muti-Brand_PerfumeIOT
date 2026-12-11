import {
  AlertOutlined,
  AppstoreAddOutlined,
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
  Radio,
  Result,
  Row,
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
import type { MachineConnectionStatus, MachineOperatingMode } from '@scentstation/contracts';
import { useAuth } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { MACHINE_CONNECTION_COLOR, MACHINE_MODE_COLOR } from '@/shared/status-colors';
import { formatNumber, formatPercent, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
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

const { RangePicker } = DatePicker;

export default function DashboardPage() {
  const { t } = useI18n();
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
  const [granularity, setGranularity] = useState<'DAY' | 'WEEK' | 'MONTH'>('DAY');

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

  const timeseriesPoints = useMemo(() => timeseriesData ?? [], [timeseriesData]);

  const timeseriesColumns: ColumnsType<TimeSeriesPoint> = [
    {
      title: t('ui.period'),
      dataIndex: 'bucket',
      key: 'bucket',
      render: (bucket: string) => (
        <strong>{dayjs(bucket).format(granularity === 'MONTH' ? 'MM/YYYY' : 'DD/MM/YYYY')}</strong>
      ),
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
      render: (rev: string) => (
        <span style={{ fontWeight: 600, color: '#3f8600' }}>{formatVnd(rev)}</span>
      ),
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
      title: (
        <span>
          {t('ui.successDispenses')}{' '}
          <Tooltip title={t('ui.forfeitedNotice')}>
            <QuestionCircleOutlined />
          </Tooltip>
        </span>
      ),
      dataIndex: 'successCount',
      key: 'successCount',
      align: 'right',
      render: (val: number) => <span style={{ color: '#3f8600' }}>{formatNumber(val)}</span>,
    },
    {
      title: (
        <span>
          {t('ui.forfeitedOrders')}{' '}
          <Tooltip title={t('ui.forfeitedAlertNotice')}>
            <WarningOutlined style={{ color: '#faad14' }} />
          </Tooltip>
        </span>
      ),
      dataIndex: 'forfeitedCount',
      key: 'forfeitedCount',
      align: 'right',
      render: (val: number, record) => (
        <Space>
          <span>{formatNumber(val)}</span>
          {record.forfeitedAlert && (
            <Tag color="warning" icon={<AlertOutlined />}>
              &gt;10%
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: t('ui.techFailures'),
      dataIndex: 'failureCount',
      key: 'failureCount',
      align: 'right',
      render: (val: number) => (
        <span style={{ color: val > 0 ? '#cf1322' : '#888' }}>{formatNumber(val)}</span>
      ),
    },
    {
      title: t('ui.dispenseSuccessRate'),
      dataIndex: 'successRate',
      key: 'successRate',
      align: 'right',
      render: (rate: number) => {
        const pct = formatPercent(rate);
        const color = rate >= 0.95 ? '#3f8600' : rate >= 0.8 ? '#faad14' : '#cf1322';
        return <strong style={{ color }}>{pct}</strong>;
      },
      sorter: (a, b) => a.successRate - b.successRate,
    },
    {
      title: t('ui.forfeitedRate'),
      dataIndex: 'forfeitedRate',
      key: 'forfeitedRate',
      align: 'right',
      render: (rate: number, record) => {
        const pct = formatPercent(rate);
        return (
          <span
            style={{
              color: record.forfeitedAlert ? '#cf1322' : '#888',
              fontWeight: record.forfeitedAlert ? 600 : 400,
            }}
          >
            {pct}
          </span>
        );
      },
      sorter: (a, b) => a.forfeitedRate - b.forfeitedRate,
    },
  ];

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      {/* Header Bar */}
      <Card size="small">
        <Row justify="space-between" align="middle" gutter={[16, 16]}>
          <Col>
            <Typography.Title level={4} style={{ margin: 0 }}>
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
          message={t('ui.complaintWaiting')}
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

      {/* Super Admin & Ops Staff KPIs */}
      {isPlatformUser && (
        <>
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic
                  title={t('ui.totalRevenue')}
                  value={orders ? formatVnd(orders.revenue) : '-'}
                  prefix={<DollarOutlined style={{ color: '#52c41a' }} />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic
                  title={t('ui.totalOrders')}
                  value={orders?.total ?? 0}
                  prefix={<ShoppingCartOutlined style={{ color: '#1890ff' }} />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card>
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
                  styles={{
                    content: {
                      color: (dispense?.successRate ?? 0) >= 0.95 ? '#3f8600' : '#faad14',
                    },
                  }}
                  prefix={<CheckCircleOutlined />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card>
                <Statistic
                  title={t('ui.machineStatusOverview')}
                  value={totalMachines > 0 ? `${onlineMachines} / ${totalMachines}` : '-'}
                  suffix={
                    offlineMachines > 0 ? (
                      <Typography.Text type="danger" className="kpi-suffix">
                        {t('ui.machinesOfflineCount', { count: offlineMachines })}
                      </Typography.Text>
                    ) : undefined
                  }
                  prefix={<ShopOutlined style={{ color: '#722ed1' }} />}
                  loading={loadingPlatform}
                />
              </Card>
            </Col>
          </Row>

          {/* Quick Notice Alert if tickets or warnings exist */}
          {((platformData?.openAlerts ?? 0) > 0 || (platformData?.openTickets ?? 0) > 0) && (
            <Alert
              type="warning"
              showIcon
              icon={<AlertOutlined />}
              title={
                <Space size="large">
                  <span>
                    {t('ui.activeIncidents')}: <strong>{platformData?.openAlerts ?? 0}</strong>
                  </span>
                  <span>
                    {t('ui.maintenanceTickets')}: <strong>{platformData?.openTickets ?? 0}</strong>
                  </span>
                  <Link to="/maintenance-tickets">
                    <Button size="small" type="primary" icon={<ToolOutlined />}>
                      {t('ui.viewMaintenanceTickets')}
                    </Button>
                  </Link>
                </Space>
              }
            />
          )}

          {/* Machine Dispense Outcomes Breakdown (FR-RPT-04 & ADR-0015) */}
          <Card
            title={
              <Space>
                <LineChartOutlined />
                <span>{t('ui.machineOutcomeTable')}</span>
              </Space>
            }
          >
            <div style={{ marginBottom: 12 }}>
              <Typography.Text type="secondary">{t('ui.forfeitedNotice')}</Typography.Text>
            </div>
            <Table<BreakdownItem>
              rowKey="machineId"
              columns={breakdownColumns}
              dataSource={machineBreakdown}
              loading={loadingPlatform}
              pagination={{ pageSize: 10, showSizeChanger: true }}
            />
          </Card>
        </>
      )}

      {isInventoryUser && (
        <Card>
          <InventoryReportTab />
        </Card>
      )}

      {/* Orders Timeseries Table for both Platform & Brand Admin */}
      {canSeeTimeseries && (
        <Card
          title={
            <Row justify="space-between" align="middle" style={{ width: '100%' }}>
              <Col>
                <Space>
                  <LineChartOutlined />
                  <span>{t('ui.revenueTimeseries')}</span>
                </Space>
              </Col>
              <Col>
                <Radio.Group
                  value={granularity}
                  onChange={(e) => setGranularity(e.target.value)}
                  size="small"
                >
                  <Radio.Button value="DAY">{t('ui.day')}</Radio.Button>
                  <Radio.Button value="WEEK">{t('ui.week')}</Radio.Button>
                  <Radio.Button value="MONTH">{t('ui.month')}</Radio.Button>
                </Radio.Group>
              </Col>
            </Row>
          }
        >
          <Table<TimeSeriesPoint>
            rowKey="bucket"
            columns={timeseriesColumns}
            dataSource={timeseriesPoints}
            loading={loadingTimeseries}
            pagination={{ pageSize: 15, showSizeChanger: true }}
          />
        </Card>
      )}
    </Space>
  );
}
