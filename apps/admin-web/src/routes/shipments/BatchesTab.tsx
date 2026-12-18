import {
  ClockCircleOutlined,
  CloseCircleOutlined,
  FileUnknownOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import type { MessageKey } from '@scentstation/i18n';
import {
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { RowActions, StatusChips, type RowAction } from '@/shared/table';
import {
  type AuthenticityStatus,
  type InventoryBatch,
  useAllBrands,
  useApproveAuthenticity,
  useBrandProducts,
  useCreateInventoryBatch,
  useInventoryBatches,
  useRejectAuthenticity,
  useSubmitAuthenticity,
} from './api';
import { formatDate, formatNumber } from '@/shared/format';
import { PageCard } from '@/shared/ui';

/** Số ml dạng 1.234,5 theo tiếng Việt. */
const ml = (value: number) => formatNumber(value, 2);

const STATUS_TAGS: Record<AuthenticityStatus, { color: string; icon: React.ReactNode }> = {
  NOT_SUBMITTED: { color: 'default', icon: <FileUnknownOutlined /> },
  PENDING: { color: 'gold', icon: <ClockCircleOutlined /> },
  APPROVED: { color: 'green', icon: <SafetyCertificateOutlined /> },
  REJECTED: { color: 'red', icon: <CloseCircleOutlined /> },
};

const DOCUMENT_TYPES: readonly { value: string; label: MessageKey }[] = [
  { value: 'PURCHASE_INVOICE', label: 'ui.documentTypePurchaseInvoice' },
  { value: 'CERTIFICATE_OF_ORIGIN', label: 'ui.documentTypeCertificateOfOrigin' },
  { value: 'DISTRIBUTION_AUTH', label: 'ui.documentTypeDistributionAuth' },
];

/** Giá trị DatePicker của antd — tránh kéo thêm kiểu trực tiếp từ dayjs. */
interface PickedDate {
  toISOString(): string;
}

interface CreateBatchValues {
  brandId: string;
  fragranceProductId: string;
  batchNumber: string;
  quantityReceived: number;
  receivedAt?: PickedDate;
}

interface SubmitValues {
  documentUrl: string;
  documentType: string;
  /** Thương hiệu khai hoặc sửa hạn của lô cùng lúc nộp giấy tờ (ADR-0048). */
  expiryDate?: Dayjs;
}

/** FR-INV-01, 33, 34: Inventory Staff tạo lô thủ công; Brand Admin nộp giấy tờ; Super Admin duyệt/từ chối. */
export function BatchesTab({
  canCreate = false,
  canSubmit,
  canReview,
}: {
  readonly canCreate?: boolean;
  readonly canSubmit: boolean;
  readonly canReview: boolean;
}) {
  const { t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<AuthenticityStatus | undefined>(
    canReview ? 'PENDING' : undefined,
  );
  const batches = useInventoryBatches(statusFilter);
  const brands = useAllBrands(canCreate);
  const products = useBrandProducts(canCreate);
  const createBatch = useCreateInventoryBatch();
  const submit = useSubmitAuthenticity();
  const approve = useApproveAuthenticity();
  const reject = useRejectAuthenticity();

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm] = Form.useForm<CreateBatchValues>();
  const [selectedBrandId, setSelectedBrandId] = useState<string | undefined>(undefined);

  const [submitting, setSubmitting] = useState<InventoryBatch | null>(null);
  const [submitForm] = Form.useForm<SubmitValues>();
  const [rejecting, setRejecting] = useState<InventoryBatch | null>(null);
  const [rejectForm] = Form.useForm<{ reason: string }>();

  const run = async (work: () => Promise<unknown>, success: MessageKey) => {
    try {
      await work();
      void message.success(t(success));
      return true;
    } catch (error) {
      void message.error(errorMessage(error, t));
      return false;
    }
  };

  const handleCreate = async () => {
    const values = await createForm.validateFields().catch(() => null);
    if (!values) return;
    const receivedAt = values.receivedAt
      ? values.receivedAt.toISOString()
      : new Date().toISOString();
    const ok = await run(
      () =>
        createBatch.mutateAsync({
          brandId: values.brandId,
          fragranceProductId: values.fragranceProductId,
          batchNumber: values.batchNumber.trim(),
          quantityReceived: values.quantityReceived,
          receivedAt,
        }),
      'inv.batchCreated',
    );
    if (ok) {
      setCreateOpen(false);
      setSelectedBrandId(undefined);
      createForm.resetFields();
    }
  };

  const handleSubmit = async () => {
    if (!submitting) return;
    const values = await submitForm.validateFields().catch(() => null);
    if (!values) return;
    const ok = await run(
      () =>
        submit.mutateAsync({
          batchId: submitting.id,
          documentUrl: values.documentUrl.trim(),
          documentType: values.documentType,
          // Không nhập lại ngày: API giữ hạn đã lưu của lô; tránh format trên undefined.
          ...(values.expiryDate ? { expiryDate: values.expiryDate.format('YYYY-MM-DD') } : {}),
        }),
      'inv.authenticitySubmitted',
    );
    if (ok) setSubmitting(null);
  };

  const handleReject = async () => {
    if (!rejecting) return;
    const values = await rejectForm.validateFields().catch(() => null);
    if (!values) return;
    const ok = await run(
      () => reject.mutateAsync({ batchId: rejecting.id, reason: values.reason }),
      'inv.batchRejected',
    );
    if (ok) setRejecting(null);
  };

  const columns: ColumnsType<InventoryBatch> = [
    {
      title: t('ui.batchNumberLabel'),
      dataIndex: 'batchNumber',
      key: 'batchNumber',
      render: (value: string) => <Typography.Text strong>{value}</Typography.Text>,
    },
    { title: t('ui.invProduct'), dataIndex: 'productName', key: 'productName' },
    {
      title: t('ui.receivedQuantity'),
      dataIndex: 'quantityReceived',
      key: 'quantityReceived',
      align: 'right',
    },
    {
      title: t('ui.bottleExpiresAt'),
      dataIndex: 'expiresAt',
      key: 'expiresAt',
      className: 'text-nowrap',
      render: (value: string | null) =>
        value ? (
          formatDate(value)
        ) : (
          <Typography.Text type="warning">{t('ui.expiryNotDeclared')}</Typography.Text>
        ),
    },
    {
      // ADR-0038 mục 4.3, 5.4: ml khai, ml nhập kho, ml chiết (hao hụt), ml đã xịt — thương hiệu theo dõi được hàng của mình.
      title: t('ui.batchVolumeChain'),
      key: 'volumeChain',
      render: (_: unknown, record) => (
        <Space direction="vertical" size={0}>
          {record.declaredVolumeMl != null && (
            <Typography.Text type="secondary">
              {t('ui.volumeDeclared', { ml: ml(record.declaredVolumeMl) })}
            </Typography.Text>
          )}
          <Typography.Text>
            {t('ui.volumeReceived', { ml: ml(record.receivedVolumeMl) })}
          </Typography.Text>
          {record.decantedVolumeMl > 0 && (
            <Typography.Text type="secondary">
              {t('ui.volumeDecanted', {
                ml: ml(record.decantedVolumeMl),
                loss: ml(record.decantLossMl),
              })}
            </Typography.Text>
          )}
          <Typography.Text type="secondary">
            {t('ui.volumeConsumed', { ml: ml(record.consumedVolumeMl) })}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.authenticityStatusLabel'),
      dataIndex: 'authenticityStatus',
      key: 'authenticityStatus',
      render: (status: AuthenticityStatus, record) => (
        <Space direction="vertical" size={0}>
          <Tag color={STATUS_TAGS[status].color} icon={STATUS_TAGS[status].icon}>
            {t(`authenticityStatus.${status}` as MessageKey)}
          </Tag>
          {record.authenticityRejectionReason && (
            <Typography.Text type="danger">{record.authenticityRejectionReason}</Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: t('ui.invDocument'),
      dataIndex: 'authenticityDocumentUrl',
      key: 'authenticityDocumentUrl',
      render: (url: string | null) =>
        url ? (
          <Typography.Link href={url} target="_blank" rel="noopener noreferrer">
            {t('ui.viewDocument')}
          </Typography.Link>
        ) : (
          '—'
        ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, record) => {
        const reviewing = canReview && record.authenticityStatus === 'PENDING';
        const submit: RowAction = {
          key: 'submit',
          label: t('ui.submitAuthenticity'),
          visible: canSubmit && record.authenticityStatus !== 'APPROVED',
          onClick: () => {
            setSubmitting(record);
            submitForm.setFieldsValue({
              documentUrl: record.authenticityDocumentUrl ?? '',
              documentType: record.authenticityDocumentType ?? 'PURCHASE_INVOICE',
              // Hạn đã lưu do API giữ; xóa ngày của lô cũ khi mở phiếu khác.
              expiryDate: undefined,
            });
          },
        };
        const approveAction: RowAction = {
          key: 'approve',
          label: t('ui.approveAuthenticity'),
          visible: reviewing,
          confirm: { title: t('ui.approveAuthenticityConfirm', { batch: record.batchNumber }) },
          onClick: () => run(() => approve.mutateAsync(record.id), 'inv.batchApproved'),
        };
        const reject: RowAction = {
          key: 'reject',
          label: t('ui.rejectAuthenticity'),
          danger: true,
          visible: reviewing,
          onClick: () => setRejecting(record),
        };
        return reviewing ? (
          <RowActions primary={approveAction} actions={[reject, submit]} />
        ) : (
          <RowActions primary={submit} />
        );
      },
    },
  ];

  return (
    <>
      <PageCard
        lead={t('ui.batchLead')}
        actions={
          canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              {t('ui.createBatch')}
            </Button>
          )
        }
        filters={
          <StatusChips
            value={statusFilter}
            onChange={setStatusFilter}
            options={(Object.keys(STATUS_TAGS) as AuthenticityStatus[]).map((status) => ({
              value: status,
              label: t(`authenticityStatus.${status}` as MessageKey),
            }))}
          />
        }
      >
        <Table
          columns={columns}
          dataSource={batches.data ? [...batches.data.items] : []}
          rowKey="id"
          loading={batches.isLoading}
          locale={{ emptyText: t('ui.noBatchesFound') }}
          pagination={{ pageSize: 10 }}
        />
      </PageCard>

      <Modal
        title={t('ui.createBatch')}
        okText={t('ui.createBatchSubmit')}
        open={createOpen}
        onOk={handleCreate}
        confirmLoading={createBatch.isPending}
        onCancel={() => {
          setCreateOpen(false);
          setSelectedBrandId(undefined);
          createForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form form={createForm} layout="vertical">
          <Form.Item
            name="brandId"
            label={t('ui.batchBrandLabel')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              loading={brands.isLoading}
              placeholder={t('ui.selectBrandPlaceholder')}
              onChange={(value: string) => {
                setSelectedBrandId(value);
                createForm.setFieldValue('fragranceProductId', undefined);
              }}
              options={(brands.data?.items ?? []).map((b) => ({
                label: b.name,
                value: b.id,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="fragranceProductId"
            label={t('ui.invProduct')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              disabled={!selectedBrandId}
              loading={products.isLoading}
              placeholder={t('ui.selectProductPlaceholder')}
              options={(products.data?.items ?? [])
                .filter((p) => !selectedBrandId || p.brandId === selectedBrandId)
                .map((p) => ({
                  label: p.name,
                  value: p.id,
                }))}
            />
          </Form.Item>
          <Form.Item
            name="batchNumber"
            label={t('ui.batchNumberLabel')}
            rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
          >
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item
            name="quantityReceived"
            label={t('ui.receivedQuantity')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <InputNumber min={1} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="receivedAt"
            label={t('ui.batchReceivedAtLabel')}
            extra={t('ui.batchExpiryByBrandHint')}
          >
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={t('ui.submitAuthenticity')}
        open={submitting !== null}
        onOk={handleSubmit}
        confirmLoading={submit.isPending}
        onCancel={() => setSubmitting(null)}
        destroyOnClose
      >
        <Form form={submitForm} layout="vertical">
          <Form.Item
            name="documentUrl"
            label={t('ui.documentUrlLabel')}
            rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
          >
            <Input maxLength={1000} placeholder="https://" />
          </Form.Item>
          <Form.Item name="documentType" label={t('ui.documentTypeLabel')}>
            <Select options={DOCUMENT_TYPES.map((d) => ({ value: d.value, label: t(d.label) }))} />
          </Form.Item>
          {submitting && !submitting.expiresAt && (
            <Form.Item
              name="expiryDate"
              label={t('ui.batchExpiresAtLabel')}
              extra={t('ui.expirySubmitHint')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <DatePicker minDate={dayjs().add(1, 'day')} style={{ width: '100%' }} />
            </Form.Item>
          )}
        </Form>
      </Modal>

      <Modal
        title={t('ui.rejectAuthenticity')}
        open={rejecting !== null}
        onOk={handleReject}
        confirmLoading={reject.isPending}
        onCancel={() => setRejecting(null)}
        destroyOnClose
      >
        <Form form={rejectForm} layout="vertical">
          <Form.Item
            name="reason"
            label={t('ui.rejectionReasonLabel')}
            rules={[{ required: true, whitespace: true, message: t('inv.reasonRequired') }]}
          >
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
