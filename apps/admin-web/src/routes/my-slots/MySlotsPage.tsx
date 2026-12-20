import {
  FileTextOutlined,
  PlusOutlined,
  ExperimentOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { MessageKey } from '@scentstation/i18n';
import {
  Avatar,
  Button,
  Empty,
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
import { formatDate, formatNumber, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { RowActions, type RowAction } from '@/shared/table';
import { CONFIGURE_PARAM, PRODUCT_PARAM } from '@/shared/return-to';
import { Page, PageCard, PageHead, TwoLine } from '@/shared/ui';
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

/** Chưa cấu hình, sắp hết nước hoa, hoặc hóa đơn sắp hết hạn: thương hiệu phải làm gì đó. */
function needsAttention({ rental, map }: MySlotRow): boolean {
  return (
    !rental.pricePerSpray ||
    !rental.fragranceProductId ||
    Boolean(map?.lowStock) ||
    rental.stage === 'EXPIRING' ||
    rental.stage === 'GRACE'
  );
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

  // Slot cần thương hiệu làm gì đó lên đầu; trong mỗi nhóm giữ thứ tự máy chủ trả về.
  const sortedRows = [...rows].sort(
    (a, b) => Number(needsAttention(b)) - Number(needsAttention(a)),
  );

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
      width: 230,
      render: (_, { invoice }) =>
        invoice ? (
          <TwoLine
            main={invoice.machineDisplayName ?? '—'}
            sub={`Slot #${invoice.slotNumber} · ${invoice.locationName ?? ''}`}
          />
        ) : (
          '…'
        ),
    },
    {
      title: t('ui.mySlotsProduct'),
      key: 'product',
      width: 220,
      render: (_, { map, report: r, rental }) => {
        const product = products.data?.items.find((p) => p.id === rental.fragranceProductId);
        const name = map?.productName ?? r?.productName ?? product?.name;
        if (!name) {
          return <Typography.Text type="secondary">{t('ui.mySlotsNoProduct')}</Typography.Text>;
        }
        return (
          <span className="cell-media">
            <Avatar
              shape="square"
              size={40}
              src={product?.imageUrl ?? undefined}
              icon={<ExperimentOutlined />}
              alt=""
            />
            <TwoLine
              main={name}
              sub={
                rental.pricePerSpray != null
                  ? `${formatVnd(rental.pricePerSpray)} / ${t('ui.mySlotsPerSpray')}`
                  : undefined
              }
            />
          </span>
        );
      },
    },
    {
      title: t('ui.mySlotsRemaining'),
      key: 'remaining',
      width: 90,
      render: (_, { map }) =>
        map?.estimatedRemainingSprays != null ? (
          <TwoLine
            main={formatNumber(map.estimatedRemainingSprays)}
            sub={t('ui.mySlotsPerSpray')}
          />
        ) : (
          '—'
        ),
    },
    {
      title: t('ui.mySlotsState'),
      key: 'state',
      render: (_, row) => (
        <Space size={[4, 4]} wrap>
          {sellingTag(row)}
          {row.map?.lowStock && <Tag color="orange">{t('ui.mySlotsLowStock')}</Tag>}
        </Space>
      ),
    },
    {
      // Một đơn là một lượt xịt, đếm cùng quy tắc với doanh thu: lượt đã xịt và lượt đã trả tiền nhưng
      // khách không bấm nút, theo ngày thanh toán trong kỳ.
      title: t('ui.mySlotsSold'),
      key: 'sold',
      width: 120,
      align: 'right',
      render: (_, { report: r }) => (
        <TwoLine main={formatNumber(r?.orderCount ?? 0)} sub={t('ui.mySlotsPerSpray')} />
      ),
    },
    {
      title: t('ui.mySlotsRevenue'),
      key: 'revenue',
      width: 150,
      align: 'right',
      render: (_, { report: r }) => formatVnd(r?.revenue ?? '0'),
    },
    {
      title: t('ui.mySlotsRentalEnds'),
      key: 'ends',
      width: 130,
      render: (_, { rental }) => {
        if (rental.stage === 'AWAITING_STOCK') return '—';
        const stage = rental.stage && rental.stage !== 'ACTIVE' ? STAGE_TAGS[rental.stage] : null;
        return (
          <TwoLine
            main={formatDate(rental.endsAt)}
            sub={stage ? <Tag color={stage.color}>{t(stage.label)}</Tag> : undefined}
          />
        );
      },
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      fixed: 'right' as const,
      width: 200,
      render: (_, row) => {
        const configure: RowAction = {
          key: 'configure',
          label: t('ui.mySlotsConfigure'),
          onClick: () => setConfiguringId(row.rental.id),
        };
        // FR-RFQ-03: máy chủ gắn cờ sắp hết thì việc cần làm trước là tạo yêu cầu nạp (điền sẵn slot).
        const refill: RowAction = {
          key: 'refill',
          label: t('ui.mySlotsRequestRefill'),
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
      <Page>
        <PageHead
          title={t('ui.mySlots')}
          extra={
            <>
              <Segmented<PeriodKey>
                shape="round"
                aria-label={t('ui.mySlotsPeriod')}
                value={period}
                onChange={setPeriod}
                options={PERIODS.map((p) => ({ value: p.value, label: t(p.label) }))}
              />
              <Button
                icon={<ReloadOutlined />}
                aria-label={t('ui.refresh')}
                onClick={() => {
                  void rentals.refetch();
                  void report.refetch();
                }}
              />
            </>
          }
        />

        <PageCard className="kpi-strip">
          <div>
            <Statistic
              title={t('ui.mySlotsRevenue')}
              value={totalRevenue}
              groupSeparator="."
              suffix="VND"
              loading={report.isLoading}
            />
            <Typography.Text type="secondary">{t('ui.mySlotsRevenueSub')}</Typography.Text>
          </div>
          <div>
            <Statistic
              title={t('ui.mySlotsOrders')}
              value={totalOrders}
              groupSeparator="."
              loading={report.isLoading}
            />
            <Typography.Text type="secondary">{t('ui.mySlotsOrdersSub')}</Typography.Text>
          </div>
          <div>
            <Statistic
              title={t('ui.mySlotsTotalSlots')}
              value={held.length}
              loading={rentals.isLoading}
            />
            <Typography.Text type="secondary">
              {t('ui.mySlotsMachines', { count: new Set(held.map((r) => r.machineId)).size })}
            </Typography.Text>
          </div>
          <div>
            <Statistic
              title={t('ui.mySlotsAttention')}
              value={rows.filter(needsAttention).length}
              suffix={t('ui.mySlotsSlot').toLowerCase()}
              loading={rentals.isLoading}
            />
            <Typography.Text type="secondary">{t('ui.mySlotsAttentionSub')}</Typography.Text>
          </div>
        </PageCard>

        <PageCard
          lead={t('ui.mySlotsIntro')}
          actions={
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => void navigate('/rentals/available')}
            >
              {t('ui.rentNewSlot')}
            </Button>
          }
        >
          <Table
            rowKey={(row) => row.rental.id}
            loading={rentals.isLoading}
            columns={columns}
            dataSource={sortedRows}
            pagination={false}
            scroll={{ x: 1180 }}
            locale={{ emptyText: <Empty description={t('ui.mySlotsEmpty')} /> }}
          />
        </PageCard>
        <Typography.Text type="secondary">{t('ui.mySlotsRevenueNote')}</Typography.Text>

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
      </Page>
    </RequireRole>
  );
}
