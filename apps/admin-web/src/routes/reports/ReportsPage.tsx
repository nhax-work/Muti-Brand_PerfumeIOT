import { BarChartOutlined, DashboardOutlined, TrophyOutlined } from '@ant-design/icons';
import {
  Alert,
  Card,
  Col,
  DatePicker,
  Row,
  Segmented,
  Select,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { useAuth } from '@/shared/auth';
import { type CsvColumn, ExportCsvButton } from '@/shared/csv';
import { formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  type MachineUptimeItem,
  type ProductRankingItem,
  type RentalSalesGroupBy,
  type RentalSalesReport,
  useLocationOptions,
  useMachineOptions,
  useMachineUptime,
  useProductRanking,
  useRentalSales,
} from './api';

type Range = readonly [string, string] | undefined;

/** Khoảng ngày chọn trên lịch → `[from, to)` ISO: từ đầu ngày đầu tới đầu ngày sau ngày cuối. */
function RangeFilter({ onChange }: { onChange: (range: Range) => void }) {
  return (
    <DatePicker.RangePicker
      onChange={(dates) =>
        onChange(
          dates?.[0] && dates[1]
            ? [
                dates[0].startOf('day').toISOString(),
                dates[1].add(1, 'day').startOf('day').toISOString(),
              ]
            : undefined,
        )
      }
    />
  );
}

/**
 * Báo cáo (FR-RPT-06, FR-RPT-13, FR-SLT-47). Xếp hạng sản phẩm cho Super Admin và Brand Admin — Brand Admin chỉ
 * nhận sản phẩm của mình, máy chủ lọc (FR-RPT-10). Doanh thu bán gói chỉ Super Admin (`revenue.manage`,
 * FR-RPT-15). Thời gian chạy/ngừng theo máy chỉ tài khoản nền tảng (FR-RPT-13). Mỗi bảng có nút xuất CSV
 * đúng dữ liệu đang hiện (FR-RPT-14). Mọi con số do máy chủ tính (FE5).
 */
export default function ReportsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const can = (permission: string) => user?.permissions.includes(permission) ?? false;
  const isPlatform = user?.brandId == null;

  const tabs = [
    ...(can('report.brand')
      ? [
          {
            key: 'ranking',
            label: (
              <span>
                <TrophyOutlined /> {t('ui.productRanking')}
              </span>
            ),
            children: <RankingTab isPlatform={isPlatform} />,
          },
        ]
      : []),
    ...(can('revenue.manage') && isPlatform
      ? [
          {
            key: 'rental-sales',
            label: (
              <span>
                <BarChartOutlined /> {t('ui.rentalSales')}
              </span>
            ),
            children: <RentalSalesTab />,
          },
        ]
      : []),
    ...(can('report.platform') && isPlatform
      ? [
          {
            key: 'machine-uptime',
            label: (
              <span>
                <DashboardOutlined /> {t('ui.machineUptime')}
              </span>
            ),
            children: <MachineUptimeTab />,
          },
        ]
      : []),
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN']}>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t('ui.reports')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('ui.reportsSubtitle')}</Typography.Text>
        </div>
        <Card>
          <Tabs items={tabs} />
        </Card>
      </Space>
    </RequireRole>
  );
}

function PlaceFilters({
  machineId,
  locationId,
  onMachine,
  onLocation,
}: {
  machineId: string | undefined;
  locationId: string | undefined;
  onMachine: (id: string | undefined) => void;
  onLocation: (id: string | undefined) => void;
}) {
  const { t } = useI18n();
  const machines = useMachineOptions(true);
  const locations = useLocationOptions(true);
  return (
    <>
      <Select<string>
        style={{ width: 220 }}
        value={machineId ?? 'ALL'}
        showSearch
        optionFilterProp="label"
        onChange={(v) => onMachine(v === 'ALL' ? undefined : v)}
        options={[
          { value: 'ALL', label: t('ui.allMachines') },
          ...(machines.data?.items ?? []).map((m) => ({ value: m.id, label: m.displayName })),
        ]}
      />
      <Select<string>
        style={{ width: 220 }}
        value={locationId ?? 'ALL'}
        showSearch
        optionFilterProp="label"
        onChange={(v) => onLocation(v === 'ALL' ? undefined : v)}
        options={[
          { value: 'ALL', label: t('ui.allLocations') },
          ...(locations.data?.items ?? []).map((l) => ({ value: l.id, label: l.name })),
        ]}
      />
    </>
  );
}

function RankingTab({ isPlatform }: { isPlatform: boolean }) {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>();
  const [machineId, setMachineId] = useState<string | undefined>();
  const [locationId, setLocationId] = useState<string | undefined>();
  const ranking = useProductRanking({ from: range?.[0], to: range?.[1], machineId, locationId });

  const columns: ColumnsType<ProductRankingItem> = [
    { title: '#', key: 'rank', width: 60, render: (_, __, index) => index + 1 },
    { title: t('ui.compensationProduct'), dataIndex: 'productName', key: 'productName' },
    { title: t('ui.rankingSelections'), dataIndex: 'selectionCount', key: 'selections' },
    {
      title: t('ui.rankingImpressions'),
      key: 'impressions',
      render: (_, r) => r.impressionCount ?? 0,
    },
    {
      title: t('ui.rankingConversion'),
      key: 'conversion',
      render: (_, r) =>
        r.impressionCount ? `${Math.round((r.selectionCount / r.impressionCount) * 100)}%` : '—',
    },
    { title: t('ui.rankingOrders'), key: 'orders', render: (_, r) => r.orderCount ?? 0 },
  ];

  const csvColumns: CsvColumn<ProductRankingItem>[] = [
    { header: t('ui.compensationProduct'), value: (r) => r.productName },
    { header: t('ui.rankingSelections'), value: (r) => r.selectionCount },
    { header: t('ui.rankingImpressions'), value: (r) => r.impressionCount ?? 0 },
    {
      header: t('ui.rankingConversion'),
      value: (r) =>
        r.impressionCount ? Math.round((r.selectionCount / r.impressionCount) * 100) : null,
    },
    { header: t('ui.rankingOrders'), value: (r) => r.orderCount ?? 0 },
  ];

  return (
    <>
      <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t('ui.rankingHint')} />
      <Space style={{ marginBottom: 16 }} wrap>
        <RangeFilter onChange={setRange} />
        {isPlatform && (
          <PlaceFilters
            machineId={machineId}
            locationId={locationId}
            onMachine={setMachineId}
            onLocation={setLocationId}
          />
        )}
        <ExportCsvButton
          fileName={t('ui.productRanking')}
          columns={csvColumns}
          rows={ranking.data}
        />
      </Space>
      {ranking.error && <Alert type="error" showIcon message={errorMessage(ranking.error, t)} />}
      <Table
        rowKey="fragranceProductId"
        loading={ranking.isLoading}
        columns={columns}
        dataSource={ranking.data ?? []}
        pagination={false}
        locale={{ emptyText: t('ui.rankingEmpty') }}
      />
    </>
  );
}

const GROUPS: readonly RentalSalesGroupBy[] = ['PACKAGE', 'STORAGE_PLAN', 'MACHINE', 'LOCATION'];

function RentalSalesTab() {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>();
  const [groupBy, setGroupBy] = useState<RentalSalesGroupBy>('PACKAGE');
  const [machineId, setMachineId] = useState<string | undefined>();
  const [locationId, setLocationId] = useState<string | undefined>();
  const sales = useRentalSales(
    { from: range?.[0], to: range?.[1], groupBy, machineId, locationId },
    true,
  );
  const report = sales.data;

  const groupLabel: Record<RentalSalesGroupBy, string> = {
    PACKAGE: t('ui.rentalSalesByPackage'),
    STORAGE_PLAN: t('ui.rentalSalesByPlan'),
    MACHINE: t('ui.rentalSalesByMachine'),
    LOCATION: t('ui.rentalSalesByLocation'),
  };

  const columns: ColumnsType<RentalSalesReport['items'][number]> = [
    { title: groupLabel[groupBy], dataIndex: 'label', key: 'label' },
    { title: t('ui.rentalSalesInvoices'), dataIndex: 'invoiceCount', key: 'invoices' },
    { title: t('ui.rentalSalesRent'), key: 'rent', render: (_, r) => formatVnd(r.rentAmount) },
    {
      title: t('ui.rentalSalesStorage'),
      key: 'storage',
      render: (_, r) => formatVnd(r.storageAmount),
    },
    {
      title: t('ui.rentalSalesGraceFee'),
      key: 'grace',
      render: (_, r) => formatVnd(r.graceFeeAmount),
    },
    {
      title: t('ui.rentalSalesTotal'),
      key: 'total',
      render: (_, r) => <Typography.Text strong>{formatVnd(r.totalAmount)}</Typography.Text>,
    },
  ];

  const csvColumns: CsvColumn<RentalSalesReport['items'][number]>[] = [
    { header: groupLabel[groupBy], value: (r) => r.label },
    { header: t('ui.rentalSalesInvoices'), value: (r) => r.invoiceCount },
    { header: t('ui.rentalSalesRent'), value: (r) => Number(r.rentAmount) },
    { header: t('ui.rentalSalesStorage'), value: (r) => Number(r.storageAmount) },
    { header: t('ui.rentalSalesGraceFee'), value: (r) => Number(r.graceFeeAmount) },
    { header: t('ui.rentalSalesTotal'), value: (r) => Number(r.totalAmount) },
  ];

  return (
    <>
      <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t('ui.rentalSalesHint')} />
      <Space style={{ marginBottom: 16 }} wrap>
        <RangeFilter onChange={setRange} />
        <PlaceFilters
          machineId={machineId}
          locationId={locationId}
          onMachine={setMachineId}
          onLocation={setLocationId}
        />
        <Segmented<RentalSalesGroupBy>
          value={groupBy}
          onChange={setGroupBy}
          options={GROUPS.map((g) => ({ value: g, label: groupLabel[g] }))}
        />
        <ExportCsvButton
          fileName={`${t('ui.rentalSales')} - ${groupLabel[groupBy]}`}
          columns={csvColumns}
          rows={report?.items}
        />
      </Space>
      {sales.error && <Alert type="error" showIcon message={errorMessage(sales.error, t)} />}
      {report && (
        <>
          <Typography.Paragraph type="secondary">
            {t('ui.revenuePeriod', {
              from: new Date(report.from).toLocaleDateString('vi-VN'),
              to: new Date(new Date(report.to).getTime() - 1).toLocaleDateString('vi-VN'),
            })}
          </Typography.Paragraph>
          <Row gutter={16} style={{ marginBottom: 16 }}>
            <Col xs={24} md={6}>
              <Statistic
                title={t('ui.rentalSalesTotal')}
                value={formatVnd(report.totals.totalAmount)}
              />
            </Col>
            <Col xs={24} md={6}>
              <Statistic
                title={t('ui.rentalSalesRent')}
                value={formatVnd(report.totals.rentAmount)}
              />
            </Col>
            <Col xs={24} md={6}>
              <Statistic
                title={t('ui.rentalSalesStorage')}
                value={formatVnd(report.totals.storageAmount)}
              />
            </Col>
            <Col xs={24} md={6}>
              <Statistic
                title={t('ui.rentalSalesGraceFee')}
                value={formatVnd(report.totals.graceFeeAmount)}
              />
            </Col>
          </Row>
        </>
      )}
      <Table
        rowKey="key"
        loading={sales.isLoading}
        columns={columns}
        dataSource={report?.items ?? []}
        pagination={false}
        locale={{ emptyText: t('ui.rentalSalesEmpty') }}
      />
    </>
  );
}

/** Phút → "12 giờ 5 phút" theo ngôn ngữ đang dùng. */
function useDuration() {
  const { t } = useI18n();
  return (minutes: number) =>
    t('ui.durationHoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

/**
 * FR-RPT-13 (ADR-0038 mục 6.1): mỗi máy một dòng — tỷ lệ sẵn sàng, thời gian bán được, mất kết nối, bảo
 * trì, vô hiệu hóa, số cảnh báo theo mức độ và số phiếu bảo trì. Bỏ trống khoảng thì máy chủ lấy 30 ngày
 * gần nhất.
 */
function MachineUptimeTab() {
  const { t } = useI18n();
  const duration = useDuration();
  const [range, setRange] = useState<Range>();
  const [locationId, setLocationId] = useState<string | undefined>();
  const locations = useLocationOptions(true);
  const uptime = useMachineUptime({ from: range?.[0], to: range?.[1], locationId }, true);
  const report = uptime.data;

  const columns: ColumnsType<MachineUptimeItem> = [
    {
      title: t('ui.machine'),
      key: 'machine',
      render: (_, r) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text strong>{r.displayName}</Typography.Text>
          <Typography.Text type="secondary">
            {r.serialNumber} · {r.locationName}
          </Typography.Text>
          {r.decommissionedAt && <Tag>{t('ui.uptimeDecommissioned')}</Tag>}
        </Space>
      ),
    },
    {
      title: t('ui.uptimeAvailability'),
      key: 'availability',
      render: (_, r) =>
        r.availabilityPercent === null ? (
          '—'
        ) : (
          <Typography.Text strong>{r.availabilityPercent}%</Typography.Text>
        ),
    },
    {
      title: t('ui.uptimeSellable'),
      key: 'sellable',
      render: (_, r) => duration(r.sellableMinutes),
    },
    { title: t('ui.uptimeOffline'), key: 'offline', render: (_, r) => duration(r.offlineMinutes) },
    {
      title: t('ui.uptimeMaintenance'),
      key: 'maintenance',
      render: (_, r) => duration(r.maintenanceMinutes),
    },
    {
      title: t('ui.uptimeDisabled'),
      key: 'disabled',
      render: (_, r) => duration(r.disabledMinutes),
    },
    {
      title: t('ui.uptimeAlerts'),
      key: 'alerts',
      render: (_, r) => (
        <Space size={4} wrap>
          <Tag color="red">{t('ui.uptimeAlertCritical', { count: r.alertCounts.CRITICAL })}</Tag>
          <Tag color="orange">{t('ui.uptimeAlertHigh', { count: r.alertCounts.HIGH })}</Tag>
          <Tag color="gold">{t('ui.uptimeAlertWarning', { count: r.alertCounts.WARNING })}</Tag>
          <Tag>{t('ui.uptimeAlertInfo', { count: r.alertCounts.INFO })}</Tag>
        </Space>
      ),
    },
    { title: t('ui.uptimeTickets'), dataIndex: 'ticketCount', key: 'tickets' },
  ];

  // CSV giữ số phút để Excel cộng được; tiêu đề ghi rõ đơn vị.
  const csvColumns: CsvColumn<MachineUptimeItem>[] = [
    { header: t('ui.machine'), value: (r) => r.displayName },
    { header: t('ui.uptimeSerial'), value: (r) => r.serialNumber },
    { header: t('ui.uptimeLocation'), value: (r) => r.locationName },
    { header: t('ui.uptimeDecommissionedAt'), value: (r) => r.decommissionedAt },
    { header: t('ui.uptimeAvailabilityCsv'), value: (r) => r.availabilityPercent },
    { header: t('ui.uptimePeriodCsv'), value: (r) => r.periodMinutes },
    { header: t('ui.uptimeSellableCsv'), value: (r) => r.sellableMinutes },
    { header: t('ui.uptimeOfflineCsv'), value: (r) => r.offlineMinutes },
    { header: t('ui.uptimeMaintenanceCsv'), value: (r) => r.maintenanceMinutes },
    { header: t('ui.uptimeDisabledCsv'), value: (r) => r.disabledMinutes },
    { header: 'CRITICAL', value: (r) => r.alertCounts.CRITICAL },
    { header: 'HIGH', value: (r) => r.alertCounts.HIGH },
    { header: 'WARNING', value: (r) => r.alertCounts.WARNING },
    { header: 'INFO', value: (r) => r.alertCounts.INFO },
    { header: t('ui.uptimeTickets'), value: (r) => r.ticketCount },
  ];

  return (
    <>
      <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t('ui.uptimeHint')} />
      <Space style={{ marginBottom: 16 }} wrap>
        <RangeFilter onChange={setRange} />
        <Select<string>
          style={{ width: 220 }}
          value={locationId ?? 'ALL'}
          showSearch
          optionFilterProp="label"
          onChange={(v) => setLocationId(v === 'ALL' ? undefined : v)}
          options={[
            { value: 'ALL', label: t('ui.allLocations') },
            ...(locations.data?.items ?? []).map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
        <ExportCsvButton
          fileName={t('ui.machineUptime')}
          columns={csvColumns}
          rows={report?.items}
        />
      </Space>
      {uptime.error && <Alert type="error" showIcon message={errorMessage(uptime.error, t)} />}
      {report && (
        <Typography.Paragraph type="secondary">
          {t('ui.revenuePeriod', {
            from: new Date(report.from).toLocaleString('vi-VN'),
            to: new Date(report.to).toLocaleString('vi-VN'),
          })}
        </Typography.Paragraph>
      )}
      <Table
        rowKey="machineId"
        loading={uptime.isLoading}
        columns={columns}
        dataSource={report?.items ?? []}
        pagination={false}
        scroll={{ x: true }}
        locale={{ emptyText: t('ui.uptimeEmpty') }}
      />
    </>
  );
}
