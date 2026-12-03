import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Input,
  Popconfirm,
  Radio,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled, useAuth } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { formatDateTime, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  type RentalRelocation,
  type RentalRelocationChoice,
  type RentalRelocationDetail,
  type RentalRelocationStatus,
  useChooseRelocation,
  useRefundRelocation,
  useRentalRelocation,
  useRentalRelocations,
} from './api';

const STATUS_COLOR: Record<RentalRelocationStatus, string> = {
  PENDING: 'orange',
  RELOCATED: 'blue',
  REFUND_PENDING: 'gold',
  REFUNDED: 'green',
};

/**
 * Gỡ máy giữa kỳ thuê (FR-SLT-59 ÷ 61, ADR-0037 mục 6). Brand Admin chọn chuyển slot hoặc hoàn tiền cho
 * hóa đơn của mình; Super Admin xem tất cả và ghi nhận hoàn tiền. Số ngày, số tiền và slot chọn được đều
 * do máy chủ tính (FE5).
 */
export default function RentalRelocationsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const isSuperAdmin = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<RentalRelocationStatus | undefined>();
  // `?id=` mở thẳng một bản ghi, dùng cho nút trên hóa đơn.
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('id');
  const select = (id: string | null) =>
    setSearchParams(id === null ? {} : { id }, { replace: true });
  const relocations = useRentalRelocations({ page, pageSize: 20, status });

  const columns: ColumnsType<RentalRelocation> = [
    {
      title: t('ui.outageMachine'),
      key: 'machine',
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>
            {r.machineDisplayName} — {t('ui.mySlotsSlot')} #{r.fromSlotNumber}
          </Typography.Text>
          <Typography.Text type="secondary">{r.locationName}</Typography.Text>
        </Space>
      ),
    },
    ...(isSuperAdmin
      ? [
          {
            title: t('ui.payoutBrand'),
            key: 'brand',
            render: (_: unknown, r: RentalRelocation) => r.brandName,
          },
        ]
      : []),
    {
      title: t('ui.compensationInvoice'),
      key: 'invoice',
      render: (_, r) => r.invoiceNumber ?? '—',
    },
    {
      title: t('ui.pricingStatus'),
      key: 'status',
      render: (_, r) => (
        <Tag color={STATUS_COLOR[r.status]}>{codeLabel(t, 'rentalRelocationStatus', r.status)}</Tag>
      ),
    },
    {
      title: t('ui.relocationRespondBy'),
      key: 'respondBy',
      render: (_, r) => formatDateTime(r.respondBy),
    },
    {
      title: t('ui.relocationValue'),
      key: 'value',
      render: (_, r) => formatVnd(r.remainingValue),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, r) => (
        <Button type="link" size="small" onClick={() => select(r.id)}>
          {t('ui.payoutDetail')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN']}>
      <div style={{ padding: 24, maxWidth: 1300, margin: '0 auto' }}>
        <Typography.Title level={3}>{t('ui.rentalRelocations')}</Typography.Title>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('ui.rentalRelocationsHint')}
        />
        <Select<RentalRelocationStatus | 'ALL'>
          style={{ width: 200, marginBottom: 16 }}
          value={status ?? 'ALL'}
          onChange={(v) => {
            setStatus(v === 'ALL' ? undefined : v);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('ui.allStatuses') },
            ...(Object.keys(STATUS_COLOR) as RentalRelocationStatus[]).map((s) => ({
              value: s,
              label: codeLabel(t, 'rentalRelocationStatus', s),
            })),
          ]}
        />
        <Table
          rowKey="id"
          loading={relocations.isLoading}
          columns={columns}
          dataSource={relocations.data?.items ?? []}
          scroll={{ x: 1000 }}
          locale={{ emptyText: t('ui.noRentalRelocations') }}
          pagination={{
            current: page,
            pageSize: 20,
            total: relocations.data?.meta.total ?? 0,
            onChange: setPage,
          }}
        />
        {selectedId && (
          <RelocationDrawer
            key={selectedId}
            id={selectedId}
            isSuperAdmin={isSuperAdmin}
            onClose={() => select(null)}
          />
        )}
      </div>
    </RequireRole>
  );
}

function RelocationDrawer({
  id,
  isSuperAdmin,
  onClose,
}: {
  id: string;
  isSuperAdmin: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { data, error } = useRentalRelocation(id);

  return (
    <Drawer open width={620} title={t('ui.relocationDetail')} onClose={onClose} destroyOnHidden>
      {error ? (
        <Alert type="error" showIcon message={errorMessage(error, t)} />
      ) : !data ? (
        <Spin />
      ) : (
        <>
          <RelocationSummary relocation={data} />
          {data.status === 'PENDING' && !isSuperAdmin && <ChoiceForm relocation={data} />}
          {data.status === 'REFUND_PENDING' && isSuperAdmin && <RefundForm relocation={data} />}
        </>
      )}
    </Drawer>
  );
}

function RelocationSummary({ relocation: r }: { relocation: RentalRelocationDetail }) {
  const { t } = useI18n();
  return (
    <Descriptions column={1} size="small" bordered>
      <Descriptions.Item label={t('ui.outageMachine')}>
        {r.machineDisplayName} — {t('ui.mySlotsSlot')} #{r.fromSlotNumber} ({r.locationName})
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.relocationReason')}>
        {codeLabel(t, 'machineDecommissionReason', r.decommissionReason)}
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.payoutBrand')}>{r.brandName}</Descriptions.Item>
      <Descriptions.Item label={t('ui.compensationInvoice')}>
        {r.invoiceNumber ?? '—'}
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.slotRentalId')}>
        <Typography.Text copyable>{r.slotRentalId}</Typography.Text>
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.pricingStatus')}>
        <Tag color={STATUS_COLOR[r.status]}>{codeLabel(t, 'rentalRelocationStatus', r.status)}</Tag>
        {r.autoDecided && <Tag>{t('ui.relocationAutoDecided')}</Tag>}
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.relocationNotifiedAt')}>
        {formatDateTime(r.notifiedAt)}
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.relocationRespondBy')}>
        {formatDateTime(r.respondBy)}
      </Descriptions.Item>
      <Descriptions.Item label={t('ui.relocationDays')}>{r.remainingDays}</Descriptions.Item>
      <Descriptions.Item label={t('ui.relocationValue')}>
        <Typography.Text strong>{formatVnd(r.remainingValue)}</Typography.Text>
      </Descriptions.Item>
      {r.toSlotNumber !== null && (
        <>
          <Descriptions.Item label={t('ui.relocationNewSlot')}>
            {r.toMachineDisplayName} — {t('ui.mySlotsSlot')} #{r.toSlotNumber}
          </Descriptions.Item>
          <Descriptions.Item label={t('ui.relocationResumedAt')}>
            {r.resumedAt ? formatDateTime(r.resumedAt) : t('ui.relocationNotResumed')}
          </Descriptions.Item>
        </>
      )}
      {r.returnMethod && (
        <Descriptions.Item label={t('ui.returnMethod')}>
          {t(`bottleReturnMethod.${r.returnMethod}`)}
          {r.shippingAddress && ` — ${r.shippingAddress}`}
        </Descriptions.Item>
      )}
      {r.refundReference && (
        <Descriptions.Item label={t('ui.payoutTransferReference')}>
          {r.refundReference} ({formatDateTime(r.refundedAt)})
        </Descriptions.Item>
      )}
    </Descriptions>
  );
}

function ChoiceForm({ relocation }: { relocation: RentalRelocationDetail }) {
  const { t } = useI18n();
  const choose = useChooseRelocation();
  const canMove = relocation.canRelocate && relocation.candidateSlots.length > 0;
  const [picked, setPicked] = useState<'RELOCATE' | 'REFUND'>('RELOCATE');
  // Hết slot phù hợp, hoặc hóa đơn không chuyển được, thì chỉ còn hoàn tiền.
  const choice = canMove ? picked : 'REFUND';
  const [toSlotId, setToSlotId] = useState<string | undefined>();
  const [returnMethod, setReturnMethod] =
    useState<NonNullable<RentalRelocationChoice['returnMethod']>>('WAREHOUSE_PICKUP');
  const [address, setAddress] = useState('');

  const isValidSlot = relocation.candidateSlots.some((s) => s.slotId === toSlotId);
  const ready =
    choice === 'RELOCATE'
      ? isValidSlot
      : returnMethod === 'WAREHOUSE_PICKUP' || address.trim() !== '';

  const submit = async () => {
    const body: RentalRelocationChoice =
      choice === 'RELOCATE'
        ? { choice, toSlotId }
        : {
            choice,
            returnMethod,
            ...(returnMethod === 'SHIP_TO_BRAND' ? { shippingAddress: address.trim() } : {}),
          };
    try {
      await choose.mutateAsync({ id: relocation.id, body });
      message.success(t('ui.relocationChosen'));
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  return (
    <div style={{ marginTop: 24 }}>
      <Typography.Title level={5}>{t('ui.relocationChoose')}</Typography.Title>
      {canMove ? (
        <Radio.Group value={choice} onChange={(e) => setPicked(e.target.value)}>
          <Radio value="RELOCATE">{t('ui.relocationChoiceMove')}</Radio>
          <Radio value="REFUND">{t('ui.relocationChoiceRefund')}</Radio>
        </Radio.Group>
      ) : (
        <Alert
          type="info"
          showIcon
          message={t(relocation.canRelocate ? 'ui.relocationNoSlots' : 'ui.relocationOnlyRefund')}
        />
      )}

      <div style={{ margin: '16px 0' }}>
        {choice === 'RELOCATE' ? (
          <>
            <Typography.Paragraph type="secondary">
              {t('ui.relocationMoveHint', { days: relocation.remainingDays })}
            </Typography.Paragraph>
            <Select
              style={{ width: '100%' }}
              aria-label={t('ui.relocationNewSlot')}
              placeholder={t('ui.relocationPickSlot')}
              value={toSlotId}
              onChange={setToSlotId}
              showSearch
              optionFilterProp="label"
              options={relocation.candidateSlots.map((s) => ({
                value: s.slotId,
                label: `${s.locationName} — ${s.machineDisplayName} — ${t('ui.mySlotsSlot')} #${s.slotNumber}`,
              }))}
            />
          </>
        ) : (
          <>
            <Typography.Paragraph type="secondary">
              {t('ui.relocationRefundHint', { amount: formatVnd(relocation.remainingValue) })}
            </Typography.Paragraph>
            <Radio.Group value={returnMethod} onChange={(e) => setReturnMethod(e.target.value)}>
              <Radio value="WAREHOUSE_PICKUP">{t('bottleReturnMethod.WAREHOUSE_PICKUP')}</Radio>
              <Radio value="SHIP_TO_BRAND">{t('bottleReturnMethod.SHIP_TO_BRAND')}</Radio>
            </Radio.Group>
            {returnMethod === 'SHIP_TO_BRAND' && (
              <Input
                style={{ marginTop: 12 }}
                maxLength={500}
                placeholder={t('ui.relocationAddress')}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            )}
          </>
        )}
      </div>

      <Popconfirm
        title={t('ui.relocationConfirm')}
        okText={t('ui.confirm')}
        cancelText={t('ui.cancel')}
        onConfirm={() => void submit()}
        disabled={!ready}
      >
        <Button type="primary" disabled={!ready} loading={choose.isPending}>
          {t('ui.relocationSubmit')}
        </Button>
      </Popconfirm>
    </div>
  );
}

function RefundForm({ relocation }: { relocation: RentalRelocationDetail }) {
  const { t } = useI18n();
  const refund = useRefundRelocation();
  const [reference, setReference] = useState('');

  const submit = async () => {
    try {
      await refund.mutateAsync({ id: relocation.id, refundReference: reference.trim() });
      message.success(t('ui.relocationRefundDone'));
    } catch (error) {
      if (!(error instanceof ReauthCancelled)) message.error(errorMessage(error, t));
    }
  };

  return (
    <div style={{ marginTop: 24 }}>
      <Typography.Title level={5}>{t('ui.relocationRecordRefund')}</Typography.Title>
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('ui.relocationRecordRefundHint', {
          amount: formatVnd(relocation.remainingValue),
        })}
      />
      <Input
        maxLength={100}
        placeholder={t('ui.payoutTransferReference')}
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <Button
        type="primary"
        style={{ marginTop: 12 }}
        loading={refund.isPending}
        disabled={!reference.trim()}
        onClick={() => void submit()}
      >
        {t('ui.relocationRecordRefund')}
      </Button>
    </div>
  );
}
