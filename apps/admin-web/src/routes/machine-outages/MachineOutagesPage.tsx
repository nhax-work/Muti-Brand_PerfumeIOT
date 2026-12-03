import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Input,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime, formatVnd } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  type MachineOutage,
  type MachineOutageDetail,
  type MachineOutageStatus,
  useApproveOutage,
  useMachineOutage,
  useMachineOutages,
  useRejectOutage,
} from './api';

const STATUS_COLOR: Record<MachineOutageStatus, string> = {
  PENDING: 'orange',
  APPROVED: 'green',
  REJECTED: 'red',
};

/** Số giờ ngừng bán, làm tròn một chữ số. Lần chưa kết thúc tính tới hiện tại. */
function outageHours(outage: MachineOutage): number {
  const end = outage.endedAt ? new Date(outage.endedAt).getTime() : Date.now();
  return Math.round((end - new Date(outage.startedAt).getTime()) / 360_000) / 10;
}

/**
 * Máy ngừng bán và bù ngày thuê (FR-SLT-57, 58, ADR-0037 mục 5). Chỉ Platform Super Admin. Hệ thống tự
 * ghi lần ngừng; số ngày bù do máy chủ tính, màn hình chỉ hiện (FE5).
 */
export default function MachineOutagesPage() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<MachineOutageStatus | undefined>('PENDING');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const outages = useMachineOutages({ page, pageSize: 20, status });

  const columns: ColumnsType<MachineOutage> = [
    {
      title: t('ui.outageMachine'),
      key: 'machine',
      render: (_, o) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{o.machineDisplayName}</Typography.Text>
          <Typography.Text type="secondary">{o.locationName}</Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.outageStartedAt'),
      key: 'startedAt',
      render: (_, o) => formatDateTime(o.startedAt),
    },
    {
      title: t('ui.outageEndedAt'),
      key: 'endedAt',
      render: (_, o) =>
        o.endedAt ? formatDateTime(o.endedAt) : <Tag color="red">{t('ui.outageOngoing')}</Tag>,
    },
    {
      title: t('ui.outageDuration'),
      key: 'duration',
      render: (_, o) => t('ui.outageHours', { hours: outageHours(o) }),
    },
    {
      title: t('ui.pricingStatus'),
      key: 'status',
      render: (_, o) => (
        <Tag color={STATUS_COLOR[o.status]}>{codeLabel(t, 'machineOutageStatus', o.status)}</Tag>
      ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, o) => (
        <Button type="link" size="small" onClick={() => setSelectedId(o.id)}>
          {t('ui.payoutDetail')}
        </Button>
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <div style={{ padding: 24, maxWidth: 1300, margin: '0 auto' }}>
        <Typography.Title level={3}>{t('ui.machineOutages')}</Typography.Title>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('ui.machineOutagesHint', {
            hours: SPEC_CONSTRAINTS.OUTAGE_COMPENSATION_MIN_HOURS,
          })}
        />
        <Select<MachineOutageStatus | 'ALL'>
          style={{ width: 200, marginBottom: 16 }}
          value={status ?? 'ALL'}
          onChange={(v) => {
            setStatus(v === 'ALL' ? undefined : v);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('ui.allStatuses') },
            ...(Object.keys(STATUS_COLOR) as MachineOutageStatus[]).map((s) => ({
              value: s,
              label: codeLabel(t, 'machineOutageStatus', s),
            })),
          ]}
        />
        <Table
          rowKey="id"
          loading={outages.isLoading}
          columns={columns}
          dataSource={outages.data?.items ?? []}
          scroll={{ x: 900 }}
          locale={{ emptyText: t('ui.noMachineOutages') }}
          pagination={{
            current: page,
            pageSize: 20,
            total: outages.data?.meta.total ?? 0,
            onChange: setPage,
          }}
        />
        {selectedId && <OutageDrawer id={selectedId} onClose={() => setSelectedId(null)} />}
      </div>
    </RequireRole>
  );
}

function OutageDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useI18n();
  const detail = useMachineOutage(id);
  const approve = useApproveOutage();
  const reject = useRejectOutage();
  const [note, setNote] = useState('');
  const outage = detail.data;

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      setNote('');
      message.success(done);
    } catch (error) {
      if (!(error instanceof ReauthCancelled)) message.error(errorMessage(error, t));
    }
  };

  return (
    <Drawer open width={760} title={t('ui.outageDetail')} onClose={onClose} destroyOnHidden>
      {!outage ? (
        <Spin />
      ) : (
        <>
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label={t('ui.outageMachine')}>
              {outage.machineDisplayName} — {outage.locationName}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.outageStartedAt')}>
              {formatDateTime(outage.startedAt)}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.outageEndedAt')}>
              {outage.endedAt ? formatDateTime(outage.endedAt) : t('ui.outageOngoing')}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.outageDuration')}>
              {t('ui.outageHours', { hours: outageHours(outage) })}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.pricingStatus')}>
              <Tag color={STATUS_COLOR[outage.status]}>
                {codeLabel(t, 'machineOutageStatus', outage.status)}
              </Tag>
            </Descriptions.Item>
            {outage.decidedAt && (
              <Descriptions.Item label={t('ui.outageDecidedBy')}>
                {outage.decidedByName ?? '—'} — {formatDateTime(outage.decidedAt)}
              </Descriptions.Item>
            )}
            {outage.decisionNote && (
              <Descriptions.Item label={t('ui.outageNote')}>
                {outage.decisionNote}
              </Descriptions.Item>
            )}
          </Descriptions>

          <Typography.Title level={5} style={{ marginTop: 24 }}>
            {t('ui.outageCauses')}
          </Typography.Title>
          <Timeline
            items={outage.causes.map((cause) => ({
              children: (
                <>
                  {formatDateTime(cause.occurredAt)} —{' '}
                  <Typography.Text strong>
                    {cause.connectionStatus
                      ? codeLabel(t, 'machineStatus', cause.connectionStatus)
                      : codeLabel(t, 'machineOperatingMode', cause.operatingMode)}
                  </Typography.Text>
                  {cause.reason && (
                    <Typography.Text type="secondary"> ({cause.reason})</Typography.Text>
                  )}
                </>
              ),
            }))}
          />

          {outage.status !== 'REJECTED' && <OutageRentals outage={outage} />}

          {outage.status === 'PENDING' && outage.endedAt === null && (
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 24 }}
              message={t('ui.outageWaitForEnd')}
            />
          )}
          {outage.status === 'PENDING' && outage.endedAt !== null && (
            <div style={{ marginTop: 24 }}>
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 12 }}
                message={t('ui.outageDecisionHint')}
              />
              <Input.TextArea
                rows={3}
                maxLength={1000}
                placeholder={t('ui.outageNotePlaceholder')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <Space style={{ marginTop: 12 }}>
                <Button
                  type="primary"
                  loading={approve.isPending}
                  onClick={() =>
                    void run(
                      () => approve.mutateAsync({ id, note: note.trim() || undefined }),
                      t('ui.outageApproved'),
                    )
                  }
                >
                  {t('ui.outageApprove')}
                </Button>
                <Button
                  danger
                  loading={reject.isPending}
                  disabled={!note.trim()}
                  onClick={() =>
                    void run(
                      () => reject.mutateAsync({ id, reason: note.trim() }),
                      t('ui.outageRejected'),
                    )
                  }
                >
                  {t('ui.outageReject')}
                </Button>
              </Space>
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}

function OutageRentals({ outage }: { outage: MachineOutageDetail }) {
  const { t } = useI18n();
  const columns: ColumnsType<MachineOutageDetail['rentals'][number]> = [
    {
      title: t('ui.payoutBrand'),
      key: 'brand',
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <span>{r.brandName}</span>
          <Typography.Text type="secondary">
            {t('ui.mySlotsSlot')} #{r.slotNumber} — {r.invoiceNumber ?? '—'}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.outageDays'),
      key: 'days',
      render: (_, r) => <Typography.Text strong>+{r.days}</Typography.Text>,
    },
    {
      title: t('ui.outageEndsAtChange'),
      key: 'endsAt',
      render: (_, r) => `${formatDateTime(r.previousEndsAt)} → ${formatDateTime(r.newEndsAt)}`,
    },
  ];
  const deducted = outage.rentals.filter((r) => Number(r.deductedGraceFee) > 0);

  return (
    <>
      <Typography.Title level={5}>
        {t(outage.status === 'PENDING' ? 'ui.outageRentalsPreview' : 'ui.outageRentalsDone')}
      </Typography.Title>
      <Table
        rowKey="rentalId"
        size="small"
        columns={columns}
        dataSource={outage.rentals}
        pagination={false}
        scroll={{ x: 600 }}
        locale={{ emptyText: t('ui.outageNoRentals') }}
      />
      {deducted.map((r) => (
        <Alert
          key={r.rentalId}
          type="warning"
          showIcon
          style={{ marginTop: 12 }}
          message={t('ui.outageDeductedFee', {
            brand: r.brandName,
            amount: formatVnd(r.deductedGraceFee),
          })}
        />
      ))}
    </>
  );
}
