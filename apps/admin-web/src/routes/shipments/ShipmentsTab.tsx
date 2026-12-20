import {
  AuditOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  PictureOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import type { MessageKey } from '@scentstation/i18n';
import {
  Alert,
  Button,
  Col,
  DatePicker,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
  type UploadFile,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '@/shared/api';
import { formatDate, formatNumber } from '@/shared/format';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { type RowAction, RowActions } from '@/shared/table';
import { PageCard } from '@/shared/ui';
import {
  type Bottle,
  type ShipmentDeclaration,
  type ShipmentPhotoKind,
  type ShipmentStatus,
  useAddShipmentPhoto,
  useBrandProducts,
  useCreateShipmentDeclaration,
  useEmptyBottleIssues,
  useProductInStockBottles,
  useReceiveShipment,
  useRejectShipment,
  useShipmentDeclarations,
} from './api';
import { resizeVolumes } from './bottle-volumes';
import { BottleVolumesField } from './BottleVolumesField';
import { hasAllPhotoKinds, usePhotoKindText } from './shipment-photos';
import { PhotoPicker, ShipmentPhotoGallery, ShipmentPhotosModal } from './ShipmentPhotos';
import { ShipmentEvidenceEditor } from './ShipmentEvidence';

const STATUS_TAGS: Record<ShipmentStatus, { color: string; icon: React.ReactNode }> = {
  DECLARED: { color: 'blue', icon: <ClockCircleOutlined /> },
  RECEIVED: { color: 'green', icon: <CheckCircleOutlined /> },
  DISCREPANCY: { color: 'gold', icon: <ExclamationCircleOutlined /> },
  CANCELLED: { color: 'red', icon: <CloseCircleOutlined /> },
};

function summarizeInStockBottles(items: readonly Bottle[] | undefined) {
  let original = 0;
  let platform = 0;
  let totalMl = 0;
  const now = dayjs();
  for (const b of items ?? []) {
    if (b.currentEstimatedMl <= 0) continue;
    if (b.expiresAt && dayjs(b.expiresAt).isBefore(now)) continue;
    if (b.kind === 'ORIGINAL') original += 1;
    else if (b.kind === 'PLATFORM') platform += 1;
    totalMl += b.currentEstimatedMl;
  }
  return {
    count: original + platform,
    original,
    platform,
    ml: Math.round(totalMl * 100) / 100,
  };
}

/** Giá trị DatePicker của antd — chỉ dùng phương thức này, không kéo thêm kiểu của dayjs. */
interface PickedDate {
  format(pattern: string): string;
}

interface DeclareValues {
  emptyBottleIssueId?: string;
  fragranceProductId: string;
  declaredQuantity: number;
  /** Dung tích từng chai, cùng thứ tự mã tem (ADR-0065 mục 8). */
  bottleVolumes: (number | null)[];
  expectedShipDate?: PickedDate;
  /** Hạn in trên chai, thương hiệu khai (ADR-0048). */
  expiryDate: PickedDate;
  /** Ảnh giữ ở trình duyệt tới khi khai báo được tạo (ADR-0024). */
  beforePacking: UploadFile[];
  packed: UploadFile[];
}

interface ReceiveValues {
  receivedQuantity: number;
  receivedBottleVolumeMl?: number;
  batchNumber: string;
  discrepancyNotes?: string;
  receivedSealCodesText?: string;
}

/**
 * Mỗi dòng một mã tem, có thể kèm dung tích đọc trên nhãn sau khoảng trắng ("AB3K7-9XQ2M 470"). Dung tích chỉ
 * có nghĩa với khai báo từng chai (ADR-0065 mục 8); bỏ trống = đúng như khai.
 */
function parseSealEntries(text: string | undefined): { code: string; volume: number | null }[] {
  if (!text) return [];
  return text
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const [code, volume] = line.split(/\s+/);
      const n = volume === undefined ? NaN : Number(volume);
      return { code: code!, volume: Number.isFinite(n) && n > 0 ? n : null };
    });
}

/** "250–500 ml" hoặc "500 ml" khi mọi chai bằng nhau. */
function volumeRange(volumes: readonly number[]): string {
  const min = Math.min(...volumes);
  const max = Math.max(...volumes);
  return min === max ? formatNumber(min, 2) : `${formatNumber(min, 2)}–${formatNumber(max, 2)}`;
}

const PHOTO_FIELDS: readonly { kind: ShipmentPhotoKind; name: 'beforePacking' | 'packed' }[] = [
  { kind: 'BEFORE_PACKING', name: 'beforePacking' },
  { kind: 'PACKED', name: 'packed' },
];

/** FR-INV-22 ÷ 27; ảnh lô hàng và kiện hàng theo ADR-0024. */
export function ShipmentsTab({
  canDeclare,
  canReceive,
  initialDeclare,
}: {
  readonly canDeclare: boolean;
  readonly canReceive: boolean;
  /** Tới từ modal cấu hình slot: mở sẵn pop-up khai báo, khai báo xong quay về slot. */
  readonly initialDeclare?: { readonly productId?: string; readonly returnTo: string | null };
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const kindText = usePhotoKindText();
  const shipments = useShipmentDeclarations();
  const emptyIssues = useEmptyBottleIssues();
  const products = useBrandProducts(canDeclare);
  const sealableIssues = useMemo(
    () => (emptyIssues.data?.items ?? []).filter((i) => (i.sealCodes?.length ?? 0) > 0),
    [emptyIssues.data?.items],
  );
  const create = useCreateShipmentDeclaration();
  const receive = useReceiveShipment();
  const reject = useRejectShipment();
  const addPhoto = useAddShipmentPhoto();

  const [declareOpen, setDeclareOpen] = useState(() => canDeclare && initialDeclare !== undefined);
  const [declareForm] = Form.useForm<DeclareValues>();
  const [confirmOverstockValues, setConfirmOverstockValues] = useState<DeclareValues | null>(null);
  const selectedProductId = Form.useWatch('fragranceProductId', declareForm);
  const selectedIssueId = Form.useWatch('emptyBottleIssueId', declareForm);
  const declareStock = useProductInStockBottles(selectedProductId, canDeclare && declareOpen);
  const declareStockSummary = useMemo(
    () => summarizeInStockBottles(declareStock.data?.items),
    [declareStock.data?.items],
  );
  const applyEmptyIssueToForm = useCallback(
    (issueId: string | undefined) => {
      const found = sealableIssues.find((i) => i.id === issueId);
      if (!found?.sealCodes?.length) return;
      const count = found.sealCodes.length;
      declareForm.setFieldValue('declaredQuantity', count);
      // Gợi ý chia đều ml dự kiến của phiếu chai rỗng; thương hiệu sửa từng chai nếu khác.
      const perBottle =
        typeof found.plannedVolumeMl === 'number' && found.plannedVolumeMl > 0
          ? Math.min(
              SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
              Math.round((found.plannedVolumeMl / count) * 100) / 100,
            )
          : null;
      declareForm.setFieldValue(
        'bottleVolumes',
        Array.from({ length: count }, () => perBottle),
      );
    },
    [sealableIssues, declareForm],
  );
  useEffect(() => {
    if (!declareOpen || !selectedProductId || selectedIssueId || sealableIssues.length === 0)
      return;
    const firstId = sealableIssues[0]!.id;
    declareForm.setFieldValue('emptyBottleIssueId', firstId);
    applyEmptyIssueToForm(firstId);
  }, [
    declareOpen,
    selectedProductId,
    selectedIssueId,
    sealableIssues,
    declareForm,
    applyEmptyIssueToForm,
  ]);
  // Số chai đổi thì danh sách dung tích đổi theo: thêm ô trống hoặc bỏ ô cuối.
  const declaredQuantityInput = Form.useWatch('declaredQuantity', declareForm);
  useEffect(() => {
    if (!declareOpen) return;
    const count = typeof declaredQuantityInput === 'number' ? declaredQuantityInput : 0;
    const current = declareForm.getFieldValue('bottleVolumes') as (number | null)[] | undefined;
    if ((current?.length ?? 0) !== count) {
      declareForm.setFieldValue('bottleVolumes', resizeVolumes(current, count));
    }
  }, [declareOpen, declaredQuantityInput, declareForm]);
  const chosenIssueSeals = (
    sealableIssues.find((i) => i.id === selectedIssueId)?.sealCodes ?? []
  ).slice(0, typeof declaredQuantityInput === 'number' ? declaredQuantityInput : 0);
  const [photosOf, setPhotosOf] = useState<string | null>(null);
  const [receiving, setReceiving] = useState<ShipmentDeclaration | null>(null);
  const [receiveForm] = Form.useForm<ReceiveValues>();
  const [rejecting, setRejecting] = useState<ShipmentDeclaration | null>(null);
  const [rejectForm] = Form.useForm<{ reason: string }>();
  const receivingStock = useProductInStockBottles(
    receiving?.fragranceProductId,
    Boolean(receiving),
  );
  const receivingStockSummary = useMemo(
    () => summarizeInStockBottles(receivingStock.data?.items),
    [receivingStock.data?.items],
  );
  const receivedQuantity = Form.useWatch('receivedQuantity', receiveForm);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const quantityMismatch =
    receiving !== null &&
    typeof receivedQuantity === 'number' &&
    receivedQuantity !== receiving.declaredQuantity;
  // Lệch số chai hoặc lệch dung tích đều phải ghi chú (FR-INV-25, ADR-0038 mục 4.2). Đọc giá trị lúc
  // kiểm tra, không đọc từ lần render trước.
  // ADR-0065 mục 8: khai từng chai thì kho chỉ ghi dung tích sau mã tem của chai nào nhãn khác khai.
  const receivingPerBottle = (receiving?.declaredBottleVolumesMl?.length ?? 0) > 0;
  const receiveDiffers = (quantity: unknown, volume: unknown, sealText: unknown) =>
    receiving !== null &&
    (quantity !== receiving.declaredQuantity ||
      (receivingPerBottle
        ? parseSealEntries(typeof sealText === 'string' ? sealText : '').some(
            (e) => e.volume !== null,
          )
        : typeof quantity === 'number' &&
          quantity > 0 &&
          typeof volume === 'number' &&
          volume !== receiving.declaredBottleVolumeMl));
  const receiveBatchNumber = Form.useWatch('batchNumber', receiveForm);

  const submitDeclare = async (values: DeclareValues) => {
    let declared: ShipmentDeclaration;
    const chosenIssue = values.emptyBottleIssueId
      ? sealableIssues.find((i) => i.id === values.emptyBottleIssueId)
      : undefined;
    try {
      declared = await create.mutateAsync({
        fragranceProductId: values.fragranceProductId,
        declaredQuantity: values.declaredQuantity,
        // ADR-0065 mục 8: luôn gửi dung tích từng chai, cùng thứ tự mã tem.
        declaredBottleVolumesMl: values.bottleVolumes.map(Number),
        ...(chosenIssue?.sealCodes?.length
          ? {
              emptyBottleIssueId: chosenIssue.id,
              sealCodes: chosenIssue.sealCodes.slice(0, values.declaredQuantity),
            }
          : {}),
        ...(values.expectedShipDate
          ? { expectedShipDate: values.expectedShipDate.format('YYYY-MM-DD') }
          : {}),
        expiryDate: values.expiryDate.format('YYYY-MM-DD'),
      });
    } catch (error) {
      void message.error(errorMessage(error, t));
      return;
    }
    // Khai báo đã có id mới gắn ảnh được. Ảnh lỗi thì khai báo vẫn còn: báo rõ và để thương hiệu bổ
    // sung từ cột Ảnh, không tạo trùng khai báo.
    try {
      for (const { kind, name } of PHOTO_FIELDS) {
        for (const f of values[name]) {
          if (f.originFileObj) {
            await addPhoto.mutateAsync({ id: declared.id, kind, file: f.originFileObj });
          }
        }
      }
      void message.success(t('inv.shipmentDeclared'));
    } catch (error) {
      void message.error(t('ui.shipmentPhotoUploadFailed', { reason: errorMessage(error, t) }));
    }
    setConfirmOverstockValues(null);
    setDeclareOpen(false);
    declareForm.resetFields();
    if (initialDeclare?.returnTo) void navigate(initialDeclare.returnTo);
  };

  const handleDeclare = async () => {
    const values = await declareForm.validateFields().catch(() => null);
    if (!values) return;
    if (declareStockSummary.count > 0) {
      setConfirmOverstockValues(values);
      return;
    }
    await submitDeclare(values);
  };

  const handleReject = async () => {
    if (!rejecting) return;
    const values = await rejectForm.validateFields().catch(() => null);
    if (!values) return;
    try {
      await reject.mutateAsync({ id: rejecting.id, reason: values.reason });
      void message.success(t('inv.shipmentRejected'));
      setRejecting(null);
      rejectForm.resetFields();
    } catch (error) {
      void message.error(errorMessage(error, t));
    }
  };

  const handleReceive = async () => {
    if (!receiving || evidenceBusy) return;
    const values = await receiveForm.validateFields().catch(() => null);
    if (!values) return;
    if (
      values.receivedQuantity !== receiving.declaredQuantity &&
      !receiving.discrepancyEvidence?.length
    ) {
      message.error(t('inv.shipmentEvidenceRequired'));
      return;
    }
    const sealEntries = parseSealEntries(values.receivedSealCodesText);
    const sealCodes = sealEntries.map((e) => e.code);
    const labelVolumes = sealEntries.map((e) => e.volume);
    try {
      const result = await receive.mutateAsync({
        id: receiving.id,
        receivedQuantity: values.receivedQuantity,
        ...(!receivingPerBottle &&
        values.receivedQuantity > 0 &&
        values.receivedBottleVolumeMl !== undefined
          ? { receivedBottleVolumeMl: values.receivedBottleVolumeMl }
          : {}),
        ...(receivingPerBottle && labelVolumes.some((v) => v !== null)
          ? { receivedBottleVolumesMl: labelVolumes }
          : {}),
        batchNumber: values.batchNumber,
        ...(values.discrepancyNotes ? { discrepancyNotes: values.discrepancyNotes } : {}),
        ...(sealCodes.length > 0 ? { receivedSealCodes: sealCodes } : {}),
      });
      void message.success(
        result.batch
          ? t('ui.shipmentReceivedWithBottles', { count: result.batch.quantityReceived })
          : t('ui.shipmentReceivedNoBatch'),
      );
      setReceiving(null);
      receiveForm.resetFields();
    } catch (error) {
      void message.error(errorMessage(error, t));
    }
  };

  // Ảnh lô hàng và ghi chú chênh lệch không còn là cột riêng: bảng chín cột không vừa khung 1280px,
  // cột ngày gửi bị cột thao tác che. Ghi chú nằm dưới trạng thái, ảnh vào cột thao tác.
  const columns: ColumnsType<ShipmentDeclaration> = [
    {
      title: t('ui.invProduct'),
      dataIndex: 'productName',
      key: 'productName',
      width: 160,
      ...(canReceive ? { fixed: 'left' as const } : {}),
    },
    {
      title: t('ui.invStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 210,
      render: (status: ShipmentStatus, record: ShipmentDeclaration) => {
        const missing = status === 'DECLARED' && !hasAllPhotoKinds(record);
        return (
          <Space direction="vertical" size={4}>
            <Tag color={STATUS_TAGS[status].color} icon={STATUS_TAGS[status].icon}>
              {t(`shipmentStatus.${status}` as MessageKey)}
            </Tag>
            {missing && <Tag color="gold">{t('ui.shipmentPhotosMissing')}</Tag>}
            {record.discrepancyNotes && (
              <Typography.Text type={status === 'CANCELLED' ? 'danger' : 'warning'}>
                {record.discrepancyNotes}
              </Typography.Text>
            )}
          </Space>
        );
      },
    },
    {
      title: t('ui.declaredQuantity'),
      dataIndex: 'declaredQuantity',
      key: 'declaredQuantity',
      width: canReceive ? 170 : 130,
      align: 'right',
    },
    {
      title: t('ui.receivedQuantity'),
      dataIndex: 'receivedQuantity',
      key: 'receivedQuantity',
      width: canReceive ? 170 : 130,
      align: 'right',
      render: (value: number | null) => value ?? '—',
    },
    {
      title: t('ui.bottleVolume'),
      dataIndex: 'declaredBottleVolumeMl',
      key: 'declaredBottleVolumeMl',
      width: 145,
      align: 'right',
      // Khai → thực nhận khi kho ghi dung tích khác (ADR-0038 mục 4.2). Khai từng chai thì hiện khoảng
      // dung tích và tổng; chai nào lệch xem ở ghi chú sai lệch (ADR-0065 mục 8).
      render: (declared: number, record: ShipmentDeclaration) =>
        record.declaredBottleVolumesMl?.length ? (
          <Space direction="vertical" size={0}>
            <Typography.Text>{volumeRange(record.declaredBottleVolumesMl)}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('ui.bottleVolumesSum', {
                total: formatNumber(
                  record.declaredBottleVolumesMl.reduce((a, b) => a + b, 0),
                  2,
                ),
              })}
            </Typography.Text>
          </Space>
        ) : record.receivedBottleVolumeMl != null && record.receivedBottleVolumeMl !== declared ? (
          <Typography.Text type="danger">
            {declared} → {record.receivedBottleVolumeMl}
          </Typography.Text>
        ) : (
          declared
        ),
    },
    {
      title: t('ui.expectedShipDate'),
      dataIndex: 'expectedShipDate',
      key: 'expectedShipDate',
      width: 145,
      className: 'text-nowrap',
      render: (value: string | null) => formatDate(value),
    },
    {
      title: t('ui.bottleExpiresAt'),
      dataIndex: 'expiryDate',
      key: 'expiryDate',
      width: 125,
      className: 'text-nowrap',
      render: (value: string | null) => formatDate(value),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      width: canReceive ? 340 : 150,
      render: (_: unknown, record: ShipmentDeclaration) => {
        const missing = record.status === 'DECLARED' && !hasAllPhotoKinds(record);
        const photos: RowAction = {
          key: 'photos',
          label:
            canDeclare && missing
              ? t('ui.shipmentPhotosManageButton')
              : record.discrepancyEvidence?.length
                ? t('ui.shipmentEvidenceView')
                : t('ui.shipmentPhotosCount', { count: record.photos?.length ?? 0 }),
          icon: <PictureOutlined />,
          onClick: () => setPhotosOf(record.id),
        };
        if (!(canReceive && record.status === 'DECLARED')) return <RowActions primary={photos} />;
        return (
          <Space size={6} wrap>
            <RowActions
              primary={{
                key: 'receive',
                label: t('ui.receiveShipment'),
                icon: <AuditOutlined />,
                onClick: () => {
                  setReceiving(record);
                  receiveForm.resetFields();
                  const declExpiresAt = (record as { expiresAt?: string | null }).expiresAt;
                  receiveForm.setFieldsValue({
                    receivedQuantity: record.declaredQuantity,
                    receivedBottleVolumeMl: record.declaredBottleVolumeMl,
                    batchNumber: `LOT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
                    ...(declExpiresAt
                      ? { expiresAt: dayjs(declExpiresAt) as unknown as PickedDate }
                      : {}),
                  });
                },
              }}
              actions={[photos]}
            />
            <Button
              size="small"
              danger
              icon={<CloseCircleOutlined />}
              onClick={() => {
                setRejecting(record);
                rejectForm.resetFields();
              }}
            >
              {t('ui.rejectShipment')}
            </Button>
          </Space>
        );
      },
    },
  ];

  return (
    <>
      <PageCard
        lead={t('ui.shipmentLead')}
        actions={
          canDeclare && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setDeclareOpen(true)}>
              {t('ui.declareShipment')}
            </Button>
          )
        }
      >
        <Table
          columns={columns}
          dataSource={shipments.data ? [...shipments.data.items] : []}
          rowKey="id"
          loading={shipments.isLoading}
          pagination={{ pageSize: 10 }}
          tableLayout="fixed"
          {...(canReceive ? { scroll: { x: 1465 } } : {})}
        />
      </PageCard>

      <Modal
        title={t('ui.declareShipment')}
        open={declareOpen}
        onOk={handleDeclare}
        okText={t('ui.declareShipmentSubmit')}
        cancelText={t('ui.cancel')}
        confirmLoading={create.isPending || addPhoto.isPending}
        onCancel={() => setDeclareOpen(false)}
        width={960}
        centered
        destroyOnHidden
      >
        {initialDeclare?.returnTo && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title={t('ui.shipmentReturnToSlotHint')}
          />
        )}
        <Form
          form={declareForm}
          layout="vertical"
          initialValues={{
            fragranceProductId: initialDeclare?.productId,
            bottleVolumes: [],
            beforePacking: [],
            packed: [],
          }}
        >
          <Row gutter={[24, 16]}>
            <Col xs={24} md={13}>
              <Form.Item
                name="fragranceProductId"
                label={t('ui.invProduct')}
                rules={[{ required: true, message: t('validation.required') }]}
              >
                <Select
                  placeholder={t('ui.selectProductPlaceholder')}
                  loading={products.isLoading}
                  onChange={() => {
                    if (sealableIssues.length > 0) {
                      const firstId = sealableIssues[0]!.id;
                      declareForm.setFieldValue('emptyBottleIssueId', firstId);
                      applyEmptyIssueToForm(firstId);
                    }
                  }}
                  options={(products.data?.items ?? []).map((p) => ({
                    label: p.name,
                    value: p.id,
                  }))}
                />
              </Form.Item>
              <Row gutter={12}>
                {sealableIssues.length > 0 && (
                  <Col xs={24} sm={16}>
                    <Form.Item
                      name="emptyBottleIssueId"
                      label={t('ui.emptyIssueSelectForShipment')}
                    >
                      <Select
                        allowClear
                        onChange={(issueId: string | undefined) => applyEmptyIssueToForm(issueId)}
                        options={sealableIssues.map((i) => ({
                          value: i.id,
                          label: `${formatDate(i.receivedAt ?? i.createdAt)} · ${i.sealCodes!.length} tem${i.plannedVolumeMl ? ` (${i.plannedVolumeMl} ml)` : ''}`,
                        }))}
                      />
                    </Form.Item>
                  </Col>
                )}
                <Col xs={24} sm={sealableIssues.length > 0 ? 8 : 24}>
                  <Form.Item
                    name="declaredQuantity"
                    label={t('ui.declaredQuantity')}
                    rules={[{ required: true, message: t('validation.required') }]}
                  >
                    <InputNumber
                      min={1}
                      precision={0}
                      readOnly={Boolean(selectedIssueId)}
                      style={{ width: '100%' }}
                    />
                  </Form.Item>
                </Col>
              </Row>
              {declareStockSummary.count > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title={t('ui.shipmentExistingStockWarningTitle')}
                  description={t('ui.shipmentExistingStockWarningDesc', declareStockSummary)}
                />
              )}
              <div
                style={{
                  padding: 12,
                  border: '1px solid #f0f0f0',
                  borderRadius: 8,
                  background: '#fafafa',
                }}
              >
                <Form.Item
                  name="bottleVolumes"
                  label={t('ui.bottleVolumesLabel')}
                  extra={t('ui.bottleVolumePlatformHint', {
                    max: SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
                  })}
                  style={{ marginBottom: 0 }}
                  rules={[
                    {
                      validator(_, volumes: (number | null)[] | undefined) {
                        const max = SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML;
                        if (!volumes?.length || volumes.some((v) => v === null)) {
                          return Promise.reject(new Error(t('ui.bottleVolumesMissing')));
                        }
                        if (volumes.some((v) => v! <= 0 || v! > max)) {
                          return Promise.reject(
                            new Error(t('inv.decantBottleVolumeInvalid', { max })),
                          );
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <BottleVolumesField
                    labels={chosenIssueSeals}
                    max={SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML}
                  />
                </Form.Item>
              </div>
            </Col>
            <Col xs={24} md={11}>
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="expectedShipDate"
                    label={t('ui.expectedShipDate')}
                    rules={[
                      {
                        validator(_, value: PickedDate | null | undefined) {
                          if (!value) return Promise.resolve();
                          return value.format('YYYY-MM-DD') < dayjs().format('YYYY-MM-DD')
                            ? Promise.reject(new Error(t('ui.expectedShipDateNotPast')))
                            : Promise.resolve();
                        },
                      },
                    ]}
                  >
                    <DatePicker minDate={dayjs().startOf('day')} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="expiryDate"
                    label={t('ui.bottleExpiresAt')}
                    extra={t('ui.expiryDeclareHint')}
                    dependencies={['expectedShipDate']}
                    rules={[
                      { required: true, message: t('validation.required') },
                      ({ getFieldValue }) => ({
                        validator(_, value: PickedDate | null | undefined) {
                          const shipDate = getFieldValue('expectedShipDate') as
                            | PickedDate
                            | undefined;
                          return value &&
                            shipDate &&
                            value.format('YYYY-MM-DD') <= shipDate.format('YYYY-MM-DD')
                            ? Promise.reject(new Error(t('inv.expiryBeforeShipDate')))
                            : Promise.resolve();
                        },
                      }),
                    ]}
                  >
                    <DatePicker minDate={dayjs().add(1, 'day')} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
              </Row>
              {PHOTO_FIELDS.map(({ kind, name }) => (
                <Form.Item
                  key={kind}
                  name={name}
                  label={kindText.label(kind)}
                  extra={kindText.hint(kind)}
                  valuePropName="fileList"
                >
                  <PhotoPicker testId={`photo-${name}`} />
                </Form.Item>
              ))}
            </Col>
          </Row>
        </Form>
      </Modal>

      <Modal
        title={t('ui.shipmentConfirmOverstockTitle')}
        open={confirmOverstockValues !== null}
        onOk={() => (confirmOverstockValues ? submitDeclare(confirmOverstockValues) : undefined)}
        okText={t('ui.shipmentConfirmOverstockSubmit')}
        cancelText={t('ui.cancel')}
        confirmLoading={create.isPending || addPhoto.isPending}
        onCancel={() => setConfirmOverstockValues(null)}
        destroyOnHidden
      >
        <Alert
          type="warning"
          showIcon
          title={t('ui.shipmentExistingStockWarningTitle')}
          description={t('ui.shipmentExistingStockWarningDesc', declareStockSummary)}
        />
      </Modal>

      <ShipmentPhotosModal
        declaration={(shipments.data?.items ?? []).find((d) => d.id === photosOf) ?? null}
        canEdit={canDeclare}
        onClose={() => setPhotosOf(null)}
      />

      <Modal
        title={t('ui.rejectShipmentModalTitle')}
        open={rejecting !== null}
        onOk={handleReject}
        okText={t('ui.rejectShipment')}
        okButtonProps={{ danger: true }}
        cancelText={t('ui.cancel')}
        confirmLoading={reject.isPending}
        onCancel={() => setRejecting(null)}
        destroyOnHidden
      >
        <Form form={rejectForm} layout="vertical">
          <Form.Item
            name="reason"
            label={t('ui.rejectShipmentReasonLabel')}
            rules={[{ required: true, whitespace: true, message: t('inv.reasonRequired') }]}
          >
            <Input.TextArea
              rows={3}
              maxLength={2000}
              placeholder={t('ui.rejectShipmentReasonPlaceholder')}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={t('ui.receiveShipment')}
        open={receiving !== null}
        onOk={handleReceive}
        okText={t('ui.receiveShipmentSubmit')}
        cancelText={t('ui.cancel')}
        confirmLoading={receive.isPending || evidenceBusy}
        okButtonProps={{ disabled: evidenceBusy }}
        onCancel={() => setReceiving(null)}
        width={1000}
        centered
        destroyOnHidden
      >
        <Row gutter={[24, 16]} style={{ marginInline: 0 }}>
          <Col xs={24} md={10}>
            {receiving && (
              <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                <Descriptions size="small" column={1} bordered>
                  <Descriptions.Item label={t('ui.invProduct')}>
                    <strong>{receiving.productName}</strong>
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.declaredQuantity')}>
                    {receiving.declaredQuantity}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.bottleVolume')}>
                    {receivingPerBottle ? (
                      <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                        <Typography.Text strong>
                          {t('ui.revenueColTotal')}:{' '}
                          {formatNumber(
                            receiving.declaredBottleVolumesMl!.reduce((a, b) => a + b, 0),
                            2,
                          )}{' '}
                          ml
                        </Typography.Text>
                        {receiving.declaredBottleVolumesMl!.map((v, i) => (
                          <Typography.Text key={i} type="secondary" style={{ fontSize: 12 }}>
                            {t('ui.bottleVolumesItem', { n: i + 1 })}: {formatNumber(v, 2)} ml
                          </Typography.Text>
                        ))}
                      </Space>
                    ) : (
                      receiving.declaredBottleVolumeMl
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.bottleExpiresAt')}>
                    {receiving.expiryDate
                      ? formatDate(receiving.expiryDate)
                      : t('ui.expiryNotDeclared')}
                  </Descriptions.Item>
                </Descriptions>
                {receivingStockSummary.count > 0 && (
                  <Alert
                    type="warning"
                    showIcon
                    title={t('ui.shipmentExistingStockWarningTitle')}
                    description={t('ui.shipmentExistingStockWarningDesc', receivingStockSummary)}
                  />
                )}
                {!hasAllPhotoKinds(receiving) && (
                  <Alert type="warning" showIcon title={t('ui.shipmentPhotosMissingWarning')} />
                )}
                {receiving.expiryDate ? (
                  <Alert type="info" showIcon title={t('ui.expiryReceiveHint')} />
                ) : (
                  <Alert type="warning" showIcon title={t('ui.expiryReceiveMissing')} />
                )}
                <ShipmentPhotoGallery photos={receiving.photos ?? []} />
              </Space>
            )}
          </Col>
          <Col xs={24} md={14}>
            <Form form={receiveForm} layout="vertical">
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="receivedQuantity"
                    label={t('ui.receivedQuantity')}
                    rules={[{ required: true, message: t('validation.required') }]}
                  >
                    <InputNumber
                      min={0}
                      max={SPEC_CONSTRAINTS.SHIPMENT_RECEIVE_MAX_BOTTLES}
                      precision={0}
                      style={{ width: '100%' }}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="batchNumber"
                    label={t('ui.batchNumberLabel')}
                    rules={[
                      { required: true, whitespace: true, message: t('validation.required') },
                    ]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                </Col>
              </Row>
              {typeof receivedQuantity === 'number' &&
                receivedQuantity > 0 &&
                !receivingPerBottle && (
                  <Form.Item
                    name="receivedBottleVolumeMl"
                    label={t('ui.receivedBottleVolume')}
                    extra={t('ui.receivedBottleVolumeHelp')}
                    rules={[{ required: true, message: t('inv.receivedVolumeRequired') }]}
                  >
                    <InputNumber min={0.1} style={{ width: '100%' }} />
                  </Form.Item>
                )}
              {typeof receivedQuantity === 'number' && receivedQuantity > 0 && (
                <Form.Item
                  name="receivedSealCodesText"
                  label={t('ui.receivedSealCodes')}
                  extra={
                    receivingPerBottle
                      ? t('ui.receivedSealCodesPerBottleHelp', { count: receivedQuantity })
                      : t('ui.receivedSealCodesHelp', { count: receivedQuantity })
                  }
                >
                  <Input.TextArea
                    rows={4}
                    placeholder="AB3K7-9XQ2M&#10;CD4L8-2YR3N"
                  />
                </Form.Item>
              )}

              <Form.Item
                name="discrepancyNotes"
                label={t('ui.discrepancyNotes')}
                extra={t('ui.discrepancyNotesHelp')}
                dependencies={[
                  'receivedQuantity',
                  'receivedBottleVolumeMl',
                  'receivedSealCodesText',
                ]}
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, notes: string | undefined) {
                      const differs = receiveDiffers(
                        getFieldValue('receivedQuantity'),
                        getFieldValue('receivedBottleVolumeMl'),
                        getFieldValue('receivedSealCodesText'),
                      );
                      return differs && !notes?.trim()
                        ? Promise.reject(new Error(t('inv.discrepancyNotesRequired')))
                        : Promise.resolve();
                    },
                  }),
                ]}
              >
                <Input.TextArea rows={3} />
              </Form.Item>
              {quantityMismatch && receiving && (
                <Form.Item
                  label={t('ui.shipmentEvidenceTitle')}
                  required
                  extra={t('ui.shipmentEvidenceHelp')}
                >
                  <ShipmentEvidenceEditor
                    declaration={receiving}
                    onChange={(updated) =>
                      setReceiving((current) => (current?.id === updated.id ? updated : current))
                    }
                    onBusyChange={setEvidenceBusy}
                  />
                </Form.Item>
              )}
            </Form>
            {/* ADR-0025: tiếp nhận tạo luôn từng chai — báo trước mã để kho dán nhãn lên chai thật. */}
            {typeof receivedQuantity === 'number' && receivedQuantity > 0 && (
              <Alert
                type="info"
                showIcon
                title={t('ui.receiveCreatesBottles', { count: receivedQuantity })}
                description={t('ui.receiveBottleCodeHint', {
                  batchNumber: receiveBatchNumber?.trim() || t('ui.batchNumberLabel'),
                })}
              />
            )}
          </Col>
        </Row>
      </Modal>
    </>
  );
}
