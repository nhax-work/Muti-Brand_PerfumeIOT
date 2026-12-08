import {
  CloseCircleOutlined,
  MinusCircleOutlined,
  PlusOutlined,
  PrinterOutlined,
} from '@ant-design/icons';
import {
  Button,
  Form,
  Image,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
  type UploadFile,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDate, formatDateTime } from '@/shared/format';
import { ReauthCancelled } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import {
  type DecantSession,
  type InventoryBatch,
  useCancelDecantSession,
  useCreateDecantSession,
  useDecantSessions,
  useInventoryBatches,
  useSealLabels,
} from './api';
import { PhotoPicker } from './ShipmentPhotos';
import { PHOTO_MAX_PER_KIND } from './shipment-photos';

/** Số ml dạng 1.234,5 theo tiếng Việt. */
const ml = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

interface CreateValues {
  batchId: string;
  originalCount: number;
  outputVolumesMl: (number | null)[];
  notes?: string;
  photos: UploadFile[];
}

/**
 * FR-INV-40, ADR-0038 mục 5.2, 5.3: kho mở nguyên chai gốc, rót hết sang chai nền tảng, rồi in tem niêm
 * phong dán lên nắp từng chai. Máy chủ quyết định ml vào, hao hụt và có cho tạo hay không — màn hình chỉ
 * hiện lỗi máy chủ trả về. Brand Admin xem phiếu của mình, không thấy mã tem.
 */
export function DecantTab({ canManage }: { readonly canManage: boolean }) {
  const { t } = useI18n();
  const sessions = useDecantSessions();
  const batches = useInventoryBatches();
  const create = useCreateDecantSession();
  const [form] = Form.useForm<CreateValues>();
  const [creating, setCreating] = useState(false);
  const [labelsFor, setLabelsFor] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<DecantSession | null>(null);
  const batchId = Form.useWatch('batchId', form);
  const originalCount = Form.useWatch('originalCount', form);
  const outputVolumes = Form.useWatch('outputVolumesMl', form);
  const estimate = estimateDecant(
    batches.data?.items.find((b) => b.id === batchId),
    originalCount,
    outputVolumes,
  );

  const startCreate = () => {
    form.resetFields();
    form.setFieldsValue({ originalCount: 1, outputVolumesMl: [null], photos: [] });
    setCreating(true);
  };

  const handleCreate = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    try {
      const session = await create.mutateAsync({
        batchId: values.batchId,
        originalCount: values.originalCount,
        outputVolumesMl: values.outputVolumesMl.filter((v): v is number => v !== null),
        ...(values.notes?.trim() ? { notes: values.notes.trim() } : {}),
        photos: values.photos
          .map((f) => f.originFileObj)
          .filter((f): f is NonNullable<typeof f> => !!f),
      });
      void message.success(t('ui.decantCreated'));
      setCreating(false);
      // Phiếu vừa tạo: in tem ngay để dán lên nắp chai trước khi cất vào kho.
      setLabelsFor(session.id);
    } catch (error) {
      void message.error(errorMessage(error, t));
    }
  };

  const columns: ColumnsType<DecantSession> = [
    {
      title: t('ui.decantCreatedAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (value: string) => formatDateTime(value),
    },
    {
      title: t('ui.decantBatch'),
      key: 'batch',
      render: (_, s) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text>
            {s.batchNumber}{' '}
            {s.cancelledAt && <Tag color="default">{t('ui.decantCancelledTag')}</Tag>}
          </Typography.Text>
          <Typography.Text type="secondary">
            {s.brandName} · {s.productName}
          </Typography.Text>
          {s.cancelledAt && (
            <Typography.Text type="secondary" data-testid="decant-cancelled-info">
              {t('ui.decantCancelledInfo', {
                at: formatDateTime(s.cancelledAt),
                name: s.cancelledByName ?? '—',
                reason: s.cancelReason ?? '',
              })}
            </Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: t('ui.decantOriginalBottles'),
      dataIndex: 'originalCount',
      key: 'originalCount',
    },
    {
      title: t('ui.decantVolumes'),
      key: 'volumes',
      render: (_, s) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text>
            {t('ui.decantVolumeInOut', {
              volumeIn: ml(s.volumeInMl),
              volumeOut: ml(s.volumeOutMl),
            })}
          </Typography.Text>
          <Typography.Text
            type={s.lossPercent > SPEC_CONSTRAINTS.DECANT_LOSS_MAX_PERCENT ? 'danger' : 'secondary'}
          >
            {t('ui.decantLossValue', { loss: ml(s.lossMl), percent: ml(s.lossPercent) })}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.decantPlatformBottles'),
      key: 'platform',
      render: (_, s) => (
        <Space size={[4, 4]} wrap>
          {s.platformBottles.map((b) => (
            <Tag key={b.id}>
              {b.identifier} · {ml(b.volumeMl)} ml
            </Tag>
          ))}
          {/* Phiếu đã hủy: chai nền tảng đã bị xóa, chỉ còn mã gạch ngang để đối chiếu tem cũ. */}
          {s.cancelledBottles
            .filter((b) => b.kind === 'PLATFORM')
            .map((b) => (
              <Tag key={b.identifier}>
                <Typography.Text delete type="secondary">
                  {b.identifier} · {ml(b.volumeMl)} ml
                </Typography.Text>
              </Tag>
            ))}
        </Space>
      ),
    },
    {
      title: t('ui.decantPhotosView'),
      key: 'photos',
      render: (_, s) => (
        <Image.PreviewGroup>
          <Space size={4}>
            {s.photos.map((p) => (
              <Image
                key={p.url}
                src={p.url}
                width={40}
                height={40}
                style={{ objectFit: 'cover' }}
              />
            ))}
          </Space>
        </Image.PreviewGroup>
      ),
    },
    {
      title: t('ui.decantPerformedBy'),
      key: 'performedBy',
      render: (_, s) => s.performedByName ?? '—',
    },
    {
      title: t('ui.decantNotes'),
      dataIndex: 'notes',
      key: 'notes',
      render: (value: string | null) => value ?? '—',
    },
    ...(canManage
      ? [
          {
            title: t('ui.actions'),
            key: 'actions',
            render: (_: unknown, s: DecantSession) => {
              if (s.cancelledAt) return null;
              const inStock = s.platformBottles.every((b) => b.status === 'IN_STOCK');
              return (
                <Space orientation="vertical" size={0} align="start">
                  <Button
                    type="link"
                    size="small"
                    icon={<PrinterOutlined />}
                    onClick={() => setLabelsFor(s.id)}
                  >
                    {t('ui.sealLabelsReprint')}
                  </Button>
                  <Tooltip title={inStock ? undefined : t('ui.decantCancelUnavailable')}>
                    <Button
                      type="link"
                      size="small"
                      danger
                      icon={<CloseCircleOutlined />}
                      disabled={!inStock}
                      onClick={() => setCancelling(s)}
                    >
                      {t('ui.decantCancel')}
                    </Button>
                  </Tooltip>
                </Space>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Text type="secondary">{t('ui.decantIntro')}</Typography.Text>
      {canManage && (
        <div>
          <Button type="primary" icon={<PlusOutlined />} onClick={startCreate}>
            {t('ui.decantCreate')}
          </Button>
        </div>
      )}
      <Table<DecantSession>
        rowKey="id"
        loading={sessions.isLoading}
        dataSource={sessions.data?.items ?? []}
        columns={columns}
        pagination={{ pageSize: 20 }}
        scroll={{ x: true }}
      />

      <Modal
        title={t('ui.decantCreate')}
        open={creating}
        onOk={handleCreate}
        okText={t('ui.decantCreate')}
        confirmLoading={create.isPending}
        onCancel={() => setCreating(false)}
        destroyOnHidden
        width={640}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="batchId"
            label={t('ui.decantBatch')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              loading={batches.isLoading}
              placeholder={t('ui.decantBatchPlaceholder')}
              options={(batches.data?.items ?? []).map((b) => ({
                value: b.id,
                label: `${b.batchNumber} · ${b.productName ?? ''}`,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="originalCount"
            label={t('ui.decantOriginalCount')}
            extra={
              <>
                <div>{t('ui.decantOriginalCountHelp')}</div>
                {estimate && (
                  <div data-testid="decant-original-estimate">
                    {t('ui.decantOriginalEstimate', {
                      total: ml(estimate.volumeIn),
                      count: estimate.count,
                      each: ml(estimate.each),
                    })}
                  </div>
                )}
              </>
            }
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <InputNumber
              min={1}
              max={SPEC_CONSTRAINTS.SHIPMENT_RECEIVE_MAX_BOTTLES}
              precision={0}
            />
          </Form.Item>
          <Form.Item
            label={t('ui.decantOutputs')}
            extra={t('ui.decantOutputsHelp', { max: SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML })}
            required
          >
            <Form.List name="outputVolumesMl">
              {(fields, { add, remove }) => (
                <Space orientation="vertical" size={8}>
                  {fields.map((field, index) => (
                    <Space key={field.key} align="baseline">
                      <Form.Item
                        name={field.name}
                        noStyle
                        rules={[{ required: true, message: t('validation.required') }]}
                      >
                        <InputNumber
                          min={0.0001}
                          max={SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML}
                          addonBefore={t('ui.decantOutputBottle', { index: index + 1 })}
                          addonAfter="ml"
                          aria-label={t('ui.decantOutputBottle', { index: index + 1 })}
                        />
                      </Form.Item>
                      {fields.length > 1 && (
                        <MinusCircleOutlined
                          aria-label={t('ui.decantRemoveBottle')}
                          onClick={() => remove(field.name)}
                        />
                      )}
                    </Space>
                  ))}
                  <Button type="dashed" icon={<PlusOutlined />} onClick={() => add(null)}>
                    {t('ui.decantAddBottle')}
                  </Button>
                  {estimate && estimate.volumeOut > 0 && (
                    <Typography.Text
                      data-testid="decant-summary"
                      type={
                        estimate.volumeOut > estimate.volumeIn ||
                        estimate.lossPercent > SPEC_CONSTRAINTS.DECANT_LOSS_MAX_PERCENT
                          ? 'warning'
                          : 'secondary'
                      }
                    >
                      {estimate.volumeOut > estimate.volumeIn
                        ? t('ui.decantSummaryOver', {
                            volumeIn: ml(estimate.volumeIn),
                            volumeOut: ml(estimate.volumeOut),
                          })
                        : t('ui.decantSummary', {
                            volumeIn: ml(estimate.volumeIn),
                            volumeOut: ml(estimate.volumeOut),
                            loss: ml(estimate.volumeIn - estimate.volumeOut),
                          })}
                    </Typography.Text>
                  )}
                </Space>
              )}
            </Form.List>
          </Form.Item>
          <Form.Item
            name="photos"
            label={t('ui.decantPhotos')}
            extra={t('ui.decantPhotosHelp', { max: PHOTO_MAX_PER_KIND })}
            valuePropName="fileList"
            rules={[
              {
                validator: (_, value: UploadFile[] | undefined) =>
                  value && value.length > 0
                    ? Promise.resolve()
                    : Promise.reject(new Error(t('inv.decantPhotoRequired'))),
              },
            ]}
          >
            <PhotoPicker testId="decant-photos" />
          </Form.Item>
          <Form.Item
            name="notes"
            label={t('ui.decantNotes')}
            extra={t('ui.decantNotesHelp', { max: SPEC_CONSTRAINTS.DECANT_LOSS_MAX_PERCENT })}
          >
            <Input.TextArea rows={2} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>

      <SealLabelsModal sessionId={labelsFor} onClose={() => setLabelsFor(null)} />
      <CancelDecantModal session={cancelling} onClose={() => setCancelling(null)} />
    </Space>
  );
}

/**
 * FR-INV-40 AC8, ADR-0041: hủy phiếu nhập sai. Hộp xác nhận nói rõ chai nào về kho, chai nào bị xóa, và nhắc
 * bóc tem đã in. Máy chủ mới quyết định có hủy được không.
 */
function CancelDecantModal({
  session,
  onClose,
}: {
  readonly session: DecantSession | null;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const cancel = useCancelDecantSession();
  const [form] = Form.useForm<{ reason: string }>();

  const handleOk = async () => {
    if (!session) return;
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    try {
      await cancel.mutateAsync({ id: session.id, reason: values.reason.trim() });
      void message.success(t('ui.decantCancelDone'));
      onClose();
    } catch (error) {
      if (!(error instanceof ReauthCancelled)) void message.error(errorMessage(error, t));
    }
  };

  return (
    <Modal
      title={t('ui.decantCancelTitle')}
      open={session !== null}
      onOk={handleOk}
      okText={t('ui.decantCancelConfirm')}
      okButtonProps={{ danger: true }}
      confirmLoading={cancel.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      {session && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <Typography.Paragraph>
            {t('ui.decantCancelExplain', {
              originals: session.originalBottles.map((b) => b.identifier).join(', '),
              platform: session.platformBottles.map((b) => b.identifier).join(', '),
            })}
          </Typography.Paragraph>
          <Form form={form} layout="vertical" preserve={false}>
            <Form.Item
              name="reason"
              label={t('ui.decantCancelReason')}
              rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
            >
              <Input.TextArea
                rows={3}
                maxLength={2000}
                placeholder={t('ui.decantCancelReasonPlaceholder')}
              />
            </Form.Item>
          </Form>
        </Space>
      )}
    </Modal>
  );
}

/**
 * Ước tính để người kho tự đối chiếu trước khi gửi: chai gốc chưa mở nên dung tích mỗi chai lấy trung bình
 * của lô (tổng ml nhập kho / số chai nhận). Số chính thức vẫn do máy chủ tính từ đúng các chai nó chọn.
 */
function estimateDecant(
  batch: InventoryBatch | undefined,
  count: number | null | undefined,
  outputs: readonly (number | null | undefined)[] | undefined,
): {
  count: number;
  each: number;
  volumeIn: number;
  volumeOut: number;
  lossPercent: number;
} | null {
  if (!batch || !count || count < 1 || batch.quantityReceived <= 0) return null;
  const each = batch.receivedVolumeMl / batch.quantityReceived;
  const volumeIn = each * count;
  const volumeOut = (outputs ?? []).reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const lossPercent = volumeIn > 0 ? ((volumeIn - volumeOut) * 100) / volumeIn : 0;
  return { count, each, volumeIn, volumeOut, lossPercent };
}

/**
 * ADR-0038 mục 5.3: mỗi chai nền tảng một ô tem — mã tem, mã chai, sản phẩm, dung tích, hạn dùng. Kho in
 * ra giấy tem chống bóc (để lại chữ VOID khi bóc) và dán lên nắp chai.
 */
function SealLabelsModal({
  sessionId,
  onClose,
}: {
  readonly sessionId: string | null;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const labels = useSealLabels(sessionId);
  return (
    <Modal
      title={t('ui.sealLabelsTitle')}
      open={sessionId !== null}
      onCancel={onClose}
      width={720}
      footer={[
        <Button key="close" onClick={onClose}>
          {t('ui.close')}
        </Button>,
        <Button
          key="print"
          type="primary"
          icon={<PrinterOutlined />}
          disabled={!labels.data?.length}
          onClick={() => window.print()}
        >
          {t('ui.sealLabelsPrint')}
        </Button>,
      ]}
    >
      <div className="seal-labels-print" data-testid="seal-labels">
        {(labels.data ?? []).map((label) => (
          <div key={label.bottleId} className="seal-label">
            <Typography.Text strong className="seal-label-code">
              {label.sealCode}
            </Typography.Text>
            <Typography.Text>{label.identifier}</Typography.Text>
            <Typography.Text type="secondary">
              {label.brandName} · {label.productName}
            </Typography.Text>
            <Typography.Text type="secondary">
              {ml(label.volumeMl)} ml
              {label.expiresAt
                ? ` · ${t('ui.sealLabelExpires', { date: formatDate(label.expiresAt) })}`
                : ''}
            </Typography.Text>
          </div>
        ))}
      </div>
    </Modal>
  );
}
