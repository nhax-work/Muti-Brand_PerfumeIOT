import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Card, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { AppstoreAddOutlined, EyeOutlined, ReloadOutlined } from '@ant-design/icons';
import { RequireRole } from '@/app/guards/RequireRole';
import { useBrands } from '@/routes/machines/api';
import { useAuth } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import { useSlotRentals, type RentalInvoiceStage, type SlotRental } from './api';
import { formatDate, formatVnd } from '@/shared/format';

const { Title, Text } = Typography;

const STAGE_TAGS: Record<RentalInvoiceStage, { color: string; labelKey: string }> = {
  AWAITING_PAYMENT: { color: 'gold', labelKey: 'ui.stageAwaitingPayment' },
  AWAITING_STOCK: { color: 'blue', labelKey: 'ui.stageAwaitingStock' },
  ACTIVE: { color: 'green', labelKey: 'ui.stageActive' },
  EXPIRING: { color: 'gold', labelKey: 'ui.stageExpiring' },
  GRACE: { color: 'orange', labelKey: 'ui.stageGrace' },
  LIQUIDATED: { color: 'purple', labelKey: 'ui.stageLiquidated' },
  ENDED: { color: 'default', labelKey: 'ui.stageEnded' },
  CANCELLED: { color: 'default', labelKey: 'ui.stageCancelled' },
};

export default function RentalsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Super Admin xem hóa đơn của mọi thương hiệu; thuê slot và thanh toán là việc của Brand Admin.
  const isBrandAdmin = user?.roles.includes('BRAND_ADMIN') ?? false;
  const { data: brandsData } = useBrands(!isBrandAdmin);
  const brandName = (brandId: string) =>
    brandsData?.items.find((b) => b.id === brandId)?.name ?? brandId.slice(0, 8);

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
      width: 210,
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
      title: t('ui.rentalStage'),
      dataIndex: 'stage',
      key: 'stage',
      render: (stage: RentalInvoiceStage, record) => {
        const config = STAGE_TAGS[stage] || { color: 'default', labelKey: stage };
        return (
          <Space>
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
      render: (_, record) => (
        <Space direction="vertical" size={2}>
          <Text>
            {record.durationMonths ? t('ui.monthsCount', { months: record.durationMonths }) : '—'}
          </Text>
          {record.paidAt && (
            <Text type="secondary" className="text-nowrap">
              {t('ui.paidOnDate', { date: formatDate(record.paidAt) })}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: t('ui.pricePerSpray'),
      dataIndex: 'pricePerSpray',
      key: 'pricePerSpray',
      align: 'right',
      render: (price: string | null) => (
        <Text className="text-nowrap">{price ? formatVnd(price) : '—'}</Text>
      ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      fixed: 'right',
      width: 130,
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
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
          <div>
            <Title level={3} style={{ margin: 0 }}>
              {t('ui.rentalsList')}
            </Title>
            <Text type="secondary">{t('ui.rentalsListSubtitle')}</Text>
          </div>
          <Space>
            {isBrandAdmin && (
              <Button
                type="primary"
                icon={<AppstoreAddOutlined />}
                onClick={() => void navigate('/rentals/available')}
              >
                {t('ui.rentNewSlot')}
              </Button>
            )}
            <Button
              icon={<ReloadOutlined />}
              aria-label={t('ui.refresh')}
              onClick={() => void refetch()}
            />
          </Space>
        </Space>

        <Card className="filter-card">
          <Space wrap>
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
          </Space>
          <Table
            rowKey="id"
            columns={columns}
            dataSource={rentals}
            loading={isLoading}
            scroll={{ x: 880 }}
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
        </Card>
      </Space>
    </RequireRole>
  );
}
