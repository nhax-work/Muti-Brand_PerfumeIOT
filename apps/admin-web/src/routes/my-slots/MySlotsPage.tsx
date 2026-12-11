import {
  AppstoreAddOutlined,
  FileTextOutlined,
  InteractionOutlined,
  ReloadOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { MessageKey } from '@scentstation/i18n';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Row,
  Segmented,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { useBrandProducts } from '@/routes/rentals/api';
import { SlotSetupModal } from '@/routes/rentals/SlotSetupModal';
import { formatDate, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { RowActions, type RowAction } from '@/shared/table';
import { CONFIGURE_PARAM, PRODUCT_PARAM } from '@/shared/return-to';
import {
  HELD_STAGES,
  type BrandSlotReportItem,
  type MachineMapSlot,
  type RentalInvoice,
  type RentalInvoiceStage,
  type SlotRental,
  useBrandSlotReport,
  useInvoices,
  useMachineMaps,
  useMyRentals,
} from './api';
import { periodRange, type PeriodKey } from './period';

// Chờ nạp hàng không gắn ở cột Slot: cột "Bán hàng" đã nói điều đó (QUY_TAC_GIAO_DIEN §2.4 cho màu).
const STAGE_TAGS: Partial<Record<RentalInvoiceStage, { color: string; label: MessageKey }>> = {
  ACTIVE: { color: 'green', label: 'ui.stageActive' },
  EXPIRING: { color: 'gold', label: 'ui.stageExpiring' },
  GRACE: { color: 'orange', label: 'ui.stageGrace' },
};

const PERIODS: readonly { value: PeriodKey; label: MessageKey }[] = [
  { value: 'thisMonth', label: 'ui.periodThisMonth' },
  { value: 'lastMonth', label: 'ui.periodLastMonth' },
  { value: 'last30Days', label: 'ui.periodLast30Days' },
  { value: 'all', label: 'ui.periodAll' },
];

/** Một dòng của bảng: hóa đơn đang giữ slot, ghép chi tiết, sơ đồ máy và báo cáo kỳ. */
export interface MySlotRow {
  readonly rental: SlotRental;
  readonly invoice: RentalInvoice | undefined;
  readonly map: MachineMapSlot | undefined;
  readonly report: BrandSlotReportItem | undefined;
}

/**
 * "Slot của tôi" — Brand Admin xem từng slot thương hiệu đang thuê: đang bán hay tạm ngưng, lượt
 * xịt còn lại, số đơn và doanh thu trong kỳ (FR-RPT-08, FR-RPT-12), và đi tới phần cấu hình sản
 * phẩm, giá ở hóa đơn (FR-SLT-27, FR-SLT-08). Mọi số liệu do máy chủ lọc theo thương hiệu
 * (FR-RPT-10); màn hình chỉ ghép và hiển thị (FE5).
 */
export default function MySlotsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [period, setPeriod] = useState<PeriodKey>('thisMonth');
  // `?configure=<hóa đơn>&product=<sản phẩm>`: quay về từ trang tạo sản phẩm hay khai báo gửi hàng —
  // mở lại modal của đúng slot, chọn sẵn sản phẩm vừa tạo.
  const [searchParams, setSearchParams] = useSearchParams();
  const [configuringId, setConfiguringId] = useState<string | null>(() =>
    searchParams.get(CONFIGURE_PARAM),
  );
  const [returned] = useState(() => ({
    rentalId: searchParams.get(CONFIGURE_PARAM),
    productId: searchParams.get(PRODUCT_PARAM) ?? undefined,
  }));
  useEffect(() => {
    if (searchParams.has(CONFIGURE_PARAM)) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);
  const range = useMemo(() => periodRange(period), [period]);

  const rentals = useMyRentals();
  const held = useMemo(
    () => (rentals.data?.items ?? []).filter((r) => r.stage && HELD_STAGES.includes(r.stage)),
    [rentals.data],
  );
  const invoices = useInvoices(held.map((r) => r.id));
  // Sơ đồ máy chỉ có slot đã lắp chai: máy chủ không tính slot chờ nạp hàng là đang khai thác
  // (`brandHoldsSlotNow`) và trả 403 cho thương hiệu chỉ có slot chờ nạp trên máy đó — không hỏi.
  const machineIds = useMemo(
    () => [
      ...new Set(
        held
          .filter((r) => r.stage !== 'AWAITING_STOCK')
          .map((r) => r.machineId)
          .filter(Boolean),
      ),
    ],
    [held],
  ) as string[];
  const maps = useMachineMaps(machineIds);
  const report = useBrandSlotReport(range.from, range.to);
  // Slot chờ nạp hàng chưa có trên sơ đồ máy: tên sản phẩm vừa gán tra từ danh mục của thương hiệu.
  const products = useBrandProducts();
  const productName = (id: string | null | undefined) =>
    id ? products.data?.items.find((p) => p.id === id)?.name : undefined;

  const rows: MySlotRow[] = useMemo(() => {
    const mapBySlot = new Map<string, MachineMapSlot>();
    for (const q of maps) for (const s of q.data ?? []) if (s.slotId) mapBySlot.set(s.slotId, s);
    const reportByRental = new Map((report.data ?? []).map((r) => [r.slotRentalId, r]));
    return held.map((rental, i) => ({
      rental,
      invoice: invoices[i]?.data,
      map: mapBySlot.get(rental.slotId),
      report: reportByRental.get(rental.id),
    }));
  }, [held, invoices, maps, report.data]);
  // Lấy dòng mới nhất trong danh sách để modal thấy ngay sản phẩm vừa lưu.
  const configuring = rows.find((r) => r.rental.id === configuringId) ?? null;

  const totalOrders = (report.data ?? []).reduce((sum, r) => sum + r.orderCount, 0);
  const totalRevenue = (report.data ?? []).reduce((sum, r) => sum + Number(r.revenue), 0);

  const sellingTag = (row: MySlotRow) => {
    const { rental, map } = row;
    if (!rental.pricePerSpray || !rental.fragranceProductId) {
      return (
        <Tooltip title={t('ui.mySlotsNotConfiguredHint')}>
          <Tag color="gold">{t('ui.mySlotsNotConfigured')}</Tag>
        </Tooltip>
      );
    }
    if (rental.stage === 'AWAITING_STOCK') {
      return <Tag color="blue">{t('ui.stageAwaitingStock')}</Tag>;
    }
    return map?.available ? (
      <Tag color="green">{t('ui.mySlotsOnSale')}</Tag>
    ) : (
      <Tag>{t('ui.mySlotsPaused')}</Tag>
    );
  };

  const columns: ColumnsType<MySlotRow> = [
    {
      title: t('ui.mySlotsSlot'),
      key: 'slot',
      width: 180,
      render: (_, { invoice, rental }) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>
            {invoice ? `${invoice.machineDisplayName ?? ''} · Slot #${invoice.slotNumber}` : '…'}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {invoice?.locationName ?? ''}
            {rental.stage && STAGE_TAGS[rental.stage] && (
              <Tag color={STAGE_TAGS[rental.stage]!.color} style={{ marginLeft: 8 }}>
                {t(STAGE_TAGS[rental.stage]!.label)}
              </Tag>
            )}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: `${t('ui.mySlotsProduct')} · ${t('ui.mySlotsSelling')}`,
      key: 'product',
      width: 180,
      // Trạng thái bán và giá mỗi lượt nằm cùng ô sản phẩm, để bảng vừa khung 1280px.
      render: (_, row) => {
        const { map, report: r, rental } = row;
        return (
          <Space direction="vertical" size={2}>
            {map?.productName ?? r?.productName ?? productName(rental.fragranceProductId) ?? '—'}
            {sellingTag(row)}
            {rental.pricePerSpray != null && (
              <Typography.Text type="secondary">
                {formatVnd(rental.pricePerSpray)} / {t('ui.mySlotsPerSpray')}
              </Typography.Text>
            )}
          </Space>
        );
      },
    },
    {
      title: t('ui.mySlotsRemainingSprays'),
      key: 'remaining',
      render: (_, { map }) => (
        <Space size={4}>
          {map?.estimatedRemainingSprays ?? '—'}
          {map?.lowStock && <Tag color="orange">{t('ui.mySlotsLowStock')}</Tag>}
        </Space>
      ),
    },
    {
      title: t('ui.mySlotsOrders'),
      key: 'orders',
      render: (_, { report: r }) => r?.orderCount ?? 0,
    },
    {
      title: t('ui.mySlotsRevenue'),
      key: 'revenue',
      align: 'right',
      render: (_, { report: r }) => (
        <span className="text-nowrap">{formatVnd(r?.revenue ?? '0')}</span>
      ),
    },
    {
      title: t('ui.mySlotsRentalEnds'),
      key: 'ends',
      className: 'text-nowrap',
      render: (_, { rental }) =>
        rental.stage === 'AWAITING_STOCK' ? '—' : formatDate(rental.endsAt),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      fixed: 'right' as const,
      width: 130,
      render: (_, row) => {
        const configure: RowAction = {
          key: 'configure',
          label: t('ui.mySlotsConfigure'),
          icon: <SettingOutlined />,
          onClick: () => setConfiguringId(row.rental.id),
        };
        // FR-RFQ-03: máy chủ gắn cờ sắp hết thì việc cần làm trước là tạo yêu cầu nạp (điền sẵn slot).
        const refill: RowAction = {
          key: 'refill',
          label: t('ui.mySlotsRequestRefill'),
          icon: <InteractionOutlined />,
          danger: true,
          visible: Boolean(row.map?.lowStock),
          onClick: () => void navigate(`/refill-requests?rentalId=${row.rental.id}`),
        };
        const invoice: RowAction = {
          key: 'invoice',
          label: t('ui.mySlotsInvoice'),
          icon: <FileTextOutlined />,
          onClick: () => void navigate(`/rentals/${row.rental.id}`),
        };
        return refill.visible ? (
          <RowActions primary={refill} actions={[configure, invoice]} />
        ) : (
          <RowActions primary={configure} actions={[invoice]} />
        );
      },
    },
  ];

  return (
    <RequireRole allow={['BRAND_ADMIN']}>
      <div>
        <Row justify="space-between" align="middle" style={{ marginBottom: 8 }}>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t('ui.mySlots')}
          </Typography.Title>
          <Space>
            <Button
              icon={<AppstoreAddOutlined />}
              type="primary"
              onClick={() => void navigate('/rentals/available')}
            >
              {t('ui.rentNewSlot')}
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => {
                void rentals.refetch();
                void report.refetch();
              }}
            />
          </Space>
        </Row>
        <Typography.Paragraph type="secondary">{t('ui.mySlotsIntro')}</Typography.Paragraph>

        <Space wrap style={{ marginBottom: 16 }}>
          <Typography.Text>{t('ui.mySlotsPeriod')}:</Typography.Text>
          <Segmented<PeriodKey>
            value={period}
            onChange={setPeriod}
            options={PERIODS.map((p) => ({ value: p.value, label: t(p.label) }))}
          />
        </Space>

        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col xs={24} md={8}>
            <Card>
              <Statistic title={t('ui.mySlotsTotalSlots')} value={held.length} />
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card>
              <Statistic
                title={t('ui.mySlotsOrders')}
                value={totalOrders}
                loading={report.isLoading}
              />
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card>
              <Statistic
                title={t('ui.mySlotsRevenue')}
                value={totalRevenue}
                suffix="VND"
                loading={report.isLoading}
              />
            </Card>
          </Col>
        </Row>

        <Card>
          <Table
            rowKey={(row) => row.rental.id}
            loading={rentals.isLoading}
            columns={columns}
            dataSource={rows}
            pagination={false}
            scroll={{ x: 880 }}
            locale={{ emptyText: <Empty description={t('ui.mySlotsEmpty')} /> }}
          />
          <Alert
            style={{ marginTop: 16 }}
            type="info"
            showIcon
            message={t('ui.mySlotsRevenueNote')}
          />
        </Card>

        {configuring && (
          <SlotSetupModal
            open
            rental={configuring.rental}
            slotLabel={
              configuring.invoice
                ? `${configuring.invoice.machineDisplayName ?? ''} · Slot #${configuring.invoice.slotNumber}`
                : ''
            }
            locationName={configuring.invoice?.locationName ?? undefined}
            initialProductId={
              configuring.rental.id === returned.rentalId ? returned.productId : undefined
            }
            onClose={() => setConfiguringId(null)}
          />
        )}
      </div>
    </RequireRole>
  );
}
