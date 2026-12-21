import { DesktopOutlined, ExperimentOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Progress,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState } from 'react';
import { errorMessage } from '@/shared/api';
import { ReauthCancelled } from '@/shared/auth';
import { codeLabel } from '@/shared/codes';
import { formatDate } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { RowActions, StatusChips } from '@/shared/table';
import { useNameLookups } from '@/shared/lookups';
import { PageCard, TwoLine } from '@/shared/ui';
import { BottleHistoryDrawer } from './BottleHistoryDrawer';
import {
  BOTTLE_STATUS_COLOR,
  type Bottle,
  type BottleKind,
  type BottleStatus,
  useBottleStatusCounts,
  useBottles,
  useBrandProducts,
  useCreateInventoryAdjustment,
  useInventoryBatches,
  useInventoryReport,
  useMachinesForRefill,
  useRefillWorklist,
  useRegisterBottle,
  useRemoveBottleFromSlot,
} from './api';

const PAGE_SIZE = 20;

/**
 * Thứ tự nút lọc: chai đang dùng → cần xử lý → đã đóng (đã chiết, đã trả, đã thanh lý). Nút của trạng
 * thái không còn chai nào được ẩn để thanh lọc gọn.
 */
const BOTTLE_STATUSES: readonly BottleStatus[] = [
  'IN_STOCK',
  'INSTALLED',
  'LOW',
  'EMPTY',
  'DAMAGED',
  'EXPIRED',
  'DECANTED',
  'RETURNED_TO_BRAND',
  'LIQUIDATED',
];
/** Mở tab là thấy chai đang nằm trong kho — việc chính của thủ kho; trạng thái khác bấm một lần. */
const DEFAULT_STATUS: BottleStatus = 'IN_STOCK';
const BOTTLE_KINDS: readonly BottleKind[] = ['ORIGINAL', 'PLATFORM'];

/** Màu thanh dung tích: sắp hết vàng, hết / hỏng / quá hạn đỏ, còn lại theo màu chính. */
const VOLUME_STROKE: Partial<Record<BottleStatus, string>> = {
  LOW: 'var(--data-low)',
  EMPTY: 'var(--tone-err)',
  DAMAGED: 'var(--tone-err)',
  EXPIRED: 'var(--tone-err)',
};

interface RegisterBottleValues {
  batchId: string;
  identifier: string;
  initialVolumeMl: number;
}

interface RemoveBottleValues {
  notes?: string;
}

interface AdjustInventoryValues {
  afterQuantityMl: number;
  reason: string;
}

/**
 * FR-INV-02, 04, 15, 16, 17: Danh sách chai nước hoa, đăng ký chai vào kho,
 * tháo chai khỏi slot về kho, điều chỉnh tồn kho (xác thực lại) và xem lịch sử từng chai.
 */
export function BottlesTab({
  canManage,
  canAdjust,
  isPlatform,
  canSeeMachines = false,
}: {
  readonly canManage: boolean;
  readonly canAdjust: boolean;
  readonly isPlatform: boolean;
  readonly canSeeMachines?: boolean;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<BottleStatus | undefined>(DEFAULT_STATUS);
  const [batchFilter, setBatchFilter] = useState<string | undefined>(undefined);
  const [kindFilter, setKindFilter] = useState<BottleKind | undefined>(undefined);
  const [productFilter, setProductFilter] = useState<string | undefined>(undefined);
  const [myMachineOnly, setMyMachineOnly] = useState(false);

  const canFilterMyMachines = isPlatform && canSeeMachines;
  const assignedMachines = useMachinesForRefill(canFilterMyMachines);
  const inventoryReport = useInventoryReport(undefined, canFilterMyMachines);
  const worklist = useRefillWorklist(canFilterMyMachines);

  const myMachineInfo = useMemo(() => {
    const machines = assignedMachines.data?.items ?? [];
    const machineIds = new Set(machines.map((m) => m.id));
    const slotIds = new Set<string>();
    const productIds = new Set<string>();
    for (const item of inventoryReport.data ?? []) {
      if (item.machineId && machineIds.has(item.machineId)) {
        if (item.fragranceProductId) productIds.add(item.fragranceProductId);
        if (item.slotId) slotIds.add(item.slotId);
      }
    }
    for (const item of worklist.data?.items ?? []) {
      if (machineIds.has(item.machineId)) {
        if (item.fragranceProductId) productIds.add(item.fragranceProductId);
        if (item.slotId) slotIds.add(item.slotId);
      }
    }
    const label =
      machines.length === 1
        ? machines[0]!.displayName || machines[0]!.serialNumber
        : t('ui.bottleMyMachineCount', { count: machines.length });
    return { machineCount: machines.length, slotIds, productIds, label };
  }, [assignedMachines.data?.items, inventoryReport.data, worklist.data?.items, t]);

  // Bộ lọc ngoài trạng thái — dùng chung cho danh sách và số đếm trên nút trạng thái.
  const scope = { batchId: batchFilter, kind: kindFilter, fragranceProductId: productFilter };
  const bottles = useBottles({
    page: myMachineOnly ? 1 : page,
    pageSize: myMachineOnly ? 200 : PAGE_SIZE,
    status: statusFilter,
    ...scope,
  });
  const statusCounts = useBottleStatusCounts(BOTTLE_STATUSES, scope);
  const countsReady = BOTTLE_STATUSES.every((status) => statusCounts[status] !== undefined);
  const totalCount = BOTTLE_STATUSES.reduce((sum, status) => sum + (statusCounts[status] ?? 0), 0);
  // Chưa đếm xong thì hiện đủ nút để thanh lọc không nhảy; đếm xong ẩn trạng thái không có chai.
  const visibleStatuses = BOTTLE_STATUSES.filter(
    (status) => !countsReady || (statusCounts[status] ?? 0) > 0 || status === statusFilter,
  );
  const selectStatus = (status: BottleStatus | undefined) => {
    setStatusFilter(status);
    setPage(1);
  };
  const batches = useInventoryBatches();
  const products = useBrandProducts(true);
  const { brandName, slotLabel } = useNameLookups();

  const registerBottle = useRegisterBottle();
  const removeFromSlot = useRemoveBottleFromSlot();
  const adjustInventory = useCreateInventoryAdjustment();

  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerForm] = Form.useForm<RegisterBottleValues>();

  const [removing, setRemoving] = useState<Bottle | null>(null);
  const [removeForm] = Form.useForm<RemoveBottleValues>();

  const [adjusting, setAdjusting] = useState<Bottle | null>(null);
  const [adjustForm] = Form.useForm<AdjustInventoryValues>();
  const watchedAfterMl = Form.useWatch('afterQuantityMl', adjustForm);

  const [historyBottle, setHistoryBottle] = useState<Bottle | null>(null);

  const batchMap = useMemo(
    () => new Map((batches.data?.items ?? []).map((b) => [b.id, b])),
    [batches.data?.items],
  );
  const productMap = useMemo(
    () => new Map((products.data?.items ?? []).map((p) => [p.id, p])),
    [products.data?.items],
  );

  const resolveProductName = (bottle: Bottle): string => {
    if (bottle.fragranceProductId) {
      const product = productMap.get(bottle.fragranceProductId);
      if (product) return product.name;
    }
    const batch = batchMap.get(bottle.batchId);
    if (batch?.productName) return batch.productName;
    if (batch?.fragranceProductId) {
      const product = productMap.get(batch.fragranceProductId);
      if (product) return product.name;
    }
    return '—';
  };

  const resolveBatchNumber = (bottle: Bottle): string =>
    batchMap.get(bottle.batchId)?.batchNumber ?? '—';

  const handleRegister = async () => {
    const values = await registerForm.validateFields().catch(() => null);
    if (!values) return;
    try {
      await registerBottle.mutateAsync({
        batchId: values.batchId,
        identifier: values.identifier.trim(),
        initialVolumeMl: values.initialVolumeMl,
      });
      void message.success(t('inv.bottleRegistered'));
      setRegisterOpen(false);
      registerForm.resetFields();
    } catch (error) {
      void message.error(errorMessage(error, t));
    }
  };

  const handleRemove = async () => {
    if (!removing?.installedSlotId) return;
    const values = await removeForm.validateFields().catch(() => null);
    if (!values) return;
    try {
      const trimmedNotes = values.notes?.trim();
      await removeFromSlot.mutateAsync({
        slotId: removing.installedSlotId,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      });
      void message.success(t('ui.bottleRemovedSuccess'));
      setRemoving(null);
      removeForm.resetFields();
    } catch (error) {
      void message.error(errorMessage(error, t));
    }
  };

  const handleAdjust = async () => {
    if (!adjusting) return;
    const values = await adjustForm.validateFields().catch(() => null);
    if (!values) return;
    try {
      await adjustInventory.mutateAsync({
        bottleId: adjusting.id,
        ...(adjusting.installedSlotId ? { slotId: adjusting.installedSlotId } : {}),
        afterQuantityMl: values.afterQuantityMl,
        reason: values.reason.trim(),
      });
      void message.success(t('ui.inventoryAdjustedSuccess'));
      setAdjusting(null);
      adjustForm.resetFields();
    } catch (error) {
      if (error instanceof ReauthCancelled) return;
      void message.error(errorMessage(error, t));
    }
  };

  const columns: ColumnsType<Bottle> = [
    {
      title: t('ui.bottleIdentifierLabel'),
      dataIndex: 'identifier',
      key: 'identifier',
      // ADR-0038 mục 5: chai gốc chỉ để chiết; chai nền tảng mới lên máy. Mã tem chỉ nhân sự nền tảng thấy.
      // Mã chai không bẻ dòng; mã tem chữ nhỏ ngay dưới — mỗi chai tối đa hai dòng thấp.
      render: (value: string, record) => (
        <div style={{ whiteSpace: 'nowrap' }}>
          <Typography.Text strong>{value}</Typography.Text>
          <div>
            <Space size={8}>
              <Tag
                color={
                  record.status === 'INSTALLED'
                    ? 'green'
                    : record.kind === 'PLATFORM'
                      ? 'geekblue'
                      : 'default'
                }
              >
                {t(
                  record.status === 'INSTALLED'
                    ? 'ui.bottleKindLoaded'
                    : record.kind === 'PLATFORM'
                      ? 'ui.bottleKindPlatform'
                      : 'ui.bottleKindOriginal',
                )}
              </Tag>
              {record.sealCode && (
                <Typography.Text type="secondary" copyable style={{ fontSize: 12 }}>
                  {t('ui.sealCodeValue', { code: record.sealCode })}
                </Typography.Text>
              )}
            </Space>
          </div>
        </div>
      ),
    },
    {
      title: t('ui.invProduct'),
      key: 'product',
      render: (_, record) => (
        <TwoLine
          main={resolveProductName(record)}
          sub={isPlatform ? brandName(record.brandId) : undefined}
        />
      ),
    },
    {
      title: t('ui.bottleBatchLabel'),
      key: 'batch',
      render: (_, record) => resolveBatchNumber(record),
    },
    {
      title: t('ui.bottleRemainingMl'),
      dataIndex: 'currentEstimatedMl',
      key: 'currentEstimatedMl',
      render: (ml: number, record) =>
        record.initialVolumeMl ? (
          <div style={{ minWidth: 120 }}>
            <Progress
              percent={Math.min(100, Math.round((ml / record.initialVolumeMl) * 100))}
              size="small"
              showInfo={false}
              strokeColor={VOLUME_STROKE[record.status] ?? 'var(--data)'}
              style={{ margin: 0 }}
            />
            <Typography.Text style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
              {`${ml} / ${record.initialVolumeMl} ml`}
            </Typography.Text>
          </div>
        ) : (
          `${ml} ml`
        ),
    },
    {
      title: t('ui.bottleOwnerLabel'),
      dataIndex: 'owner',
      key: 'owner',
      render: (owner: Bottle['owner']) => codeLabel(t, 'revenueOwner', owner),
    },
    {
      title: t('ui.bottleExpiresAt'),
      dataIndex: 'expiresAt',
      key: 'expiresAt',
      render: (iso: string | null | undefined) => (
        <span style={{ whiteSpace: 'nowrap' }}>{iso ? formatDate(iso) : '—'}</span>
      ),
    },
    {
      title: t('ui.invStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (status: BottleStatus, record) => (
        <TwoLine
          main={
            <Tag color={BOTTLE_STATUS_COLOR[status]}>{codeLabel(t, 'bottleStatus', status)}</Tag>
          }
          sub={record.installedSlotId ? slotLabel(record.installedSlotId) : undefined}
        />
      ),
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      render: (_, record) => (
        <RowActions
          primary={{
            key: 'history',
            label: t('ui.bottleHistory'),
            onClick: () => setHistoryBottle(record),
          }}
          actions={[
            {
              key: 'adjust',
              label: t('ui.adjustInventory'),
              visible: canAdjust && record.status !== 'DECANTED',
              onClick: () => {
                setAdjusting(record);
                adjustForm.setFieldsValue({
                  afterQuantityMl: record.currentEstimatedMl,
                  reason: '',
                });
              },
            },
            {
              key: 'remove',
              label: t('ui.removeFromSlot'),
              danger: true,
              visible: canManage && Boolean(record.installedSlotId),
              onClick: () => {
                setRemoving(record);
                removeForm.resetFields();
              },
            },
          ]}
        />
      ),
    },
  ];

  const hasFilters =
    myMachineOnly ||
    batchFilter !== undefined ||
    kindFilter !== undefined ||
    productFilter !== undefined;

  const displayedBottles = useMemo(() => {
    const raw = bottles.data ? [...bottles.data.items] : [];
    const filtered = myMachineOnly
      ? raw.filter(
          (b) =>
            (b.installedSlotId != null && myMachineInfo.slotIds.has(b.installedSlotId)) ||
            (b.fragranceProductId != null && myMachineInfo.productIds.has(b.fragranceProductId)),
        )
      : raw;
    return filtered.sort((a, b) => {
      const aEmpty = Number(a.currentEstimatedMl) <= 0 ? 1 : 0;
      const bEmpty = Number(b.currentEstimatedMl) <= 0 ? 1 : 0;
      return aEmpty - bEmpty;
    });
  }, [bottles.data, myMachineOnly, myMachineInfo]);

  const productOptions = useMemo(() => {
    const items = products.data?.items ?? [];
    const visible = myMachineOnly ? items.filter((p) => myMachineInfo.productIds.has(p.id)) : items;
    return visible.map((product) => ({
      value: product.id,
      label: isPlatform ? `${product.name} — ${brandName(product.brandId)}` : product.name,
    }));
  }, [products.data?.items, myMachineOnly, myMachineInfo.productIds, isPlatform, brandName]);

  const adjustmentDiff =
    adjusting !== null && typeof watchedAfterMl === 'number'
      ? Number((watchedAfterMl - adjusting.currentEstimatedMl).toFixed(2))
      : null;

  return (
    <>
      <PageCard
        lead={t('ui.bottleLead')}
        actions={
          canManage && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setRegisterOpen(true)}>
              {t('ui.registerBottle')}
            </Button>
          )
        }
        filters={
          <>
            {' '}
            <StatusChips
              label={t('ui.invStatus')}
              value={statusFilter}
              onChange={selectStatus}
              allCount={countsReady ? totalCount : '…'}
              options={visibleStatuses.map((status) => ({
                value: status,
                label: codeLabel(t, 'bottleStatus', status),
                count: statusCounts[status] ?? '…',
              }))}
            />
            {canFilterMyMachines && myMachineInfo.machineCount > 0 && (
              <Button
                type={myMachineOnly ? 'primary' : 'default'}
                icon={<DesktopOutlined />}
                onClick={() => {
                  const next = !myMachineOnly;
                  setMyMachineOnly(next);
                  if (next && productFilter && !myMachineInfo.productIds.has(productFilter)) {
                    setProductFilter(undefined);
                  }
                  setPage(1);
                }}
              >
                {t('ui.bottleMyMachineOnly')}
                {myMachineOnly ? ` · ${myMachineInfo.label}` : ''}
              </Button>
            )}
            <Select<BottleKind | 'ALL'>
              style={{ width: 180 }}
              aria-label={t('ui.bottleKindFilter')}
              value={kindFilter ?? 'ALL'}
              onChange={(value) => {
                setKindFilter(value === 'ALL' ? undefined : value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: t('ui.bottleKindAll') },
                ...BOTTLE_KINDS.map((kind) => ({
                  value: kind,
                  label: t(kind === 'PLATFORM' ? 'ui.bottleKindPlatform' : 'ui.bottleKindOriginal'),
                })),
              ]}
            />
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              style={{ width: 240 }}
              aria-label={t('ui.invProduct')}
              placeholder={t('ui.bottleProductFilter')}
              value={productFilter}
              loading={products.isLoading}
              onChange={(value: string | undefined) => {
                setProductFilter(value);
                setPage(1);
              }}
              options={productOptions}
            />
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              style={{ width: 260 }}
              placeholder={t('ui.selectBatchPlaceholder')}
              value={batchFilter}
              loading={batches.isLoading}
              onChange={(value: string | undefined) => {
                setBatchFilter(value);
                setPage(1);
              }}
              options={(batches.data?.items ?? []).map((b) => ({
                value: b.id,
                label: b.productName ? `${b.batchNumber} — ${b.productName}` : b.batchNumber,
              }))}
            />
            {hasFilters && (
              <Button
                onClick={() => {
                  setMyMachineOnly(false);
                  setBatchFilter(undefined);
                  setKindFilter(undefined);
                  setProductFilter(undefined);
                  setPage(1);
                }}
              >
                {t('ui.clearFilter')}
              </Button>
            )}
          </>
        }
      >
        <Table
          columns={columns}
          dataSource={displayedBottles}
          rowKey="id"
          size="middle"
          scroll={{ x: 'max-content' }}
          loading={
            bottles.isLoading ||
            (myMachineOnly &&
              (assignedMachines.isLoading || inventoryReport.isLoading || worklist.isLoading))
          }
          locale={{
            emptyText: myMachineOnly ? t('ui.bottleMyMachineEmpty') : t('ui.noBottlesFound'),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: myMachineOnly ? displayedBottles.length : (bottles.data?.meta.total ?? 0),
            onChange: (nextPage) => setPage(nextPage),
            showSizeChanger: false,
          }}
        />
      </PageCard>

      <Modal
        title={
          <span>
            <ExperimentOutlined /> {t('ui.registerBottle')}
          </span>
        }
        open={registerOpen}
        onOk={handleRegister}
        confirmLoading={registerBottle.isPending}
        onCancel={() => {
          setRegisterOpen(false);
          registerForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form form={registerForm} layout="vertical">
          <Form.Item
            name="batchId"
            label={t('ui.bottleBatchLabel')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              loading={batches.isLoading}
              placeholder={t('ui.selectBatchPlaceholder')}
              options={(batches.data?.items ?? []).map((b) => ({
                value: b.id,
                label: b.productName ? `${b.batchNumber} — ${b.productName}` : b.batchNumber,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="identifier"
            label={t('ui.bottleIdentifierLabel')}
            rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
          >
            <Input maxLength={100} placeholder={t('ui.bottleIdentifierPlaceholder')} />
          </Form.Item>
          <Form.Item
            name="initialVolumeMl"
            label={t('ui.bottleInitialVolumeLabel')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <InputNumber min={0.1} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={
          removing
            ? t('ui.removeFromSlotTitle', { bottle: removing.identifier })
            : t('ui.removeFromSlot')
        }
        open={removing !== null}
        onOk={handleRemove}
        confirmLoading={removeFromSlot.isPending}
        onCancel={() => {
          setRemoving(null);
          removeForm.resetFields();
        }}
        destroyOnHidden
      >
        {removing && (
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Alert
              type="info"
              showIcon
              title={t('ui.removeFromSlotHint', { ml: String(removing.currentEstimatedMl) })}
            />
            <Form form={removeForm} layout="vertical">
              <Form.Item name="notes" label={t('ui.invNotes')}>
                <Input.TextArea
                  rows={3}
                  maxLength={500}
                  placeholder={t('ui.removeBottleNotesPlaceholder')}
                />
              </Form.Item>
            </Form>
          </Space>
        )}
      </Modal>

      <Modal
        title={
          adjusting
            ? t('ui.adjustInventoryTitle', { bottle: adjusting.identifier })
            : t('ui.adjustInventory')
        }
        open={adjusting !== null}
        onOk={handleAdjust}
        confirmLoading={adjustInventory.isPending}
        onCancel={() => {
          setAdjusting(null);
          adjustForm.resetFields();
        }}
        destroyOnHidden
      >
        {adjusting && (
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Alert type="warning" showIcon title={t('ui.adjustInventoryReauthHint')} />
            <Typography.Text>
              {t('ui.currentEstimatedMlLabel')}:{' '}
              <Typography.Text strong>{adjusting.currentEstimatedMl} ml</Typography.Text>
            </Typography.Text>
            <Form form={adjustForm} layout="vertical">
              <Form.Item
                name="afterQuantityMl"
                label={t('ui.afterQuantityMlLabel')}
                rules={[{ required: true, message: t('validation.required') }]}
                extra={
                  adjustmentDiff !== null
                    ? t('ui.adjustmentDifferencePreview', {
                        diff: adjustmentDiff > 0 ? `+${adjustmentDiff}` : String(adjustmentDiff),
                      })
                    : undefined
                }
              >
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
              <Form.Item
                name="reason"
                label={t('ui.adjustmentReasonLabel')}
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: t('inv.adjustmentReasonRequired'),
                  },
                ]}
              >
                <Input.TextArea
                  rows={3}
                  maxLength={500}
                  placeholder={t('ui.adjustmentReasonPlaceholder')}
                />
              </Form.Item>
            </Form>
          </Space>
        )}
      </Modal>

      <BottleHistoryDrawer
        bottle={historyBottle}
        productName={historyBottle ? resolveProductName(historyBottle) : undefined}
        batchNumber={historyBottle ? resolveBatchNumber(historyBottle) : undefined}
        onClose={() => setHistoryBottle(null)}
      />
    </>
  );
}
