import { MinusCircleOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons';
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
  Typography,
  message,
  type UploadFile,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { errorMessage } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDate, formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import {
  type DecantSession,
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
          <Typography.Text>{s.batchNumber}</Typography.Text>
          <Typography.Text type="secondary">
            {s.brandName} · {s.productName}
          </Typography.Text>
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
            render: (_: unknown, s: DecantSession) => (
              <Button
                type="link"
                size="small"
                icon={<PrinterOutlined />}
                onClick={() => setLabelsFor(s.id)}
              >
                {t('ui.sealLabelsReprint')}
              </Button>
            ),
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
            extra={t('ui.decantOriginalCountHelp')}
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
                          addonBefore={`#${index + 1}`}
                          addonAfter="ml"
                          aria-label={`${t('ui.decantOutputs')} ${index + 1}`}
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
    </Space>
  );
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
