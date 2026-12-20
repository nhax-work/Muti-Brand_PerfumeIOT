import {
  AlertOutlined,
  CheckCircleOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  ToolOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import type { MessageKey } from '@scentstation/i18n';
import {
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { useAuth } from '@/shared/auth';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { useRecordParam } from '@/shared/record-param';
import { RowActions, StatusChips } from '@/shared/table';
import { useNameLookups } from '@/shared/lookups';
import {
  type Alert,
  type AlertSeverity,
  type AlertStatus,
  useAcknowledgeAlert,
  useAlert,
  useAlerts,
  useAssignAlert,
  useCloseAlert,
  useResolveAlert,
} from './api';
import { codeLabel } from '@/shared/codes';
import { Page, PageCard, PageHead } from '@/shared/ui';

const SEVERITY_COLORS: Record<AlertSeverity, { color: string; icon: React.ReactNode }> = {
  INFO: { color: 'blue', icon: <InfoCircleOutlined /> },
  WARNING: { color: 'gold', icon: <ExclamationCircleOutlined /> },
  HIGH: { color: 'orange', icon: <ExclamationCircleOutlined /> },
  CRITICAL: { color: 'red', icon: <AlertOutlined /> },
};

const STATUS_COLORS: Record<AlertStatus, { color: string; icon: React.ReactNode }> = {
  OPEN: { color: 'red', icon: <CloseCircleOutlined /> },
  ACKNOWLEDGED: { color: 'blue', icon: <ClockCircleOutlined /> },
  IN_PROGRESS: { color: 'gold', icon: <ClockCircleOutlined /> },
  RESOLVED: { color: 'green', icon: <CheckCircleOutlined /> },
  CLOSED: { color: 'default', icon: <CheckCircleOutlined /> },
};

function SeverityTag({ severity }: { readonly severity: AlertSeverity }) {
  const { t } = useI18n();
  const meta = SEVERITY_COLORS[severity] ?? { color: 'default', icon: null };
  return (
    <Tag color={meta.color} icon={meta.icon}>
      {t(`alertSeverity.${severity}` as MessageKey)}
    </Tag>
  );
}

function StatusTag({ status }: { readonly status: AlertStatus }) {
  const { t } = useI18n();
  const meta = STATUS_COLORS[status] ?? { color: 'default', icon: null };
  return (
    <Tag color={meta.color} icon={meta.icon}>
      {t(`alertStatus.${status}` as MessageKey)}
    </Tag>
  );
}

/**
 * Màn hình quản lý và theo dõi cảnh báo vận hành máy & slot (FR-ALR-06, FR-ALR-08, FR-ALR-11, FR-ALR-12).
 * Phân quyền:
 * - Platform Super Admin & Operations Staff: xem toàn bộ cảnh báo hệ thống, tiếp nhận, phân công, giải quyết, đóng.
 * - Brand Admin: chỉ xem cảnh báo ảnh hưởng tới slot của thương hiệu mình, không nhận affectedBrandIds (BR-012).
 */
const ALERT_STATUSES: readonly AlertStatus[] = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED'];

export default function AlertsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const canHandle = user?.permissions.includes('alert.handle') ?? false;

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [severity, setSeverity] = useState<AlertSeverity | undefined>();
  const [status, setStatus] = useState<AlertStatus | undefined>();
  const [selectedId, setSelectedId] = useRecordParam();

  // Modals state
  const [resolveAlertId, setResolveAlertId] = useState<string | null>(null);
  const [resolveForm] = Form.useForm<{ resolution: string }>();

  const list = useAlerts({ page, pageSize, severity, status });
  const names = useNameLookups();
  const detail = useAlert(selectedId);

  const ackMutation = useAcknowledgeAlert();
  const assignMutation = useAssignAlert();
  const resolveMutation = useResolveAlert();
  const closeMutation = useCloseAlert();

  const handleAcknowledge = async (id: string) => {
    try {
      await ackMutation.mutateAsync(id);
      void message.success(t('ui.alertAcknowledgeSuccess'));
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  // ADR-0066: cảnh báo tự giao người phụ trách máy; chỉ tự nhận cảnh báo chưa có người.
  const handleClaim = async (id: string) => {
    if (!user) return;
    try {
      await assignMutation.mutateAsync({ id, assignedTo: user.id });
      void message.success(t('ui.claimWorkDone'));
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const handleResolveSubmit = async (values: { resolution: string }) => {
    if (!resolveAlertId) return;
    try {
      await resolveMutation.mutateAsync({ id: resolveAlertId, resolution: values.resolution });
      void message.success(t('ui.alertResolveSuccess'));
      setResolveAlertId(null);
      resolveForm.resetFields();
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const handleClose = async (id: string) => {
    try {
      await closeMutation.mutateAsync(id);
      void message.success(t('ui.alertCloseSuccess'));
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const columns: ColumnsType<Alert> = [
    {
      title: t('ui.alertTitleLabel'),
      dataIndex: 'title',
      key: 'title',
      render: (val: string, record) => (
        <Space direction="vertical" size={2}>
          <Typography.Text strong>{val}</Typography.Text>
          <Typography.Text type="secondary" className="table-subline">
            {codeLabel(t, 'alertType', record.type)}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.alertSeverityLabel'),
      dataIndex: 'severity',
      key: 'severity',
      width: 130,
      render: (val: AlertSeverity) => <SeverityTag severity={val} />,
    },
    {
      title: t('ui.alertStatusLabel'),
      dataIndex: 'status',
      key: 'status',
      width: 140,
      render: (val: AlertStatus) => <StatusTag status={val} />,
    },
    {
      title: t('ui.alertOccurrenceCount'),
      dataIndex: 'occurrenceCount',
      key: 'occurrenceCount',
      width: 100,
    },
    {
      title: t('ui.alertLastOccurredAt'),
      dataIndex: 'lastOccurredAt',
      key: 'lastOccurredAt',
      width: 170,
      render: (val: string) => formatDateTime(val),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, record) => (
        <RowActions
          primary={{
            key: 'view',
            label: t('ui.viewDetail'),
            onClick: () => setSelectedId(record.id),
          }}
          actions={[
            {
              key: 'ack',
              label: t('ui.alertAcknowledge'),
              icon: <CheckOutlined />,
              visible: canHandle && record.status === 'OPEN',
              disabled: ackMutation.isPending,
              onClick: () => handleAcknowledge(record.id),
            },
            {
              key: 'resolve',
              label: t('ui.alertResolve'),
              icon: <ToolOutlined />,
              visible: canHandle && (record.status === 'OPEN' || record.status === 'ACKNOWLEDGED'),
              onClick: () => {
                setResolveAlertId(record.id);
                resolveForm.setFieldsValue({ resolution: record.resolution ?? '' });
              },
            },
            {
              key: 'claim',
              label: t('ui.claimWork'),
              icon: <UserAddOutlined />,
              visible: canHandle && record.status !== 'CLOSED' && !record.assignedTo,
              disabled: assignMutation.isPending,
              onClick: () => handleClaim(record.id),
            },
            {
              key: 'close',
              label: t('ui.alertClose'),
              danger: true,
              visible: canHandle && record.status === 'RESOLVED',
              confirm: { title: t('ui.alertCloseConfirm'), okText: t('ui.confirm') },
              onClick: () => handleClose(record.id),
            },
          ]}
        />
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'BRAND_ADMIN']}>
      <Page>
        <PageHead title={t('ui.alerts')} />
        <PageCard
          filters={
            <>
              {' '}
              <StatusChips
                value={status}
                onChange={(val) => {
                  setStatus(val);
                  setPage(1);
                }}
                options={ALERT_STATUSES.map((value) => ({
                  value,
                  label: t(`alertStatus.${value}`),
                }))}
              />
              <Select<AlertSeverity | 'ALL'>
                value={severity ?? 'ALL'}
                style={{ width: 150 }}
                onChange={(val) => {
                  setSeverity(val === 'ALL' ? undefined : val);
                  setPage(1);
                }}
                options={[
                  { value: 'ALL', label: t('ui.filterAllSeverities') },
                  { value: 'INFO', label: t('alertSeverity.INFO') },
                  { value: 'WARNING', label: t('alertSeverity.WARNING') },
                  { value: 'HIGH', label: t('alertSeverity.HIGH') },
                  { value: 'CRITICAL', label: t('alertSeverity.CRITICAL') },
                ]}
              />
            </>
          }
        >
          <Table<Alert>
            rowKey="id"
            columns={columns}
            dataSource={list.data?.items ?? []}
            loading={list.isLoading}
            pagination={{
              current: page,
              pageSize,
              total: list.data?.meta.total ?? 0,
              showSizeChanger: true,
              onChange: (p, ps) => {
                setPage(p);
                setPageSize(ps);
              },
            }}
          />
        </PageCard>

        {/* Modal ghi nội dung giải quyết */}
        <Modal
          title={t('ui.alertResolveTitle')}
          open={resolveAlertId !== null}
          onCancel={() => {
            setResolveAlertId(null);
            resolveForm.resetFields();
          }}
          onOk={() => resolveForm.submit()}
          confirmLoading={resolveMutation.isPending}
        >
          <Form form={resolveForm} layout="vertical" onFinish={handleResolveSubmit}>
            <Form.Item
              name="resolution"
              label={t('ui.alertResolution')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input.TextArea rows={4} placeholder={t('ui.alertResolvePlaceholder')} />
            </Form.Item>
          </Form>
        </Modal>

        {/* Drawer xem chi tiết */}
        <Drawer
          title={t('ui.alertDetailTitle')}
          width={560}
          open={selectedId !== null}
          onClose={() => setSelectedId(null)}
        >
          {detail.data ? (
            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label={t('ui.alertTitleLabel')}>
                {detail.data.title}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertTypeLabel')}>
                <Tag>{codeLabel(t, 'alertType', detail.data.type)}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertSeverityLabel')}>
                <SeverityTag severity={detail.data.severity} />
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertStatusLabel')}>
                <StatusTag status={detail.data.status} />
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertDescriptionLabel')}>
                {detail.data.description || '—'}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertMachineLabel')}>
                {names.machineName(detail.data.machineId)}
              </Descriptions.Item>
              {detail.data.slotId && (
                <Descriptions.Item label={t('ui.alertSlotLabel')}>
                  {names.slotLabel(detail.data.slotId)}
                </Descriptions.Item>
              )}
              <Descriptions.Item label={t('ui.alertOccurrenceCount')}>
                {detail.data.occurrenceCount}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertFirstOccurredAt')}>
                {formatDateTime(detail.data.firstOccurredAt)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertLastOccurredAt')}>
                {formatDateTime(detail.data.lastOccurredAt)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertAcknowledgedBy')}>
                {detail.data.acknowledgedBy
                  ? `${names.userName(detail.data.acknowledgedBy)} (${formatDateTime(detail.data.acknowledgedAt)})`
                  : '—'}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertAssignedTo')}>
                {names.userName(detail.data.assignedTo)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertResolvedBy')}>
                {detail.data.resolvedBy
                  ? `${names.userName(detail.data.resolvedBy)} (${formatDateTime(detail.data.resolvedAt)})`
                  : '—'}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.alertResolution')}>
                {detail.data.resolution || '—'}
              </Descriptions.Item>
              {detail.data.affectedBrandIds && detail.data.affectedBrandIds.length > 0 && (
                <Descriptions.Item label={t('ui.alertAffectedBrands')}>
                  <Space wrap>
                    {detail.data.affectedBrandIds.map((bId) => (
                      <Tag key={bId}>{names.brandName(bId)}</Tag>
                    ))}
                  </Space>
                </Descriptions.Item>
              )}
            </Descriptions>
          ) : (
            <Empty description={t('ui.noAlertsFound')} />
          )}
        </Drawer>
      </Page>
    </RequireRole>
  );
}
