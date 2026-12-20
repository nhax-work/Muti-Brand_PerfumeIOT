import type { MessageKey } from '@scentstation/i18n';
import {
  Alert,
  Avatar,
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { useBrandOverview } from '@/routes/reports/api';
import { BrandSlots } from '@/routes/reports/BrandOverviewTab';
import { errorMessage } from '@/shared/api';
import { formatDate, formatDateTime, formatNumber, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { RowActions, StatusChips } from '@/shared/table';
import { Page, PageCard, PageHead, TwoLine } from '@/shared/ui';
import {
  type Brand,
  type BrandStatus,
  useBrand,
  useBrands,
  useSaveBrand,
  useSetBrandStatus,
  useVerifyBrandLegal,
} from './api';

const STATUS_TAGS: Record<BrandStatus, { color: string; label: MessageKey }> = {
  ACTIVE: { color: 'green', label: 'ui.brandActive' },
  SUSPENDED: { color: 'orange', label: 'ui.brandSuspended' },
  DISABLED: { color: 'default', label: 'ui.brandDisabled' },
};

interface BrandForm {
  code: string;
  name: string;
  description?: string;
  email?: string;
  phone?: string;
  address?: string;
}

/** `contactInfo` là jsonb tự do; màn hình này dùng ba khóa email, phone, address. */
function contactOf(brand: Brand): { email?: string; phone?: string; address?: string } {
  const info = (brand.contactInfo ?? {}) as Record<string, unknown>;
  const pick = (k: string) => (typeof info[k] === 'string' ? (info[k] as string) : undefined);
  return { email: pick('email'), phone: pick('phone'), address: pick('address') };
}

/**
 * Quản lý thương hiệu của Platform Super Admin (FR-BND-01 ÷ 03, 07, FR-BND-10). Đình chỉ thì slot của thương
 * hiệu ngừng nhận đơn (FR-BND-04) — máy chủ bảo đảm, màn hình chỉ đổi trạng thái. Xác minh pháp nhân (FR-BND-10, ADR-0013)
 * yêu cầu xác thực lại (reauth).
 */
export default function BrandsPage() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<BrandStatus | undefined>();
  const { data, isLoading } = useBrands({ page, pageSize: 20, status });
  // ADR-0065 mục 7: số slot đang thuê, máy và doanh thu của từng thương hiệu lấy từ tổng quan FR-RPT-16
  // (bỏ trống khoảng = từ trước tới nay), ghép theo id. Mở một dòng thấy từng slot.
  const overview = useBrandOverview({});
  const overviewOf = new Map((overview.data ?? []).map((o) => [o.brandId, o]));
  const save = useSaveBrand();
  const setBrandStatus = useSetBrandStatus();
  const verifyLegal = useVerifyBrandLegal();
  const [editing, setEditing] = useState<Brand | null>(null);
  const [viewingBrand, setViewingBrand] = useState<Brand | null>(null);
  const [verifyingBrand, setVerifyingBrand] = useState<Brand | null>(null);
  const brandDetail = useBrand(verifyingBrand?.id);
  const payoutAccount = brandDetail.data?.payoutAccount;
  const [form] = Form.useForm<BrandForm>();

  const open = (brand: Brand) => {
    setEditing(brand);
    form.resetFields();
    form.setFieldsValue({
      code: brand.code,
      name: brand.name,
      description: brand.description ?? undefined,
      ...contactOf(brand),
    });
  };

  const submit = async () => {
    // Form sai: antd đã hiện lỗi cạnh từng ô — không ném tiếp thành lỗi promise không ai bắt.
    if (!editing) return;
    const v = await form.validateFields().catch(() => null);
    if (!v) return;
    const contactInfo = Object.fromEntries(
      Object.entries({ email: v.email, phone: v.phone, address: v.address }).filter(([, x]) => x),
    );
    try {
      await save.mutateAsync({
        id: editing.id,
        body: { code: v.code, name: v.name, description: v.description, contactInfo },
      });
      message.success(t('ui.brandSaved'));
      setEditing(null);
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  const toggle = (brand: Brand) =>
    setBrandStatus
      .mutateAsync({ id: brand.id, status: brand.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })
      .then(() => message.success(t('ui.brandSaved')))
      .catch((e) => message.error(errorMessage(e, t)));

  const columns: ColumnsType<Brand> = [
    {
      title: t('ui.brandName'),
      key: 'name',
      render: (_, b) => (
        <Space>
          <Avatar src={b.logoUrl ?? undefined}>{b.name.charAt(0)}</Avatar>
          <Space direction="vertical" size={0}>
            <Typography.Link strong onClick={() => setViewingBrand(b)}>
              {b.name}
            </Typography.Link>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {b.code}
            </Typography.Text>
          </Space>
        </Space>
      ),
    },
    {
      title: t('ui.brandRentedSlots'),
      key: 'rented',
      width: 230,
      render: (_, b) => {
        const o = overviewOf.get(b.id);
        if (!o || o.rentedSlotCount === 0) {
          return <Typography.Text type="secondary">{t('ui.brandNoRentedSlots')}</Typography.Text>;
        }
        return (
          <TwoLine
            main={t('ui.brandRentedSummary', {
              slots: o.rentedSlotCount,
              machines: o.machines.length,
            })}
            sub={o.machines.map((m) => m.displayName).join(', ')}
          />
        );
      },
    },
    {
      title: t('ui.brandAllTimeRevenue'),
      key: 'revenue',
      align: 'right',
      width: 170,
      render: (_, b) => {
        const o = overviewOf.get(b.id);
        if (!o) return '—';
        return (
          <TwoLine
            main={<span className="text-nowrap">{formatVnd(o.revenue)}</span>}
            sub={t('ui.revenueOrderCount', { count: formatNumber(o.orderCount) })}
          />
        );
      },
    },
    {
      title: t('ui.brandAttention'),
      key: 'attention',
      width: 190,
      render: (_, b) => {
        const o = overviewOf.get(b.id);
        if (!o) return '—';
        const tags = [
          o.overdueRentalCount > 0 && (
            <Tag key="overdue" color="red">
              {t('ui.brandOverdueTag', { count: o.overdueRentalCount })}
            </Tag>
          ),
          Number(o.outstandingGraceFee) > 0 && (
            <Tag key="fee" color="orange">
              {t('ui.brandGraceFeeTag', { amount: formatVnd(o.outstandingGraceFee) })}
            </Tag>
          ),
          o.lowStockSlotCount > 0 && (
            <Tag key="low" color="gold">
              {t('ui.brandLowStockTag', { count: o.lowStockSlotCount })}
            </Tag>
          ),
        ].filter(Boolean);
        if (tags.length > 0)
          return (
            <Space size={[4, 4]} wrap>
              {tags}
            </Space>
          );
        return o.nextExpiry ? (
          <TwoLine
            main={t('ui.brandNextExpiryShort', { date: formatDate(o.nextExpiry.endsAt) })}
            sub={o.nextExpiry.invoiceNumber}
          />
        ) : (
          '—'
        );
      },
    },
    {
      title: t('ui.brandLegal'),
      key: 'legal',
      render: (_, b) =>
        b.legalVerifiedAt ? (
          <Tag color="green">{t('ui.brandLegalVerified')}</Tag>
        ) : (
          <Tag>{t('ui.brandLegalUnverified')}</Tag>
        ),
    },
    {
      title: t('ui.pricingStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (s: BrandStatus) => <Tag color={STATUS_TAGS[s].color}>{t(STATUS_TAGS[s].label)}</Tag>,
    },
    { title: t('ui.createdAt'), key: 'createdAt', render: (_, b) => formatDateTime(b.createdAt) },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, b) => (
        <RowActions
          primary={{ key: 'edit', label: t('ui.pricingEdit'), onClick: () => open(b) }}
          actions={[
            {
              key: 'detail',
              label: t('ui.viewDetail'),
              onClick: () => setViewingBrand(b),
            },
            {
              key: 'verify',
              label: t('ui.brandVerifyLegal'),
              onClick: () => setVerifyingBrand(b),
            },
            {
              key: 'toggle',
              label: b.status === 'ACTIVE' ? t('ui.brandSuspend') : t('ui.brandActivate'),
              danger: b.status === 'ACTIVE',
              visible: b.status !== 'DISABLED',
              confirm: {
                title:
                  b.status === 'ACTIVE'
                    ? t('ui.brandSuspendConfirm')
                    : t('ui.brandActivateConfirm'),
                okText: t('ui.confirm'),
              },
              onClick: () => toggle(b),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead title={t('ui.brands')} />
        <PageCard
          filters={
            <StatusChips
              value={status}
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
              options={(Object.keys(STATUS_TAGS) as BrandStatus[]).map((s) => ({
                value: s,
                label: t(STATUS_TAGS[s].label),
              }))}
            />
          }
        >
          <Table
            rowKey="id"
            loading={isLoading}
            columns={columns}
            dataSource={data?.items ?? []}
            scroll={{ x: 1200 }}
            pagination={{
              current: page,
              pageSize: 20,
              total: data?.meta.total ?? 0,
              onChange: setPage,
            }}
          />
        </PageCard>
        <Modal
          open={viewingBrand !== null}
          title={viewingBrand ? `${viewingBrand.name} (${viewingBrand.code})` : undefined}
          width={1100}
          footer={<Button onClick={() => setViewingBrand(null)}>{t('ui.close')}</Button>}
          onCancel={() => setViewingBrand(null)}
          destroyOnHidden
        >
          {viewingBrand && <BrandDetails brand={viewingBrand} />}
        </Modal>
        <Modal
          open={editing !== null}
          title={t('ui.brandEdit')}
          okText={t('ui.save')}
          cancelText={t('ui.cancel')}
          confirmLoading={save.isPending}
          onOk={() => void submit()}
          onCancel={() => setEditing(null)}
          destroyOnHidden
        >
          <Form form={form} layout="vertical">
            <Form.Item
              name="code"
              label={t('ui.brandCode')}
              extra={t('ui.brandCodeHint')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input maxLength={50} />
            </Form.Item>
            <Form.Item
              name="name"
              label={t('ui.brandName')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item name="description" label={t('ui.pricingDescription')}>
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item name="email" label="Email" rules={[{ type: 'email' }]}>
              <Input />
            </Form.Item>
            <Form.Item name="phone" label={t('ui.brandPhone')}>
              <Input />
            </Form.Item>
            <Form.Item name="address" label={t('ui.brandAddress')}>
              <Input />
            </Form.Item>
          </Form>
        </Modal>
        <Modal
          open={verifyingBrand !== null}
          title={t('ui.brandVerifyLegalTitle')}
          okText={t('ui.brandVerifyLegal')}
          cancelText={t('ui.cancel')}
          okButtonProps={{
            disabled: !verifyingBrand?.taxCode || !!verifyingBrand?.legalVerifiedAt,
            loading: verifyLegal.isPending,
          }}
          onOk={async () => {
            if (!verifyingBrand) return;
            try {
              await verifyLegal.mutateAsync(verifyingBrand.id);
              message.success(t('ui.brandSaved'));
              setVerifyingBrand(null);
            } catch (error) {
              message.error(errorMessage(error, t));
            }
          }}
          onCancel={() => setVerifyingBrand(null)}
          destroyOnHidden
        >
          {verifyingBrand && (
            <Space direction="vertical" style={{ width: '100%' }} size={16}>
              <Descriptions column={1} size="small" bordered>
                <Descriptions.Item label={t('ui.brandName')}>
                  {verifyingBrand.name} ({verifyingBrand.code})
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.brandTaxCode')}>
                  {verifyingBrand.taxCode ?? (
                    <Typography.Text type="danger">{t('ui.notDeclared')}</Typography.Text>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.brandBusinessLicense')}>
                  {verifyingBrand.businessLicenseNumber || '—'}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.brandPayoutAccount')}>
                  {payoutAccount
                    ? `${payoutAccount.bankCode} · ${payoutAccount.accountNumber} (${payoutAccount.accountHolder})`
                    : brandDetail.isLoading
                      ? t('ui.loading')
                      : '—'}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.brandLegal')}>
                  {verifyingBrand.legalVerifiedAt ? (
                    <Tag color="green">
                      {t('ui.brandLegalVerified')} —{' '}
                      {formatDateTime(verifyingBrand.legalVerifiedAt)}
                    </Tag>
                  ) : (
                    <Tag>{t('ui.brandLegalUnverified')}</Tag>
                  )}
                </Descriptions.Item>
              </Descriptions>

              {brandDetail.isError && (
                <Alert type="error" showIcon message={errorMessage(brandDetail.error, t)} />
              )}

              {!verifyingBrand.taxCode && (
                <Alert type="warning" showIcon message={t('ui.brandVerifyLegalTaxCodeMissing')} />
              )}

              {verifyingBrand.taxCode && !verifyingBrand.legalVerifiedAt && (
                <Alert type="info" showIcon message={t('ui.brandVerifyLegalConfirm')} />
              )}
            </Space>
          )}
        </Modal>
      </Page>
    </RequireRole>
  );
}

/**
 * Chi tiết một thương hiệu khi mở dòng (ADR-0065 mục 7): liên hệ, mô tả, và từng slot đang thuê hoặc có đơn
 * (máy · slot, sản phẩm, hóa đơn, kỳ hạn, hàng còn lại, doanh thu) — cùng bảng với tổng quan FR-RPT-16.
 */
function BrandDetails({ brand }: { brand: Brand }) {
  const { t } = useI18n();
  const c = contactOf(brand);
  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Descriptions size="small" column={{ xs: 1, md: 3 }}>
        <Descriptions.Item label="Email">{c.email ?? '—'}</Descriptions.Item>
        <Descriptions.Item label={t('ui.brandPhone')}>{c.phone ?? '—'}</Descriptions.Item>
        <Descriptions.Item label={t('ui.brandAddress')}>{c.address ?? '—'}</Descriptions.Item>
        {brand.description && (
          <Descriptions.Item label={t('ui.pricingDescription')} span={3}>
            {brand.description}
          </Descriptions.Item>
        )}
      </Descriptions>
      <Typography.Text strong>{t('ui.brandSlotsTitle')}</Typography.Text>
      <BrandSlots brandId={brand.id} period={{}} />
    </Space>
  );
}
