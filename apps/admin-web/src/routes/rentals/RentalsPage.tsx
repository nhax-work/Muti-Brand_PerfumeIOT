import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { AppstoreAddOutlined, EyeOutlined, ReloadOutlined } from '@ant-design/icons';
import { RequireRole } from '@/app/guards/RequireRole';
import { useBrands } from '@/routes/machines/api';
import { useAuth } from '@/shared/auth';
import { useNameLookups } from '@/shared/lookups';
import { useI18n } from '@/shared/i18n';
import { useSlotRentals, type RentalInvoiceStage, type SlotRental } from './api';
import { formatDate, formatVnd } from '@/shared/format';
import { Page, PageCard, PageHead, TwoLine } from '@/shared/ui';
import { RentalTermLabel } from './RentalTermLabel';
import { STAGE_TAGS } from './stage-tags';

const { Text } = Typography;

export default function RentalsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Super Admin xem hóa đơn của mọi thương hiệu; thuê slot và thanh toán là việc của Brand Admin.
  const isBrandAdmin = user?.roles.includes('BRAND_ADMIN') ?? false;
  const { data: brandsData } = useBrands(!isBrandAdmin);
  const brandName = (brandId: string) =>
    brandsData?.items.find((b) => b.id === brandId)?.name ?? brandId.slice(0, 8);
  // Máy và số slot của từng hóa đơn (ADR-0062 mục 7): API danh sách chỉ trả mã slot.
  const { slotLabel } = useNameLookups();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [stageFilter, setStageFilter] = useState<RentalInvoiceStage | undefined>(undefined);

  const { data, isLoading, refetch } = useSlotRentals({
    page,
    pageSize,
    stage: stageFilter,
  });

  const rentals = data?.items ?? [];
  const total = data?.meta?.total ?? 0;

  const columns: ColumnsType<SlotRental> = [
    {
      title: t('ui.invoiceNumber'),
      dataIndex: 'invoiceNumber',
      key: 'invoiceNumber',
      width: 200,
      // Super Admin xem mọi thương hiệu: tên thương hiệu nằm dưới số hóa đơn thay vì một cột riêng,
      // để bảng vừa khung 1280px.
      render: (invoiceNumber: string | null, record) => (
        <Space direction="vertical" size={0}>
          <Text
            strong={Boolean(invoiceNumber)}
            type={invoiceNumber ? undefined : 'secondary'}
            className="text-nowrap"
          >
            {invoiceNumber || t('ui.unpaid')}
          </Text>
          {!isBrandAdmin && <Text type="secondary">{brandName(record.brandId)}</Text>}
        </Space>
      ),
    },
    {
      title: t('ui.rentalMachineSlot'),
      dataIndex: 'slotId',
      key: 'slot',
      width: 200,
      // Tên máy ở dòng trên (được xuống dòng), "Slot #N" ở dòng dưới: một dòng `nowrap` thì tên máy dài
      // tràn sang cột Giai đoạn vì bảng cuộn ngang chia bề rộng cột cố định.
      render: (slotId: string) => {
        const label = slotLabel(slotId);
        const cut = label.lastIndexOf(' · ');
        return cut < 0 ? label : <TwoLine main={label.slice(0, cut)} sub={label.slice(cut + 3)} />;
      },
    },
    {
      title: t('ui.rentalStage'),
      dataIndex: 'stage',
      key: 'stage',
      width: 170,
      render: (stage: RentalInvoiceStage, record) => {
        const config = STAGE_TAGS[stage] || { color: 'default', labelKey: stage };
        return (
          <Space wrap size={4}>
            <Tag color={config.color}>{t(config.labelKey as never)}</Tag>
            {record.nonRenewalRequestedAt && <Tag color="orange">{t('ui.nonRenewingTag')}</Tag>}
          </Space>
        );
      },
    },
    {
      title: t('ui.totalFee'),
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 140,
      align: 'right',
      render: (amount: string | null) => (
        <Text strong className="text-nowrap">
          {formatVnd(amount || 0)}
        </Text>
      ),
    },
    {
      title: t('ui.rentalPeriod'),
      key: 'period',
      width: 190,
      // Ngày bắt đầu, ngày kết thúc và số ngày còn lại (ADR-0062 mục 7). Chờ nạp hàng thì chưa có
      // ngày: kỳ thuê tính từ lúc lắp chai (FR-SLT-24).
      render: (_, record) => (
        <Space direction="vertical" size={2}>
          <Text className="text-nowrap">
            {record.stage !== 'AWAITING_PAYMENT' && record.stage !== 'AWAITING_STOCK'
              ? `${formatDate(record.startsAt)} – ${formatDate(record.endsAt)}`
              : record.durationMonths
                ? t('ui.monthsCount', { months: record.durationMonths })
                : '—'}
          </Text>
          <RentalTermLabel rental={record} />
        </Space>
      ),
    },
    {
      title: t('ui.pricePerSpray'),
      dataIndex: 'pricePerSpray',
      key: 'pricePerSpray',
      width: 120,
      align: 'right',
      render: (price: string | null) => (
        <Text className="text-nowrap">{price ? formatVnd(price) : '—'}</Text>
      ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      fixed: 'right',
      width: 150,
      render: (_, record) => {
        if (isBrandAdmin && record.stage === 'AWAITING_PAYMENT' && record.checkoutId) {
          return (
            <Button
              type="primary"
              size="small"
              onClick={() => void navigate(`/rentals/checkouts/${record.checkoutId}`)}
            >
              {t('ui.payNow')}
            </Button>
          );
        }
        return (
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => void navigate(`/rentals/${record.id}`)}
          >
            {t('ui.viewDetail')}
          </Button>
        );
      },
    },
  ];

  return (
    <RequireRole allow={['BRAND_ADMIN', 'PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead
          title={t('ui.rentalsList')}
          extra={
            <Button
              icon={<ReloadOutlined />}
              aria-label={t('ui.refresh')}
              onClick={() => void refetch()}
            />
          }
        />
        <PageCard
          lead={t('ui.rentalsListSubtitle')}
          actions={
            isBrandAdmin && (
              <Button
                type="primary"
                icon={<AppstoreAddOutlined />}
                onClick={() => void navigate('/rentals/available')}
              >
                {t('ui.rentNewSlot')}
              </Button>
            )
          }
          filters={
            <Select
              allowClear
              placeholder={t('ui.rentalStage')}
              style={{ width: 220 }}
              value={stageFilter}
              onChange={setStageFilter}
              options={Object.keys(STAGE_TAGS).map((stage) => ({
                label: t(STAGE_TAGS[stage as RentalInvoiceStage].labelKey as never),
                value: stage,
              }))}
            />
          }
        >
          <Table
            rowKey="id"
            columns={columns}
            dataSource={rentals}
            loading={isLoading}
            // Bằng tổng bề rộng các cột: màn rộng hơn thì chia thêm, hẹp hơn thì cuộn ngang, không cột nào
            // bị ép nhỏ hơn nội dung rồi tràn sang cột bên cạnh.
            scroll={{ x: 1160 }}
            pagination={{
              current: page,
              pageSize,
              total,
              onChange: (p, ps) => {
                setPage(p);
                setPageSize(ps);
              },
            }}
          />
        </PageCard>
      </Page>
    </RequireRole>
  );
}
