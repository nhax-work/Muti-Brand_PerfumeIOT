import {
  CameraOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  ToolOutlined,
  UploadOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Descriptions,
  Drawer,
  Form,
  Image,
  Input,
  Modal,
  Radio,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Timeline,
  Typography,
  Upload,
  message,
  type UploadFile,
} from 'antd';
import type { MessageKey } from '@scentstation/i18n';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { useMachines } from '@/routes/machines/api';
import { DeviceTestDrawer } from '@/routes/machines/components/DeviceTestDrawer';
import { MachineTestConfirmation } from '@/routes/machines/components/MachineTestConfirmation';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime } from '@/shared/format';
import { RowActions, StatusChips } from '@/shared/table';
import { useI18n } from '@/shared/i18n';
import { useRecordParam } from '@/shared/record-param';
import { ACCEPTED_IMAGE_TYPES, bytesToMb, validateImageFile } from '@/shared/image-upload';
import { useAssignableStaff } from '@/shared/lookups';
import {
  type AlertSeverity,
  type MaintenanceTicket,
  type MaintenanceTicketCreate,
  type MaintenanceTicketResolve,
  type MaintenanceTicketWarranty,
  type PostTestSubmit,
  type TicketPriority,
  type TicketStatus,
  useAssignMaintenanceTicket,
  useCreateMaintenanceTicket,
  useMaintenanceActivities,
  useMaintenanceTicket,
  useMaintenanceTickets,
  useResolveMaintenanceTicket,
  useSendTicketToWarranty,
  useStartMaintenanceTicket,
  useSubmitPostTest,
  useUploadMaintenanceEvidence,
} from './api';

/** Bốn bước kiểm tra sau bảo trì, dùng chung cho phiếu sửa và phiếu định kỳ (ADR-0037 mục 1.4). */
const CHECKLIST_STEPS = [
  'ui.ticketCheckPower',
  'ui.ticketCheckDry',
  'ui.ticketCheckSpray',
  'ui.ticketCheckClean',
] as const;

const MAX_EVIDENCE_PHOTOS = 5;

/**
 * Phiếu chưa bắt đầu xử lý, hoặc đang chờ nhà cung cấp bảo hành, nên còn mở được tại máy (FR-MNT-05,
 * FR-MNT-20).
 */
/** Chip lọc: các bước chính của phiếu, theo thứ tự xử lý. */
const FILTER_STATUSES: readonly TicketStatus[] = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'POST_TEST',
  'RESOLVED',
  'CLOSED',
];

const STARTABLE_STATUSES: readonly TicketStatus[] = [
  'OPEN',
  'ASSIGNED',
  'REOPENED',
  'WAITING_PART',
];

/** Nhóm phiếu bảo hành (FR-MNT-20, ADR-0038 mục 2). */
const WARRANTY = 'WARRANTY';

/** Nhóm người dùng chọn khi tạo phiếu; các nhóm khác chỉ hệ thống tạo (ADR-0038 mục 2). */
const USER_CATEGORIES = ['REPAIR', WARRANTY, 'OTHER'] as const;

/** Nhóm có nhãn; phiếu cũ nhập tự do thì hiện nguyên chuỗi. */
const CATEGORY_LABELS: Partial<Record<string, MessageKey>> = {
  REPAIR: 'ticketCategory.REPAIR',
  WARRANTY: 'ticketCategory.WARRANTY',
  OTHER: 'ticketCategory.OTHER',
  PERIODIC_INSPECTION: 'ticketCategory.PERIODIC_INSPECTION',
  CONSECUTIVE_DISPENSE_FAILURES: 'ticketCategory.CONSECUTIVE_DISPENSE_FAILURES',
  ACTUATOR_FAULT: 'ticketCategory.ACTUATOR_FAULT',
  MACHINE_OFFLINE: 'ticketCategory.MACHINE_OFFLINE',
  OPERATOR_MAINTENANCE: 'ticketCategory.OPERATOR_MAINTENANCE',
};

/** Còn gửi bảo hành được: chưa ghi kết quả, chưa PASS, chưa đóng (khớp API). */
const WARRANTY_SENDABLE: readonly TicketStatus[] = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_PART',
  'REOPENED',
];

/** Nhãn thao tác trong nhật ký; mã chưa có nhãn thì hiện nguyên mã. */
const ACTIVITY_LABELS: Partial<Record<string, MessageKey>> = {
  CREATED: 'maintenanceActivity.CREATED',
  ASSIGNED: 'maintenanceActivity.ASSIGNED',
  STARTED: 'maintenanceActivity.STARTED',
  RESOLVED: 'maintenanceActivity.RESOLVED',
  POST_TEST: 'maintenanceActivity.POST_TEST',
  EVIDENCE_UPLOADED: 'maintenanceActivity.EVIDENCE_UPLOADED',
  WARRANTY_SENT: 'maintenanceActivity.WARRANTY_SENT',
  CANCELLED: 'maintenanceActivity.CANCELLED',
};

export default function MaintenanceTicketsPage() {
  const [testFor, setTestFor] = useState<MaintenanceTicket | null>(null);
  const [checklistTestFor, setChecklistTestFor] = useState<MaintenanceTicket | null>(null);
  const { t } = useI18n();

  // Filters
  const [machineId, setMachineId] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<TicketStatus | undefined>(undefined);
  const [severity, setSeverity] = useState<AlertSeverity | undefined>(undefined);
  const [priority, setPriority] = useState<TicketPriority | undefined>(undefined);
  const [page, setPage] = useState<number>(1);
  const pageSize = 15;

  const {
    data: ticketsRes,
    isLoading,
    refetch,
  } = useMaintenanceTickets({
    page,
    pageSize,
    machineId,
    status,
    severity,
    priority,
  });

  const { data: machinesRes } = useMachines({ page: 1, pageSize: 200 });

  // Mutations
  const createMutation = useCreateMaintenanceTicket();
  const assignMutation = useAssignMaintenanceTicket();
  const startMutation = useStartMaintenanceTicket();
  const resolveMutation = useResolveMaintenanceTicket();
  const postTestMutation = useSubmitPostTest();
  const uploadEvidenceMutation = useUploadMaintenanceEvidence();
  const warrantyMutation = useSendTicketToWarranty();

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [assignTicketId, setAssignTicketId] = useState<string | null>(null);
  const [resolveTicketId, setResolveTicketId] = useState<string | null>(null);
  const [postTestTicketId, setPostTestTicketId] = useState<string | null>(null);
  const [warrantyTicketId, setWarrantyTicketId] = useState<string | null>(null);
  const [viewTicketId, setViewTicketId] = useRecordParam();
  const [resolvePhotos, setResolvePhotos] = useState<UploadFile[]>([]);
  const [postTestPhotos, setPostTestPhotos] = useState<UploadFile[]>([]);

  // Forms
  const [createForm] = Form.useForm<MaintenanceTicketCreate & { dueAtDate?: dayjs.Dayjs }>();
  const [assignForm] = Form.useForm<{ assignedTo: string; notes?: string }>();
  const staff = useAssignableStaff();
  const [resolveForm] = Form.useForm<MaintenanceTicketResolve & { costAmount?: string }>();
  const [postTestForm] = Form.useForm<PostTestSubmit>();
  const [warrantyForm] = Form.useForm<MaintenanceTicketWarranty>();
  const createCategory = Form.useWatch('category', createForm);

  const tickets = useMemo(() => ticketsRes?.items ?? [], [ticketsRes]);

  const { data: viewingTicket } = useMaintenanceTicket(viewTicketId ?? undefined);
  const { data: activities } = useMaintenanceActivities(viewTicketId ?? undefined);

  // Handlers
  const handleCreate = async () => {
    try {
      const values = await createForm.validateFields();
      await createMutation.mutateAsync({
        machineId: values.machineId,
        category: values.category,
        severity: values.severity,
        priority: values.priority,
        description: values.description,
        dueAt: values.dueAtDate ? values.dueAtDate.toISOString() : undefined,
        ...(values.category === WARRANTY
          ? {
              warrantyProvider: values.warrantyProvider?.trim(),
              warrantyReference: values.warrantyReference?.trim() || undefined,
            }
          : {}),
      });
      message.success(t('ui.success'));
      setIsCreateOpen(false);
      createForm.resetFields();
    } catch (err) {
      showError(err);
    }
  };

  const handleWarranty = async () => {
    if (!warrantyTicketId) return;
    try {
      const values = await warrantyForm.validateFields();
      await warrantyMutation.mutateAsync({
        id: warrantyTicketId,
        body: {
          warrantyProvider: values.warrantyProvider?.trim() || undefined,
          warrantyReference: values.warrantyReference?.trim() || undefined,
          notes: values.notes?.trim() || undefined,
        },
      });
      message.success(t('ui.ticketWarrantySent'));
      setWarrantyTicketId(null);
      warrantyForm.resetFields();
    } catch (err) {
      showError(err);
    }
  };

  const categoryLabel = (category: string) => {
    const key = CATEGORY_LABELS[category];
    return key ? t(key) : category;
  };

  const handleAssign = async () => {
    if (!assignTicketId) return;
    try {
      const values = await assignForm.validateFields();
      await assignMutation.mutateAsync({
        id: assignTicketId,
        assignedTo: values.assignedTo,
        notes: values.notes,
      });
      message.success(t('ui.success'));
      setAssignTicketId(null);
      assignForm.resetFields();
    } catch (err) {
      showError(err);
    }
  };

  const handleStart = async (id: string) => {
    try {
      await startMutation.mutateAsync(id);
      message.success(t('ui.ticketStarted'));
    } catch (err) {
      showError(err);
    }
  };

  const checkEvidenceFile = (file: File): boolean => {
    const err = validateImageFile(file, SPEC_CONSTRAINTS.SHIPMENT_PHOTO_MAX_BYTES);
    if (err === 'type') {
      message.error(t('ui.productImageInvalidType'));
      return false;
    }
    if (err === 'size') {
      message.error(
        t('ui.productImageTooLarge', {
          maxMb: bytesToMb(SPEC_CONSTRAINTS.SHIPMENT_PHOTO_MAX_BYTES),
        }),
      );
      return false;
    }
    return true;
  };

  /**
   * Tải ảnh SAU khi đã lưu kết quả. Ảnh lỗi thì vẫn đóng pop-up, vì bấm lưu lại sẽ gửi kết quả lần hai;
   * người dùng tải lại ảnh ở chi tiết phiếu.
   */
  const uploadEvidenceList = async (ticketId: string, files: UploadFile[], notes: string) => {
    try {
      for (const item of files) {
        if (item.originFileObj) {
          await uploadEvidenceMutation.mutateAsync({
            id: ticketId,
            file: item.originFileObj,
            notes,
          });
        }
      }
      message.success(t('ui.success'));
    } catch (err) {
      message.warning(t('ui.ticketEvidencePartial', { reason: errorMessage(err, t) }));
    }
  };

  /** Lỗi nhập liệu đã hiện ngay ở ô nhập; chỉ báo lỗi từ máy chủ. */
  const showError = (err: unknown) => {
    if (err && typeof err === 'object' && 'errorFields' in err) return;
    message.error(errorMessage(err, t));
  };

  const handleResolve = async () => {
    if (!resolveTicketId) return;
    try {
      const values = await resolveForm.validateFields();
      const parts = values.replacementParts
        ? Array.isArray(values.replacementParts)
          ? values.replacementParts
          : String(values.replacementParts)
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
        : undefined;

      await resolveMutation.mutateAsync({
        id: resolveTicketId,
        body: {
          diagnosis: values.diagnosis,
          correctiveAction: values.correctiveAction,
          replacementParts: parts,
          cost: values.costAmount ? String(values.costAmount) : undefined,
        },
      });
      await uploadEvidenceList(resolveTicketId, resolvePhotos, t('ui.ticketEvidenceResolveNote'));
      const resolvedTicket = ticketsRes?.items.find((ticket) => ticket.id === resolveTicketId);
      if (resolvedTicket) setChecklistTestFor(resolvedTicket);
      setResolveTicketId(null);
      setResolvePhotos([]);
      resolveForm.resetFields();
    } catch (err) {
      showError(err);
    }
  };

  const handlePostTest = async () => {
    if (!postTestTicketId) return;
    try {
      const values = await postTestForm.validateFields();
      await postTestMutation.mutateAsync({
        id: postTestTicketId,
        body: {
          machineTestConfirmed: true,
          checklistCompleted: true,
          result: values.result,
          notes: values.notes,
        },
      });
      await uploadEvidenceList(
        postTestTicketId,
        postTestPhotos,
        t('ui.ticketEvidencePostTestNote'),
      );
      setPostTestTicketId(null);
      setPostTestPhotos([]);
      postTestForm.resetFields();
    } catch (err) {
      showError(err);
    }
  };

  const activityLabel = (type: string) => {
    const key = ACTIVITY_LABELS[type];
    return key ? t(key) : type;
  };

  const columns: ColumnsType<MaintenanceTicket> = [
    {
      title: t('ui.ticketNumber'),
      dataIndex: 'ticketNumber',
      key: 'ticketNumber',
      // Loại sự cố nằm dưới mã phiếu thay vì một cột riêng, để bảng vừa khung 1280px.
      render: (num: string, record) => (
        <Space direction="vertical" size={0}>
          <a className="text-nowrap" onClick={() => setViewTicketId(record.id)}>
            <strong>{num}</strong>
          </a>
          <Typography.Text type="secondary">{categoryLabel(record.category)}</Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.machine'),
      dataIndex: 'machineId',
      key: 'machineId',
      width: 170,
      render: (mId: string) => {
        const found = machinesRes?.items?.find((m) => m.id === mId);
        return found ? (
          <Space direction="vertical" size={0}>
            {found.displayName}
            <Typography.Text type="secondary">{found.serialNumber}</Typography.Text>
          </Space>
        ) : (
          <code>{mId.slice(0, 8)}</code>
        );
      },
    },
    {
      title: t('ui.ticketPriority'),
      dataIndex: 'priority',
      key: 'priority',
      render: (p: TicketPriority) => {
        const color =
          p === 'CRITICAL' ? 'red' : p === 'HIGH' ? 'orange' : p === 'MEDIUM' ? 'blue' : 'default';
        return <Tag color={color}>{t(`ticketPriority.${p}`) ?? p}</Tag>;
      },
    },
    {
      title: t('ui.ticketSeverity'),
      dataIndex: 'severity',
      key: 'severity',
      render: (s: AlertSeverity) => {
        const color = s === 'CRITICAL' ? 'red' : s === 'WARNING' ? 'gold' : 'blue';
        return <Tag color={color}>{t(`alertSeverity.${s}`) ?? s}</Tag>;
      },
    },
    {
      title: t('ui.ticketStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (st: TicketStatus) => {
        const color =
          st === 'OPEN'
            ? 'default'
            : st === 'ASSIGNED'
              ? 'processing'
              : st === 'IN_PROGRESS'
                ? 'warning'
                : st === 'WAITING_PART'
                  ? 'purple'
                  : st === 'RESOLVED'
                    ? 'cyan'
                    : 'success';
        return <Tag color={color}>{t(`ticketStatus.${st}`) ?? st}</Tag>;
      },
    },
    {
      title: t('ui.ticketPostTestResult'),
      dataIndex: 'postTestResult',
      key: 'postTestResult',
      render: (res: string | null) =>
        res === 'PASS' ? (
          <Tag color="green" icon={<CheckCircleOutlined />}>
            {t('ui.postTestPassed')}
          </Tag>
        ) : res === 'FAIL' ? (
          <Tag color="red" icon={<CloseCircleOutlined />}>
            {t('ui.postTestFailed')}
          </Tag>
        ) : (
          '—'
        ),
    },
    {
      title: t('ui.ticketDueAt'),
      dataIndex: 'dueAt',
      key: 'dueAt',
      render: (date: string | null) => formatDateTime(date),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, record) => (
        <RowActions
          primary={{
            key: 'view',
            label: t('ui.details'),
            onClick: () => setViewTicketId(record.id),
          }}
          actions={[
            {
              key: 'testDevice',
              label: t('ui.testTitle'),
              icon: <ToolOutlined />,
              visible: ['IN_PROGRESS', 'POST_TEST'].includes(record.status),
              onClick: () => setTestFor(record),
            },
            {
              key: 'postTest',
              label: t('ui.serviceTestAndChecklist'),
              icon: <CheckCircleOutlined />,
              // API chuyển phiếu sang POST_TEST sau khi ghi kết quả (FR-MNT-11).
              visible:
                record.status === 'POST_TEST' ||
                (record.status === 'RESOLVED' && record.postTestResult !== 'PASS'),
              onClick: () => {
                setChecklistTestFor(record);
              },
            },
            {
              key: 'resolve',
              label: t('ui.ticketResolve'),
              icon: <ToolOutlined />,
              visible: record.status !== 'CLOSED' && record.status !== 'RESOLVED',
              onClick: () => {
                setResolveTicketId(record.id);
                resolveForm.setFieldsValue({
                  diagnosis: record.diagnosis ?? '',
                  correctiveAction: record.correctiveAction ?? '',
                  replacementParts: record.replacementParts ?? [],
                });
              },
            },
            {
              key: 'start',
              label: t('ui.ticketStart'),
              icon: <PlayCircleOutlined />,
              visible: STARTABLE_STATUSES.includes(record.status),
              confirm: {
                title: t('ui.ticketStartConfirmTitle'),
                content: t('ui.ticketStartConfirm'),
              },
              onClick: () => handleStart(record.id),
            },
            {
              key: 'assign',
              label: t('ui.ticketAssign'),
              icon: <UserOutlined />,
              visible: record.status !== 'CLOSED',
              onClick: () => {
                setAssignTicketId(record.id);
                assignForm.setFieldsValue({ assignedTo: record.assignedTo ?? '' });
              },
            },
            {
              key: 'warranty',
              label: t('ui.ticketWarrantySend'),
              icon: <SafetyCertificateOutlined />,
              visible: record.category === WARRANTY && WARRANTY_SENDABLE.includes(record.status),
              onClick: () => {
                setWarrantyTicketId(record.id);
                warrantyForm.setFieldsValue({
                  warrantyProvider: record.warrantyProvider ?? undefined,
                  warrantyReference: record.warrantyReference ?? undefined,
                  notes: undefined,
                });
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF']}>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t('ui.maintenanceTickets')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('ui.maintenanceTicketsSubtitle')}</Typography.Text>
        </div>

        <Card size="small" className="filter-card">
          <StatusChips
            label={t('ui.ticketStatus')}
            value={status}
            onChange={setStatus}
            options={FILTER_STATUSES.map((value) => ({ value, label: t(`ticketStatus.${value}`) }))}
          />
          <Row justify="space-between" align="middle" gutter={[16, 16]}>
            <Col>
              <Space wrap>
                <Select
                  style={{ width: 200 }}
                  placeholder={t('ui.selectMachine')}
                  allowClear
                  value={machineId}
                  onChange={setMachineId}
                  options={(machinesRes?.items ?? []).map((m) => ({
                    label: `${m.displayName} (${m.serialNumber})`,
                    value: m.id,
                  }))}
                />
                <Select
                  style={{ width: 140 }}
                  placeholder={t('ui.ticketPriority')}
                  allowClear
                  value={priority}
                  onChange={setPriority}
                  options={[
                    { label: t('ticketPriority.LOW'), value: 'LOW' },
                    { label: t('ticketPriority.MEDIUM'), value: 'MEDIUM' },
                    { label: t('ticketPriority.HIGH'), value: 'HIGH' },
                    { label: t('ticketPriority.CRITICAL'), value: 'CRITICAL' },
                  ]}
                />
                <Select
                  style={{ width: 140 }}
                  placeholder={t('ui.ticketSeverity')}
                  allowClear
                  value={severity}
                  onChange={setSeverity}
                  options={[
                    { label: t('alertSeverity.INFO'), value: 'INFO' },
                    { label: t('alertSeverity.WARNING'), value: 'WARNING' },
                    { label: t('alertSeverity.CRITICAL'), value: 'CRITICAL' },
                  ]}
                />
              </Space>
            </Col>
            <Col>
              <Space>
                <Button
                  icon={<ReloadOutlined />}
                  onClick={() => void refetch()}
                  loading={isLoading}
                >
                  {t('ui.refresh')}
                </Button>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setIsCreateOpen(true)}
                >
                  {t('ui.createTicket')}
                </Button>
              </Space>
            </Col>
          </Row>
        </Card>

        <Table<MaintenanceTicket>
          rowKey="id"
          columns={columns}
          dataSource={tickets}
          loading={isLoading}
          pagination={{
            current: page,
            pageSize,
            total: ticketsRes?.meta?.total,
            onChange: setPage,
          }}
        />
        {/* Modal Tạo phiếu bảo trì */}
        <Modal
          title={t('ui.createTicket')}
          open={isCreateOpen}
          onOk={handleCreate}
          onCancel={() => setIsCreateOpen(false)}
          confirmLoading={createMutation.isPending}
        >
          <Form form={createForm} layout="vertical">
            <Form.Item name="machineId" label={t('ui.machine')} rules={[{ required: true }]}>
              <Select
                placeholder={t('ui.selectMachine')}
                options={(machinesRes?.items ?? []).map((m) => ({
                  label: `${m.displayName} (${m.serialNumber})`,
                  value: m.id,
                }))}
              />
            </Form.Item>
            <Form.Item name="category" label={t('ui.ticketCategory')} rules={[{ required: true }]}>
              <Select
                placeholder={t('ui.ticketCategoryPlaceholder')}
                options={USER_CATEGORIES.map((c) => ({ label: categoryLabel(c), value: c }))}
              />
            </Form.Item>
            {createCategory === WARRANTY && (
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item
                    name="warrantyProvider"
                    label={t('ui.ticketWarrantyProvider')}
                    rules={[
                      {
                        required: true,
                        whitespace: true,
                        message: t('ui.ticketWarrantyProviderRequired'),
                      },
                      { max: 200 },
                    ]}
                  >
                    <Input />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    name="warrantyReference"
                    label={t('ui.ticketWarrantyReference')}
                    extra={t('ui.ticketWarrantyReferenceHint')}
                    rules={[{ max: 100 }]}
                  >
                    <Input />
                  </Form.Item>
                </Col>
              </Row>
            )}
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="priority"
                  label={t('ui.ticketPriority')}
                  initialValue="MEDIUM"
                  rules={[{ required: true }]}
                >
                  <Select
                    options={[
                      { label: t('ticketPriority.LOW'), value: 'LOW' },
                      { label: t('ticketPriority.MEDIUM'), value: 'MEDIUM' },
                      { label: t('ticketPriority.HIGH'), value: 'HIGH' },
                      { label: t('ticketPriority.CRITICAL'), value: 'CRITICAL' },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  name="severity"
                  label={t('ui.ticketSeverity')}
                  initialValue="WARNING"
                  rules={[{ required: true }]}
                >
                  <Select
                    options={[
                      { label: t('alertSeverity.INFO'), value: 'INFO' },
                      { label: t('alertSeverity.WARNING'), value: 'WARNING' },
                      { label: t('alertSeverity.HIGH'), value: 'HIGH' },
                      { label: t('alertSeverity.CRITICAL'), value: 'CRITICAL' },
                    ]}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="dueAtDate" label={t('ui.ticketDueAt')}>
              <DatePicker showTime style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="description" label={t('ui.description')}>
              <Input.TextArea rows={3} placeholder={t('ui.ticketDescriptionPlaceholder')} />
            </Form.Item>
          </Form>
        </Modal>

        {/* Modal Gửi bảo hành (FR-MNT-20) */}
        <Modal
          title={t('ui.ticketWarrantySendTitle')}
          open={Boolean(warrantyTicketId)}
          onOk={handleWarranty}
          onCancel={() => setWarrantyTicketId(null)}
          confirmLoading={warrantyMutation.isPending}
        >
          <Alert
            type="info"
            showIcon
            message={t('ui.ticketWarrantySendHint')}
            style={{ marginBottom: 16 }}
          />
          <Form form={warrantyForm} layout="vertical">
            <Form.Item
              name="warrantyProvider"
              label={t('ui.ticketWarrantyProvider')}
              rules={[
                {
                  required: true,
                  whitespace: true,
                  message: t('ui.ticketWarrantyProviderRequired'),
                },
                { max: 200 },
              ]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="warrantyReference"
              label={t('ui.ticketWarrantyReference')}
              extra={t('ui.ticketWarrantyReferenceHint')}
              rules={[{ max: 100 }]}
            >
              <Input />
            </Form.Item>
            <Form.Item name="notes" label={t('ui.notes')} rules={[{ max: 1000 }]}>
              <Input.TextArea rows={2} />
            </Form.Item>
          </Form>
        </Modal>

        {/* Modal Phân công */}
        <Modal
          title={t('ui.ticketAssignTitle')}
          open={Boolean(assignTicketId)}
          onOk={handleAssign}
          onCancel={() => setAssignTicketId(null)}
          confirmLoading={assignMutation.isPending}
        >
          <Form form={assignForm} layout="vertical">
            <Form.Item
              name="assignedTo"
              label={t('ui.assignStaffLabel')}
              rules={[{ required: true }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                loading={staff.loading}
                options={staff.options}
                placeholder={t('ui.selectStaffPlaceholder')}
              />
            </Form.Item>
            <Form.Item name="notes" label={t('ui.notes')}>
              <Input.TextArea rows={2} />
            </Form.Item>
          </Form>
        </Modal>

        {/* Modal Ghi nhận xử lý */}
        <Modal
          title={t('ui.ticketResolveTitle')}
          open={Boolean(resolveTicketId)}
          onOk={handleResolve}
          onCancel={() => {
            setResolveTicketId(null);
            setResolvePhotos([]);
          }}
          confirmLoading={resolveMutation.isPending || uploadEvidenceMutation.isPending}
        >
          <Form form={resolveForm} layout="vertical">
            <Form.Item
              name="diagnosis"
              label={t('ui.ticketDiagnosis')}
              rules={[{ required: true }]}
            >
              <Input.TextArea rows={2} placeholder={t('ui.ticketDiagnosisPlaceholder')} />
            </Form.Item>
            <Form.Item
              name="correctiveAction"
              label={t('ui.ticketCorrectiveAction')}
              rules={[{ required: true }]}
            >
              <Input.TextArea rows={2} placeholder={t('ui.ticketCorrectiveActionPlaceholder')} />
            </Form.Item>
            <Form.Item name="replacementParts" label={t('ui.ticketReplacementParts')}>
              <Input placeholder={t('ui.ticketPartsPlaceholder')} />
            </Form.Item>
            <Form.Item name="costAmount" label={t('ui.ticketCost')}>
              <Input placeholder="350000" />
            </Form.Item>
            <Form.Item label={t('ui.ticketEvidenceOptional')}>
              <Upload
                listType="picture-card"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                multiple
                maxCount={MAX_EVIDENCE_PHOTOS}
                fileList={resolvePhotos}
                beforeUpload={(file) => (checkEvidenceFile(file) ? false : Upload.LIST_IGNORE)}
                onChange={({ fileList }) => setResolvePhotos(fileList)}
              >
                {resolvePhotos.length < MAX_EVIDENCE_PHOTOS && (
                  <div>
                    <CameraOutlined />
                    <div style={{ marginTop: 4, fontSize: 12 }}>{t('ui.ticketEvidenceAdd')}</div>
                  </div>
                )}
              </Upload>
            </Form.Item>
          </Form>
        </Modal>

        {/* Modal Checklist sau bảo trì */}
        <Modal
          title={t('ui.ticketPostTestTitle')}
          open={Boolean(postTestTicketId)}
          onOk={handlePostTest}
          onCancel={() => {
            setPostTestTicketId(null);
            setPostTestPhotos([]);
          }}
          confirmLoading={postTestMutation.isPending || uploadEvidenceMutation.isPending}
        >
          <div style={{ marginBottom: 16 }}>
            <Alert type="info" showIcon message={t('ui.checklistRequirement')} />
          </div>
          <Form form={postTestForm} layout="vertical">
            <Form.Item
              name="checklist"
              label={t('ui.ticketChecklistSteps')}
              rules={[
                {
                  validator: (_, value?: string[]) =>
                    value?.length === CHECKLIST_STEPS.length
                      ? Promise.resolve()
                      : Promise.reject(new Error(t('ui.checklistConfirmError'))),
                },
              ]}
            >
              <Checkbox.Group>
                <Space direction="vertical">
                  {CHECKLIST_STEPS.map((step) => (
                    <Checkbox key={step} value={step}>
                      {t(step)}
                    </Checkbox>
                  ))}
                </Space>
              </Checkbox.Group>
            </Form.Item>
            <Form.Item
              name="result"
              label={t('ui.ticketPostTestResult')}
              rules={[{ required: true }]}
            >
              <Radio.Group>
                <Radio value="PASS">{t('ui.ticketPostTestPass')}</Radio>
                <div style={{ marginTop: 8 }}>
                  <Radio value="FAIL">{t('ui.ticketPostTestFail')}</Radio>
                </div>
              </Radio.Group>
            </Form.Item>
            <Form.Item name="notes" label={t('ui.notes')}>
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item label={t('ui.ticketEvidenceOptional')}>
              <Upload
                listType="picture-card"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                multiple
                maxCount={MAX_EVIDENCE_PHOTOS}
                fileList={postTestPhotos}
                beforeUpload={(file) => (checkEvidenceFile(file) ? false : Upload.LIST_IGNORE)}
                onChange={({ fileList }) => setPostTestPhotos(fileList)}
              >
                {postTestPhotos.length < MAX_EVIDENCE_PHOTOS && (
                  <div>
                    <CameraOutlined />
                    <div style={{ marginTop: 4, fontSize: 12 }}>{t('ui.ticketEvidenceAdd')}</div>
                  </div>
                )}
              </Upload>
            </Form.Item>
          </Form>
        </Modal>

        {/* Drawer Chi tiết phiếu & Timeline Hoạt động */}
        <Drawer
          title={
            viewingTicket
              ? `${viewingTicket.ticketNumber} - ${categoryLabel(viewingTicket.category)}`
              : ''
          }
          open={Boolean(viewTicketId)}
          onClose={() => setViewTicketId(null)}
          width={600}
        >
          {viewingTicket && (
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
              <Descriptions column={2} bordered size="small">
                <Descriptions.Item label={t('ui.ticketNumber')}>
                  <strong>{viewingTicket.ticketNumber}</strong>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.ticketStatus')}>
                  <Tag>{t(`ticketStatus.${viewingTicket.status}`) ?? viewingTicket.status}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.ticketPriority')}>
                  <Tag>
                    {t(`ticketPriority.${viewingTicket.priority}`) ?? viewingTicket.priority}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.ticketSeverity')}>
                  <Tag>
                    {t(`alertSeverity.${viewingTicket.severity}`) ?? viewingTicket.severity}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.ticketDueAt')} span={2}>
                  {viewingTicket.dueAt ? formatDateTime(viewingTicket.dueAt) : '-'}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.ticketPostTestResult')} span={2}>
                  {viewingTicket.postTestResult ? (
                    <Tag color={viewingTicket.postTestResult === 'PASS' ? 'green' : 'red'}>
                      {viewingTicket.postTestResult === 'PASS'
                        ? t('ui.postTestPassed')
                        : t('ui.postTestFailed')}
                    </Tag>
                  ) : (
                    '-'
                  )}
                </Descriptions.Item>
                {viewingTicket.warrantyProvider && (
                  <Descriptions.Item label={t('ui.ticketWarrantyProvider')} span={2}>
                    {viewingTicket.warrantyProvider}
                  </Descriptions.Item>
                )}
                {viewingTicket.category === WARRANTY && (
                  <Descriptions.Item label={t('ui.ticketWarrantyReference')} span={2}>
                    {viewingTicket.warrantyReference ?? '-'}
                  </Descriptions.Item>
                )}
                {viewingTicket.diagnosis && (
                  <Descriptions.Item label={t('ui.ticketDiagnosis')} span={2}>
                    {viewingTicket.diagnosis}
                  </Descriptions.Item>
                )}
                {viewingTicket.correctiveAction && (
                  <Descriptions.Item label={t('ui.ticketCorrectiveAction')} span={2}>
                    {viewingTicket.correctiveAction}
                  </Descriptions.Item>
                )}
                {viewingTicket.replacementParts && viewingTicket.replacementParts.length > 0 && (
                  <Descriptions.Item label={t('ui.ticketReplacementParts')} span={2}>
                    {viewingTicket.replacementParts.join(', ')}
                  </Descriptions.Item>
                )}
              </Descriptions>

              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <Typography.Title level={5} style={{ margin: 0 }}>
                    {t('ui.ticketEvidence')}
                  </Typography.Title>
                  {viewingTicket.status !== 'CLOSED' && (
                    <Upload
                      accept={ACCEPTED_IMAGE_TYPES.join(',')}
                      showUploadList={false}
                      beforeUpload={(file) => {
                        if (!checkEvidenceFile(file)) return Upload.LIST_IGNORE;
                        void uploadEvidenceMutation
                          .mutateAsync({ id: viewingTicket.id, file })
                          .then(() => message.success(t('ui.ticketEvidenceUploaded')))
                          .catch(showError);
                        return false;
                      }}
                    >
                      <Button
                        size="small"
                        icon={<UploadOutlined />}
                        loading={uploadEvidenceMutation.isPending}
                      >
                        {t('ui.ticketEvidenceUpload')}
                      </Button>
                    </Upload>
                  )}
                </div>
                {(() => {
                  const evidenceUrls = (activities ?? []).flatMap(
                    (act) => act.attachments?.map((a) => a.url) ?? [],
                  );
                  if (evidenceUrls.length === 0) {
                    return (
                      <Typography.Text type="secondary">
                        {t('ui.ticketEvidenceEmpty')}
                      </Typography.Text>
                    );
                  }
                  return (
                    <Image.PreviewGroup>
                      <Space wrap size={8}>
                        {evidenceUrls.map((url, idx) => (
                          <Image
                            key={`${url}-${idx}`}
                            src={url}
                            width={88}
                            height={88}
                            style={{ objectFit: 'cover', borderRadius: 6 }}
                          />
                        ))}
                      </Space>
                    </Image.PreviewGroup>
                  );
                })()}
              </div>

              <div>
                <Typography.Title level={5}>{t('ui.ticketActivities')}</Typography.Title>
                <Timeline
                  items={(activities ?? []).map((act) => ({
                    color: act.activityType.includes('RESOLV')
                      ? 'blue'
                      : act.activityType.includes('TEST')
                        ? 'green'
                        : 'gray',
                    children: (
                      <div>
                        <strong>{activityLabel(act.activityType)}</strong> -{' '}
                        <span style={{ fontSize: 12, color: '#888' }}>
                          {formatDateTime(act.createdAt)}
                        </span>
                        {act.notes && <p style={{ margin: '4px 0 0' }}>{act.notes}</p>}
                        {act.attachments && act.attachments.length > 0 && (
                          <div style={{ marginTop: 6 }}>
                            <Image.PreviewGroup>
                              <Space wrap size={6}>
                                {act.attachments.map((att, idx) => (
                                  <Image
                                    key={`${att.url}-${idx}`}
                                    src={att.url}
                                    width={56}
                                    height={56}
                                    style={{ objectFit: 'cover', borderRadius: 4 }}
                                  />
                                ))}
                              </Space>
                            </Image.PreviewGroup>
                          </div>
                        )}
                      </div>
                    ),
                  }))}
                />
              </div>
            </Space>
          )}
        </Drawer>
      </Space>
      {checklistTestFor && (
        <MachineTestConfirmation
          key={checklistTestFor.id}
          machineId={checklistTestFor.machineId}
          contextKind="MAINTENANCE"
          contextId={checklistTestFor.id}
          onCancel={() => setChecklistTestFor(null)}
          onContinue={() => {
            setPostTestTicketId(checklistTestFor.id);
            postTestForm.resetFields();
            setChecklistTestFor(null);
          }}
        />
      )}
      {testFor && (
        <DeviceTestDrawer
          machineId={testFor.machineId}
          contextKind="MAINTENANCE"
          contextId={testFor.id}
          onClose={() => setTestFor(null)}
        />
      )}
    </RequireRole>
  );
}
