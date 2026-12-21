import {
  AuditOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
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
import { MIN_BOTTLE_VOLUME_ML, resizeSeals, resizeVolumes } from './bottle-volumes';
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
}

interface ReceivedSealEntry {
  code: string;
  volume: number | null;
}

function normalizeSeal(code: string | undefined): string {
  return (code ?? '').replace(/[\s-]+/g, '').toUpperCase();
}

function resizeReceivedEntries(
  entries: readonly ReceivedSealEntry[],
  count: number,
  declaredSeals: readonly string[] | null | undefined,
): ReceivedSealEntry[] {
  const target = Math.max(0, Math.trunc(count));
  const next = entries.slice(0, target);
  while (next.length < target) {
    next.push({ code: declaredSeals?.[next.length] ?? '', volume: null });
  }
  return next;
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
  const usedSealCodes = useMemo(() => {
    const used = new Set<string>();
    for (const d of (shipments.data?.items ?? []) as readonly ShipmentDeclaration[]) {
      if (d.status === 'CANCELLED') continue;
      // Nếu đã tiếp nhận có danh sách mã tem thực tế, chỉ trừ mã thực nhận (mã cũ bị sửa không bị trừ oan).
      const effectiveSeals =
        d.receivedSealCodes && d.receivedSealCodes.length > 0
          ? d.receivedSealCodes
          : (d.sealCodes ?? []);
      for (const code of effectiveSeals) {
        if (code) used.add(normalizeSeal(code));
      }
    }
    return used;
  }, [shipments.data?.items]);
  const sealableIssues = useMemo(
    () =>
      (emptyIssues.data?.items ?? [])
        .map((i) => {
          const allSeals = i.sealCodes ?? [];
          const remainingSeals = allSeals.filter((code) => !usedSealCodes.has(normalizeSeal(code)));
          const remainingPlannedMl =
            typeof i.plannedVolumeMl === 'number' && i.plannedVolumeMl > 0 && allSeals.length > 0
              ? Math.round(((i.plannedVolumeMl * remainingSeals.length) / allSeals.length) * 100) /
                100
              : i.plannedVolumeMl;
          return { ...i, sealCodes: remainingSeals, plannedVolumeMl: remainingPlannedMl };
        })
        .filter((i) => i.sealCodes.length > 0),
    [emptyIssues.data?.items, usedSealCodes],
  );
  const create = useCreateShipmentDeclaration();
  const receive = useReceiveShipment();
  const reject = useRejectShipment();
  const addPhoto = useAddShipmentPhoto();

  const [declareOpen, setDeclareOpen] = useState(() => canDeclare && initialDeclare !== undefined);
  const [declareForm] = Form.useForm<DeclareValues>();
  // Mã tem chọn cho từng chai, gắn với phiếu chai rỗng đã chọn: đổi phiếu thì bộ chọn tự về trống. Số ô suy ra từ số
  // chai lúc render, không đồng bộ bằng effect.
  const [sealPick, setSealPick] = useState<{
    readonly issueId: string | undefined;
    readonly codes: readonly (string | null)[];
  }>({ issueId: undefined, codes: [] });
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
      // Gợi ý chia đều ml dự kiến của phiếu chai rỗng; thương hiệu sửa từng chai nếu khác.
      const perBottle =
        typeof found.plannedVolumeMl === 'number' && found.plannedVolumeMl > 0
          ? Math.min(
              SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
              Math.round((found.plannedVolumeMl / count) * 100) / 100,
            )
          : null;
      declareForm.setFieldsValue({
        declaredQuantity: count,
        bottleVolumes: Array.from({ length: count }, () => perBottle),
      });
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
  // Số chai đổi thì danh sách dung tích và ô chọn mã tem đổi theo: thêm ô trống hoặc bỏ ô cuối.
  const declaredQuantityInput = Form.useWatch('declaredQuantity', declareForm);
  const selectedIssue = useMemo(
    () => sealableIssues.find((i) => i.id === selectedIssueId),
    [sealableIssues, selectedIssueId],
  );
  const selectedIssueSeals = useMemo(
    () => selectedIssue?.sealCodes ?? [],
    [selectedIssue?.sealCodes],
  );
  const selectedIssueMaxQty = selectedIssueSeals.length || undefined;
  const syncBottleVolumesCount = useCallback(
    (qty: number | null | undefined) => {
      const count = typeof qty === 'number' && qty > 0 ? Math.trunc(qty) : 0;
      const currentVolumes = declareForm.getFieldValue('bottleVolumes') as
        (number | null)[] | undefined;
      if ((currentVolumes?.length ?? 0) !== count) {
        declareForm.setFieldValue('bottleVolumes', resizeVolumes(currentVolumes, count));
        if (declareForm.getFieldError('bottleVolumes').length > 0) {
          void declareForm.validateFields(['bottleVolumes']).catch(() => undefined);
        }
      }
    },
    [declareForm],
  );
  useEffect(() => {
    if (!declareOpen) return;
    syncBottleVolumesCount(declaredQuantityInput);
  }, [declareOpen, declaredQuantityInput, syncBottleVolumesCount]);
  const selectedSealCodes = useMemo(
    () =>
      resizeSeals(
        sealPick.issueId === selectedIssueId ? sealPick.codes : [],
        typeof declaredQuantityInput === 'number' && declaredQuantityInput > 0
          ? Math.trunc(declaredQuantityInput)
          : 0,
      ),
    [sealPick, selectedIssueId, declaredQuantityInput],
  );
  const [photosOf, setPhotosOf] = useState<string | null>(null);
  const [detailOf, setDetailOf] = useState<ShipmentDeclaration | null>(null);
  const detailChanges = useMemo(() => {
    if (!detailOf || detailOf.status === 'DECLARED' || detailOf.status === 'CANCELLED') return [];
    const changes: { key: string; text: string }[] = [];
    if (
      detailOf.receivedQuantity != null &&
      detailOf.receivedQuantity !== detailOf.declaredQuantity
    ) {
      changes.push({
        key: 'qty',
        text: t('ui.receivedQtyDiffItem', {
          from: detailOf.declaredQuantity,
          to: detailOf.receivedQuantity,
        }),
      });
    }
    const maxLen = Math.max(
      detailOf.sealCodes?.length ?? 0,
      detailOf.receivedSealCodes?.length ?? 0,
      detailOf.declaredBottleVolumesMl?.length ?? 0,
      detailOf.receivedBottleVolumesMl?.length ?? 0,
    );
    for (let i = 0; i < maxLen; i++) {
      const fromSeal = detailOf.sealCodes?.[i];
      const toSeal = detailOf.receivedSealCodes?.[i];
      if (fromSeal && toSeal && normalizeSeal(fromSeal) !== normalizeSeal(toSeal)) {
        changes.push({
          key: `seal-${i}`,
          text: t('ui.receivedSealDiffItem', { n: i + 1, from: fromSeal, to: toSeal }),
        });
      }
      const fromVol = detailOf.declaredBottleVolumesMl?.[i];
      const toVol = detailOf.receivedBottleVolumesMl?.[i];
      if (fromVol !== undefined && toVol !== undefined && fromVol !== toVol) {
        changes.push({
          key: `vol-${i}`,
          text: t('ui.receivedVolumeDiffItem', {
            n: i + 1,
            from: formatNumber(fromVol, 2),
            to: formatNumber(toVol, 2),
          }),
        });
      }
    }
    if (
      !detailOf.declaredBottleVolumesMl?.length &&
      detailOf.receivedBottleVolumeMl != null &&
      detailOf.receivedBottleVolumeMl !== detailOf.declaredBottleVolumeMl
    ) {
      changes.push({
        key: 'vol-single',
        text: t('ui.receivedVolumeDiffItem', {
          n: 1,
          from: formatNumber(detailOf.declaredBottleVolumeMl, 2),
          to: formatNumber(detailOf.receivedBottleVolumeMl, 2),
        }),
      });
    }
    return changes;
  }, [detailOf, t]);
  const [receiving, setReceiving] = useState<ShipmentDeclaration | null>(null);
  const [receiveForm] = Form.useForm<ReceiveValues>();
  // Bản nháp mã tem kho gõ; danh sách hiển thị suy ra theo số chai thực nhận (thêm ô điền sẵn mã đã khai).
  const [receivedSealDraft, setReceivedSealDraft] = useState<ReceivedSealEntry[]>([]);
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
  const receivedSealEntries = useMemo(() => {
    if (!receiving) return [];
    if (typeof receivedQuantity !== 'number') return receivedSealDraft;
    return resizeReceivedEntries(
      receivedSealDraft,
      receivedQuantity > 0 ? receivedQuantity : 0,
      receiving.sealCodes,
    );
  }, [receiving, receivedQuantity, receivedSealDraft]);
  const updateReceivedEntry = (index: number, patch: Partial<ReceivedSealEntry>) =>
    setReceivedSealDraft(
      receivedSealEntries.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  const receiveChanges = useMemo(() => {
    if (!receiving) return [];
    const changes: { key: string; text: string }[] = [];
    for (let i = 0; i < receivedSealEntries.length; i++) {
      const entry = receivedSealEntries[i]!;
      const declaredSeal = receiving.sealCodes?.[i];
      const enteredSeal = entry.code.trim();
      if (
        declaredSeal &&
        enteredSeal &&
        normalizeSeal(enteredSeal) !== normalizeSeal(declaredSeal)
      ) {
        changes.push({
          key: `seal-${i}`,
          text: t('ui.receivedSealDiffItem', { n: i + 1, from: declaredSeal, to: enteredSeal }),
        });
      }
      const declaredVol = receiving.declaredBottleVolumesMl?.[i];
      if (declaredVol !== undefined && entry.volume !== null && entry.volume !== declaredVol) {
        changes.push({
          key: `vol-${i}`,
          text: t('ui.receivedVolumeDiffItem', {
            n: i + 1,
            from: formatNumber(declaredVol, 2),
            to: formatNumber(entry.volume, 2),
          }),
        });
      }
    }
    return changes;
  }, [receiving, receivedSealEntries, t]);
  const quantityMismatch =
    receiving !== null &&
    typeof receivedQuantity === 'number' &&
    receivedQuantity !== receiving.declaredQuantity;
  // Lệch số chai, dung tích hoặc mã tem đều phải ghi chú (FR-INV-25, ADR-0038 mục 4.2).
  // ADR-0065 mục 8: khai từng chai thì kho có thể ghi dung tích nhãn khác khai ngay cạnh mã tem.
  const receivingPerBottle = (receiving?.declaredBottleVolumesMl?.length ?? 0) > 0;
  const receiveDiffers = (quantity: unknown, volume: unknown) =>
    receiving !== null &&
    (quantity !== receiving.declaredQuantity ||
      receiveChanges.length > 0 ||
      (receivingPerBottle
        ? receivedSealEntries.some((e) => e.volume !== null)
        : typeof quantity === 'number' &&
          quantity > 0 &&
          typeof volume === 'number' &&
          volume !== receiving.declaredBottleVolumeMl));
  const receiveBatchNumber = Form.useWatch('batchNumber', receiveForm);

  const hasSealableIssues = sealableIssues.length > 0;
  const submitDeclare = async (values: DeclareValues) => {
    let declared: ShipmentDeclaration;
    const chosenIssue = values.emptyBottleIssueId
      ? sealableIssues.find((i) => i.id === values.emptyBottleIssueId)
      : undefined;
    const seals = selectedSealCodes
      .slice(0, values.declaredQuantity)
      .filter((code): code is string => Boolean(code));
    if (
      !chosenIssue?.sealCodes?.length ||
      seals.length !== values.declaredQuantity ||
      new Set(seals).size !== seals.length
    ) {
      void message.error(
        hasSealableIssues ? t('ui.bottleSealSelectMissing') : t('ui.emptyIssueRequiredForShipment'),
      );
      return;
    }
    try {
      declared = await create.mutateAsync({
        fragranceProductId: values.fragranceProductId,
        declaredQuantity: values.declaredQuantity,
        // ADR-0065 mục 8: luôn gửi dung tích từng chai, cùng thứ tự mã tem.
        declaredBottleVolumesMl: values.bottleVolumes.map(Number),
        emptyBottleIssueId: chosenIssue.id,
        sealCodes: seals,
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
    setSealPick({ issueId: undefined, codes: [] });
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
    const activeEntries = receivedSealEntries.slice(0, values.receivedQuantity);
    const sealCodes = activeEntries.map((e) => e.code.trim()).filter(Boolean);
    const labelVolumes = activeEntries.map((e) => e.volume);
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
      setReceivedSealDraft([]);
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
      width: 150,
    },
    {
      title: t('ui.invStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 220,
      render: (status: ShipmentStatus, record: ShipmentDeclaration) => {
        const missing = status === 'DECLARED' && !hasAllPhotoKinds(record);
        return (
          <Space orientation="vertical" size={4}>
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
      width: 150,
      align: 'right',
    },
    {
      title: t('ui.receivedQuantity'),
      dataIndex: 'receivedQuantity',
      key: 'receivedQuantity',
      width: 150,
      align: 'right',
      render: (value: number | null) => value ?? '—',
    },
    {
      title: t('ui.bottleVolume'),
      dataIndex: 'declaredBottleVolumeMl',
      key: 'declaredBottleVolumeMl',
      width: 140,
      align: 'right',
      // Khai → thực nhận khi kho ghi dung tích khác (ADR-0038 mục 4.2). Khai từng chai thì hiện khoảng
      // dung tích và tổng; chai nào lệch xem ở ghi chú sai lệch (ADR-0065 mục 8).
      render: (declared: number, record: ShipmentDeclaration) =>
        record.declaredBottleVolumesMl?.length ? (
          <Space orientation="vertical" size={0} className="text-nowrap">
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
      width: 135,
      className: 'text-nowrap',
      render: (value: string | null) => formatDate(value),
    },
    {
      title: t('ui.bottleExpiresAt'),
      dataIndex: 'expiryDate',
      key: 'expiryDate',
      width: 115,
      className: 'text-nowrap',
      render: (value: string | null) => formatDate(value),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      width: canReceive ? 210 : 175,
      render: (_: unknown, record: ShipmentDeclaration) => {
        const missing = record.status === 'DECLARED' && !hasAllPhotoKinds(record);
        const viewDetail: RowAction = {
          key: 'detail',
          label: t('ui.viewDetail'),
          icon: <EyeOutlined />,
          onClick: () => setDetailOf(record),
        };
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
        if (!(canReceive && record.status === 'DECLARED')) {
          // Thiếu ảnh thì nút "Bổ sung ảnh" nổi lên trước để thương hiệu thấy ngay (FR-INV-22).
          return missing ? (
            <RowActions primary={photos} actions={[viewDetail]} />
          ) : (
            <RowActions primary={viewDetail} actions={[photos]} />
          );
        }
        return (
          <RowActions
            primary={{
              key: 'receive',
              label: t('ui.receiveShipment'),
              icon: <AuditOutlined />,
              onClick: () => {
                setReceiving(record);
                setReceivedSealDraft(
                  resizeReceivedEntries([], record.declaredQuantity, record.sealCodes),
                );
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
            actions={[
              viewDetail,
              photos,
              {
                key: 'reject',
                label: t('ui.rejectShipment'),
                icon: <CloseCircleOutlined />,
                danger: true,
                onClick: () => {
                  setRejecting(record);
                  rejectForm.resetFields();
                },
              },
            ]}
          />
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
          scroll={{ x: 'max-content' }}
        />
      </PageCard>

      <Modal
        title={t('ui.declareShipment')}
        open={declareOpen}
        onOk={handleDeclare}
        okText={t('ui.declareShipmentSubmit')}
        okButtonProps={{ disabled: !hasSealableIssues }}
        cancelText={t('ui.cancel')}
        confirmLoading={create.isPending || addPhoto.isPending}
        onCancel={() => setDeclareOpen(false)}
        width={960}
        centered
        destroyOnHidden
      >
        {!hasSealableIssues && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            title={t('ui.emptyIssueMissingTitle')}
            description={t('ui.emptyIssueMissingDesc')}
          />
        )}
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
                {hasSealableIssues && (
                  <Col xs={24} sm={16}>
                    <Form.Item
                      name="emptyBottleIssueId"
                      label={t('ui.emptyIssueSelectForShipment')}
                      rules={[{ required: true, message: t('ui.emptyIssueRequiredForShipment') }]}
                    >
                      <Select
                        onChange={(issueId: string) => applyEmptyIssueToForm(issueId)}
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
                      max={selectedIssueMaxQty}
                      precision={0}
                      onChange={(next) => syncBottleVolumesCount(next)}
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
                  dependencies={['declaredQuantity']}
                  style={{ marginBottom: 0 }}
                  rules={[
                    {
                      validator(_, volumes: (number | null)[] | undefined) {
                        const max = SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML;
                        const qty = declareForm.getFieldValue('declaredQuantity') as
                          number | undefined;
                        if (typeof qty === 'number' && (volumes?.length ?? 0) !== qty) {
                          return Promise.reject(
                            new Error(
                              t('inv.bottleVolumeCountMismatch', {
                                count: volumes?.length ?? 0,
                                quantity: qty,
                              }),
                            ),
                          );
                        }
                        if (!volumes?.length || volumes.some((v) => v === null)) {
                          return Promise.reject(new Error(t('ui.bottleVolumesMissing')));
                        }
                        if (volumes.some((v) => v! < MIN_BOTTLE_VOLUME_ML || v! > max)) {
                          return Promise.reject(
                            new Error(
                              t('ui.bottleVolumeMinInvalid', {
                                min: MIN_BOTTLE_VOLUME_ML,
                                max,
                              }),
                            ),
                          );
                        }
                        if (!hasSealableIssues || selectedIssueSeals.length === 0) {
                          return Promise.reject(new Error(t('ui.emptyIssueRequiredForShipment')));
                        }
                        const seals = selectedSealCodes.slice(0, volumes.length);
                        if (seals.length !== volumes.length || seals.some((s) => !s)) {
                          return Promise.reject(new Error(t('ui.bottleSealSelectMissing')));
                        }
                        if (new Set(seals).size !== seals.length) {
                          return Promise.reject(new Error(t('inv.sealCodeDuplicate')));
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <BottleVolumesField
                    labels={[]}
                    availableSeals={selectedIssueSeals}
                    selectedSeals={selectedSealCodes}
                    onSealsChange={(next) => {
                      setSealPick({ issueId: selectedIssueId, codes: next });
                      if (declareForm.getFieldError('bottleVolumes').length > 0) {
                        void declareForm.validateFields(['bottleVolumes']).catch(() => undefined);
                      }
                    }}
                    min={MIN_BOTTLE_VOLUME_ML}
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
                            PickedDate | undefined;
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
        title={t('ui.shipmentDetailTitle')}
        open={detailOf !== null}
        onCancel={() => setDetailOf(null)}
        footer={
          <Space>
            {detailOf && (
              <Button
                icon={<PictureOutlined />}
                onClick={() => {
                  setPhotosOf(detailOf.id);
                }}
              >
                {detailOf.discrepancyEvidence?.length
                  ? t('ui.shipmentEvidenceView')
                  : t('ui.shipmentPhotosCount', { count: detailOf.photos?.length ?? 0 })}
              </Button>
            )}
            <Button type="primary" onClick={() => setDetailOf(null)}>
              {t('ui.shipmentClose')}
            </Button>
          </Space>
        }
        width={760}
        centered
        destroyOnHidden
      >
        {detailOf && (
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
              <Descriptions.Item label={t('ui.invProduct')}>
                <strong>{detailOf.productName}</strong>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.invStatus')}>
                <Tag
                  color={STATUS_TAGS[detailOf.status].color}
                  icon={STATUS_TAGS[detailOf.status].icon}
                >
                  {t(`shipmentStatus.${detailOf.status}` as MessageKey)}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.declaredQuantity')}>
                {detailOf.declaredQuantity}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.receivedQuantity')}>
                {detailOf.receivedQuantity ?? '—'}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.bottleVolume')} span={2}>
                {detailOf.declaredBottleVolumesMl?.length ? (
                  <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                    <Typography.Text strong>
                      {t('ui.revenueColTotal')}:{' '}
                      {formatNumber(
                        detailOf.declaredBottleVolumesMl.reduce((a, b) => a + b, 0),
                        2,
                      )}{' '}
                      ml
                    </Typography.Text>
                    <Space wrap size={6}>
                      {detailOf.declaredBottleVolumesMl.map((v, i) => {
                        const seal = detailOf.sealCodes?.[i];
                        return (
                          <Tag key={i}>
                            {seal
                              ? `${t('ui.bottleVolumesItemWithSeal', { n: i + 1, seal })}: ${formatNumber(v, 2)} ml`
                              : `${t('ui.bottleVolumesItem', { n: i + 1 })}: ${formatNumber(v, 2)} ml`}
                          </Tag>
                        );
                      })}
                    </Space>
                  </Space>
                ) : detailOf.receivedBottleVolumeMl != null &&
                  detailOf.receivedBottleVolumeMl !== detailOf.declaredBottleVolumeMl ? (
                  <Typography.Text type="danger">
                    {detailOf.declaredBottleVolumeMl} → {detailOf.receivedBottleVolumeMl} ml
                  </Typography.Text>
                ) : (
                  `${detailOf.declaredBottleVolumeMl} ml`
                )}
              </Descriptions.Item>
              {!detailOf.declaredBottleVolumesMl?.length && detailOf.sealCodes?.length ? (
                <Descriptions.Item label={t('ui.sealCodesColumn')} span={2}>
                  <Space wrap size={6}>
                    {detailOf.sealCodes.map((code, i) => (
                      <Tag key={i}>
                        {t('ui.bottleVolumesItem', { n: i + 1 })}: {code}
                      </Tag>
                    ))}
                  </Space>
                </Descriptions.Item>
              ) : null}
              <Descriptions.Item label={t('ui.expectedShipDate')}>
                {formatDate(detailOf.expectedShipDate)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.bottleExpiresAt')}>
                {formatDate(detailOf.expiryDate)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.shipmentCreatedAt')}>
                {formatDate(detailOf.createdAt)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.shipmentReceivedAt')}>
                {detailOf.receivedAt ? formatDate(detailOf.receivedAt) : '—'}
              </Descriptions.Item>
            </Descriptions>
            {(detailChanges.length > 0 || detailOf.discrepancyNotes) && (
              <Descriptions
                size="small"
                column={1}
                bordered
                styles={{
                  label: {
                    width: 200,
                    background: detailOf.status === 'CANCELLED' ? '#fff2f0' : '#fff7e6',
                    color: detailOf.status === 'CANCELLED' ? '#cf1322' : '#ad4e00',
                    fontWeight: 500,
                  },
                }}
              >
                {detailChanges.length > 0 && (
                  <Descriptions.Item
                    label={t('ui.receivedSealDiffSummaryTitle', {
                      count: detailChanges.length,
                    })}
                  >
                    <Space orientation="vertical" size={2}>
                      {detailChanges.map((c) => (
                        <Typography.Text key={c.key} style={{ fontSize: 13 }}>
                          {c.text}
                        </Typography.Text>
                      ))}
                    </Space>
                  </Descriptions.Item>
                )}
                {detailOf.discrepancyNotes && (
                  <Descriptions.Item label={t('ui.discrepancyNotes')}>
                    <Typography.Text
                      type={detailOf.status === 'CANCELLED' ? 'danger' : undefined}
                      style={{ fontSize: 13 }}
                    >
                      {detailOf.discrepancyNotes}
                    </Typography.Text>
                  </Descriptions.Item>
                )}
              </Descriptions>
            )}
            {detailOf.photos && detailOf.photos.length > 0 && (
              <ShipmentPhotoGallery photos={detailOf.photos} columns={2} />
            )}
          </Space>
        )}
      </Modal>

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
                  label={t('ui.receivedSealCodes')}
                  extra={t('ui.receivedSealCodesPerBottleFieldsHelp')}
                >
                  <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                    {receivedSealEntries.slice(0, receivedQuantity).map((entry, i) => {
                      const declared = receiving?.sealCodes?.[i];
                      const isChanged =
                        Boolean(declared) &&
                        entry.code.trim().length > 0 &&
                        normalizeSeal(entry.code) !== normalizeSeal(declared);
                      const declaredVol = receiving?.declaredBottleVolumesMl?.[i];
                      const isVolumeChanged =
                        declaredVol !== undefined &&
                        entry.volume !== null &&
                        entry.volume !== declaredVol;
                      return (
                        <div key={i}>
                          <Row gutter={8} align="middle">
                            <Col flex={receivingPerBottle ? '1 1 60%' : '1 1 100%'}>
                              <Input
                                aria-label={`${t('ui.receivedSealCodes')} ${t('ui.bottleVolumesItem', { n: i + 1 })}`}
                                prefix={
                                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                    {t('ui.bottleVolumesItem', { n: i + 1 })}
                                  </Typography.Text>
                                }
                                placeholder={t('ui.receivedSealCodePlaceholder')}
                                value={entry.code}
                                status={isChanged ? 'warning' : undefined}
                                onChange={(e) => {
                                  const nextCode = e.target.value;
                                  updateReceivedEntry(i, { code: nextCode });
                                }}
                              />
                            </Col>
                            {receivingPerBottle && (
                              <Col flex="0 0 145px">
                                <InputNumber
                                  aria-label={`${t('ui.bottleVolume')} ${t('ui.bottleVolumesItem', { n: i + 1 })}`}
                                  min={0.1}
                                  value={entry.volume}
                                  status={isVolumeChanged ? 'warning' : undefined}
                                  placeholder={
                                    declaredVol !== undefined
                                      ? t('ui.receivedVolumeOverridePlaceholder', {
                                          ml: formatNumber(declaredVol, 2),
                                        })
                                      : undefined
                                  }
                                  suffix="ml"
                                  style={{ width: '100%' }}
                                  onChange={(val) => {
                                    const nextVol = typeof val === 'number' ? val : null;
                                    updateReceivedEntry(i, { volume: nextVol });
                                  }}
                                />
                              </Col>
                            )}
                          </Row>
                          {isChanged && declared && (
                            <Typography.Text
                              type="warning"
                              style={{ fontSize: 12, display: 'block', marginTop: 2 }}
                            >
                              {t('ui.receivedSealCodeChanged', { from: declared })}
                            </Typography.Text>
                          )}
                          {isVolumeChanged && declaredVol !== undefined && (
                            <Typography.Text
                              type="warning"
                              style={{ fontSize: 12, display: 'block', marginTop: 2 }}
                            >
                              {t('ui.receivedSealCodeChanged', {
                                from: `${formatNumber(declaredVol, 2)} ml`,
                              })}
                            </Typography.Text>
                          )}
                        </div>
                      );
                    })}
                    {receiveChanges.length > 0 && (
                      <Alert
                        type="warning"
                        showIcon
                        title={t('ui.receivedSealDiffSummaryTitle', {
                          count: receiveChanges.length,
                        })}
                        description={
                          <Space orientation="vertical" size={2}>
                            {receiveChanges.map((c) => (
                              <Typography.Text key={c.key} style={{ fontSize: 12 }}>
                                {c.text}
                              </Typography.Text>
                            ))}
                          </Space>
                        }
                      />
                    )}
                  </Space>
                </Form.Item>
              )}

              <Form.Item
                name="discrepancyNotes"
                label={t('ui.discrepancyNotes')}
                extra={t('ui.discrepancyNotesWithSealHelp')}
                dependencies={['receivedQuantity', 'receivedBottleVolumeMl']}
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, notes: string | undefined) {
                      const differs = receiveDiffers(
                        getFieldValue('receivedQuantity'),
                        getFieldValue('receivedBottleVolumeMl'),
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
