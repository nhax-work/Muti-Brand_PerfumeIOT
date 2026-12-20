import {
  CheckOutlined,
  CloseOutlined,
  PictureOutlined,
  PlusOutlined,
  PrinterOutlined,
  SendOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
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
  Upload,
  message,
  type UploadFile,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage, unwrap } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/format';
import { RowActions } from '@/shared/table';
import { PageCard, TwoLine, When } from '@/shared/ui';
import {
  EMPTY_ISSUE_STATUS_COLOR,
  type EmptyBottleIssue,
  type ShipmentEvidence,
  useAddEmptyBottlePackingPhoto,
  useAddEmptyBottleUnboxingEvidence,
  useAllBrands,
  useCancelEmptyBottleIssue,
  useConfirmEmptyBottleReceipt,
  useCreateEmptyBottleIssue,
  useDeleteEmptyBottleUnboxingEvidence,
  useEmptyBottleIssues,
  useIssueEmptyBottles,
  usePrepareEmptyBottleBoxSeal,
} from './api';
import { DecantGuideIllustrations } from './DecantGuideIllustrations';
import { ShipmentEvidenceGallery } from './ShipmentEvidence';
import { PhotoPicker } from './ShipmentPhotos';
import { BottleSealSheet, BoxSealSheet } from './SealPrint';
import { usePrintRoot } from './usePrintRoot';

/** Ít nhất bằng số chai yêu cầu, và số gợi ý theo ml dự kiến nếu lớn hơn (ADR-0065 mục 3). */
function minIssueQuantity(issue: EmptyBottleIssue): number {
  return Math.max(issue.requestedQuantity, issue.suggestedQuantity ?? 0);
}

export function EmptyBottleIssuesTab({
  canRequest,
  canIssue,
}: {
  readonly canRequest: boolean;
  readonly canIssue: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const issues = useEmptyBottleIssues();
  const brands = useAllBrands(canIssue);
  const brandProfile = useQuery({
    queryKey: ['brand-profile'],
    queryFn: () => unwrap(api.GET('/brands/me')),
    enabled: canRequest && !canIssue,
  });
  const rawProfileAddress = brandProfile.data?.contactInfo?.['address'];
  const profileAddress = typeof rawProfileAddress === 'string' ? rawProfileAddress.trim() : '';
  const create = useCreateEmptyBottleIssue();
  const prepareBoxSeal = usePrepareEmptyBottleBoxSeal();
  const issueMut = useIssueEmptyBottles();
  const addPackingPhoto = useAddEmptyBottlePackingPhoto();
  const addUnboxing = useAddEmptyBottleUnboxingEvidence();
  const removeUnboxing = useDeleteEmptyBottleUnboxingEvidence();
  const confirmMut = useConfirmEmptyBottleReceipt();
  const cancelMut = useCancelEmptyBottleIssue();
  const unboxingBusyRef = useRef(false);
  const [unboxingBusy, setUnboxingBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm] = Form.useForm<{
    brandId?: string;
    plannedVolumeMl?: number;
    quantity?: number;
    useProfileAddress?: boolean;
    shippingAddress?: string;
    notes?: string;
  }>();
  const plannedVolumeInput = Form.useWatch('plannedVolumeMl', createForm);
  const useProfileAddress = Form.useWatch('useProfileAddress', createForm);
  const [issuing, setIssuing] = useState<EmptyBottleIssue | null>(null);
  const [boxSealPrinted, setBoxSealPrinted] = useState(false);
  const [boxSealConfirmed, setBoxSealConfirmed] = useState(false);
  const [issueForm] = Form.useForm<{
    issuedQuantity: number;
    notes?: string;
    photos: UploadFile[];
  }>();
  const [viewingPhotos, setViewingPhotos] = useState<readonly string[] | null>(null);
  const [viewingUnboxing, setViewingUnboxing] = useState<readonly ShipmentEvidence[] | null>(null);
  const [boxSealIssue, setBoxSealIssue] = useState<EmptyBottleIssue | null>(null);
  const [guideIssue, setGuideIssue] = useState<EmptyBottleIssue | null>(null);
  const [confirming, setConfirming] = useState<EmptyBottleIssue | null>(null);
  const [confirmForm] = Form.useForm<{ receivedQuantity: number; discrepancyNotes?: string }>();
  const receivedQty = Form.useWatch('receivedQuantity', confirmForm);
  const issuedQtyInput = Form.useWatch('issuedQuantity', issueForm);
  const issuingPrint = usePrintRoot();
  const boxSealPrint = usePrintRoot();
  const guidePrint = usePrintRoot();

  const handleCreate = async () => {
    const values = await createForm.validateFields().catch(() => null);
    if (!values) return;
    if (!canIssue && values.useProfileAddress && !profileAddress) {
      void message.error(t('inv.emptyIssueProfileAddressMissing'));
      return;
    }
    try {
      const created = await create.mutateAsync({
        ...(canIssue && values.brandId ? { brandId: values.brandId } : {}),
        ...(canIssue
          ? { quantity: values.quantity }
          : {
              plannedVolumeMl: values.plannedVolumeMl,
              quantity: Math.ceil(
                (values.plannedVolumeMl ?? 0) / SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
              ),
            }),
        ...(values.useProfileAddress
          ? { useProfileAddress: true }
          : values.shippingAddress?.trim()
            ? { shippingAddress: values.shippingAddress.trim() }
            : {}),
        ...(values.notes?.trim() ? { notes: values.notes.trim() } : {}),
      });
      void message.success(t(canIssue ? 'inv.emptyIssueIssued' : 'inv.emptyIssueRequested'));
      setCreateOpen(false);
      createForm.resetFields();
      if (canIssue && created.boxSealCode) {
        setBoxSealIssue(created);
      }
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const handleIssue = async () => {
    if (!issuing) return;
    const values = await issueForm.validateFields().catch(() => null);
    if (!values) return;
    try {
      for (const f of values.photos ?? []) {
        if (f.originFileObj) {
          await addPackingPhoto.mutateAsync({ id: issuing.id, file: f.originFileObj });
        }
      }
      await issueMut.mutateAsync({
        id: issuing.id,
        issuedQuantity: values.issuedQuantity,
        ...(values.notes?.trim() ? { notes: values.notes.trim() } : {}),
      });
      void message.success(t('inv.emptyIssueIssued'));
      setIssuing(null);
      issueForm.resetFields();
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const handleUploadUnboxing = async (file: File) => {
    if (!confirming || unboxingBusyRef.current) return;
    const isVideo =
      ['video/mp4', 'video/quicktime'].includes(file.type) || /\.(mp4|mov)$/i.test(file.name);
    const maxBytes = isVideo
      ? SPEC_CONSTRAINTS.SHIPMENT_EVIDENCE_VIDEO_MAX_BYTES
      : SPEC_CONSTRAINTS.SHIPMENT_PHOTO_MAX_BYTES;
    if (file.size > maxBytes) {
      void message.error(
        isVideo
          ? t('inv.shipmentEvidenceTooLarge', { maxMb: 50 })
          : t('inv.shipmentPhotoTooLarge', { maxMb: 5 }),
      );
      return;
    }
    unboxingBusyRef.current = true;
    setUnboxingBusy(true);
    try {
      const updated = await addUnboxing.mutateAsync({ id: confirming.id, file });
      setConfirming(updated);
    } catch (err) {
      void message.error(errorMessage(err, t));
    } finally {
      unboxingBusyRef.current = false;
      setUnboxingBusy(false);
    }
  };

  const handleRemoveUnboxing = async (evidenceId: string) => {
    if (!confirming || unboxingBusyRef.current) return;
    unboxingBusyRef.current = true;
    setUnboxingBusy(true);
    try {
      const updated = await removeUnboxing.mutateAsync({ id: confirming.id, evidenceId });
      setConfirming(updated);
    } catch (err) {
      void message.error(errorMessage(err, t));
    } finally {
      unboxingBusyRef.current = false;
      setUnboxingBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirming || unboxingBusy) return;
    if ((confirming.unboxingEvidence?.length ?? 0) === 0) {
      void message.error(t('inv.emptyIssueUnboxingRequired'));
      return;
    }
    const values = await confirmForm.validateFields().catch(() => null);
    if (!values) return;
    try {
      const updated = await confirmMut.mutateAsync({
        id: confirming.id,
        receivedQuantity: values.receivedQuantity,
        ...(values.discrepancyNotes?.trim()
          ? { discrepancyNotes: values.discrepancyNotes.trim() }
          : {}),
      });
      void message.success(
        updated.status === 'DISCREPANCY'
          ? t('inv.emptyIssueDiscrepancy')
          : t('inv.emptyIssueReceived'),
      );
      setConfirming(null);
      if (updated.sealCodes && updated.sealCodes.length > 0) {
        setGuideIssue(updated);
      }
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const handleCancel = async (record: EmptyBottleIssue) => {
    try {
      await cancelMut.mutateAsync(record.id);
      void message.success(t('inv.emptyIssueCancelled'));
    } catch (err) {
      void message.error(errorMessage(err, t));
    }
  };

  const columns: ColumnsType<EmptyBottleIssue> = [
    {
      title: canIssue ? t('ui.brandName') : t('ui.createdAt'),
      key: 'createdAt',
      width: 160,
      render: (_, r) =>
        canIssue ? (
          <TwoLine main={r.brandName ?? '—'} sub={formatDateTime(r.createdAt)} />
        ) : (
          <When value={r.createdAt} />
        ),
    },
    {
      title: t('ui.emptyQuantity'),
      key: 'quantity',
      width: 160,
      render: (_, r) => (
        <TwoLine
          main={
            r.plannedVolumeMl != null
              ? t('ui.emptyQuantityWithVolume', {
                  count: r.requestedQuantity,
                  ml: r.plannedVolumeMl,
                })
              : t('ui.emptyQuantityCount', { count: r.requestedQuantity })
          }
          sub={t('ui.emptyQuantitySub', {
            issued: r.issuedQuantity ?? '—',
            received: r.receivedQuantity ?? '—',
          })}
        />
      ),
    },
    {
      title: t('ui.invStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status: EmptyBottleIssue['status']) => (
        <Tag color={EMPTY_ISSUE_STATUS_COLOR[status]}>{t(`emptyBottleIssueStatus.${status}`)}</Tag>
      ),
    },
    {
      title: t('ui.shippingAddress'),
      key: 'shippingAddress',
      width: 220,
      render: (_, r) => (
        <TwoLine main={r.shippingAddress || '—'} sub={r.discrepancyNotes || r.notes || undefined} />
      ),
    },
    {
      title: t('ui.shipmentPhotos'),
      key: 'media',
      render: (_, record) => {
        const packCount = record.packingPhotoUrls?.length ?? 0;
        const unboxCount = record.unboxingEvidence?.length ?? 0;
        if (packCount === 0 && unboxCount === 0) return '—';
        return (
          <Space size={4} wrap>
            {packCount > 0 && (
              <Button
                size="small"
                icon={<PictureOutlined />}
                onClick={() => setViewingPhotos(record.packingPhotoUrls!)}
              >
                {t('ui.shipmentPhotosCount', { count: packCount })}
              </Button>
            )}
            {unboxCount > 0 && (
              <Button
                size="small"
                icon={<PictureOutlined />}
                onClick={() => setViewingUnboxing(record.unboxingEvidence!)}
              >
                {t('ui.viewUnboxingEvidence', { count: unboxCount })}
              </Button>
            )}
          </Space>
        );
      },
    },
    {
      title: t('ui.actions'),
      key: 'actions',
      fixed: 'right',
      width: 200,
      render: (_, record) => {
        const actions = [];
        if (canIssue && record.status === 'REQUESTED') {
          actions.push({
            key: 'issue',
            label: t('ui.issueEmptyBottles'),
            icon: <SendOutlined />,
            onClick: async () => {
              try {
                const prepared = record.boxSealCode
                  ? record
                  : await prepareBoxSeal.mutateAsync(record.id);
                setBoxSealPrinted(false);
                setBoxSealConfirmed(false);
                issueForm.setFieldsValue({
                  issuedQuantity: minIssueQuantity(prepared),
                  notes: prepared.notes ?? undefined,
                  photos: [],
                });
                setIssuing(prepared);
              } catch (err) {
                void message.error(errorMessage(err, t));
              }
            },
          });
        }
        if (canRequest && record.status === 'ISSUED') {
          actions.push({
            key: 'confirm',
            label: t('ui.confirmEmptyReceipt'),
            icon: <CheckOutlined />,
            onClick: () => {
              confirmForm.setFieldsValue({
                receivedQuantity: record.issuedQuantity ?? record.requestedQuantity,
                discrepancyNotes: undefined,
              });
              setConfirming(record);
            },
          });
        }
        if (canRequest && record.status === 'REQUESTED') {
          actions.push({
            key: 'cancel',
            label: t('ui.cancel'),
            icon: <CloseOutlined />,
            danger: true,
            onClick: () => void handleCancel(record),
          });
        }
        if (canIssue && record.boxSealCode) {
          actions.push({
            key: 'box-seal',
            label: t('ui.printBoxSeal'),
            icon: <PrinterOutlined />,
            onClick: () => setBoxSealIssue(record),
          });
        }
        if (record.sealCodes && record.sealCodes.length > 0) {
          actions.push({
            key: 'seals-guide',
            label: t('ui.printSealsAndGuide'),
            icon: <PrinterOutlined />,
            onClick: () => setGuideIssue(record),
          });
        }
        if (actions.length === 0) return null;
        return <RowActions primary={actions[0]!} actions={actions.slice(1)} />;
      },
    },
  ];

  return (
    <>
      <PageCard
        lead={t('ui.emptyBottleLead')}
        actions={
          (canRequest || canIssue) && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                createForm.resetFields();
                setCreateOpen(true);
              }}
            >
              {canIssue ? t('ui.emptyIssueCreateDirect') : t('ui.requestEmptyBottles')}
            </Button>
          )
        }
      >
        <Table
          rowKey="id"
          loading={issues.isLoading}
          dataSource={issues.data?.items ?? []}
          columns={columns}
          scroll={{ x: 1000 }}
        />
      </PageCard>

      <Modal
        title={canIssue ? t('ui.emptyIssueCreateDirect') : t('ui.requestEmptyBottles')}
        open={createOpen}
        onOk={handleCreate}
        confirmLoading={create.isPending}
        onCancel={() => setCreateOpen(false)}
        destroyOnHidden
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={t('ui.emptyBottleVolumeNotice', { max: SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML })}
        />
        <Form form={createForm} layout="vertical">
          {canIssue && (
            <Form.Item
              name="brandId"
              label={t('ui.brandName')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Select
                loading={brands.isLoading}
                options={(brands.data?.items ?? []).map((b) => ({ label: b.name, value: b.id }))}
              />
            </Form.Item>
          )}
          {canIssue ? (
            <Form.Item
              name="quantity"
              label={t('ui.issuedQuantity')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <InputNumber min={1} precision={0} style={{ width: '100%' }} />
            </Form.Item>
          ) : (
            <Form.Item
              name="plannedVolumeMl"
              label={t('ui.plannedVolumeMl')}
              extra={
                typeof plannedVolumeInput === 'number' && plannedVolumeInput > 0
                  ? t('ui.suggestedBottlesHint', {
                      count: Math.ceil(
                        plannedVolumeInput / SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
                      ),
                      max: SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
                    })
                  : undefined
              }
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <InputNumber min={1} style={{ width: '100%' }} />
            </Form.Item>
          )}
          {!canIssue && (
            <Form.Item name="useProfileAddress" valuePropName="checked" style={{ marginBottom: 8 }}>
              <Checkbox>{t('ui.useBrandProfileAddress')}</Checkbox>
            </Form.Item>
          )}
          {!canIssue && useProfileAddress ? (
            profileAddress ? (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 16 }}
                title={`${t('ui.shippingAddress')}: ${profileAddress}`}
              />
            ) : (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 16 }}
                title={t('inv.emptyIssueProfileAddressMissing')}
                action={
                  <Button
                    size="small"
                    onClick={() => {
                      setCreateOpen(false);
                      void navigate('/brand-profile#brand-address');
                    }}
                  >
                    {t('ui.updateBrandProfileAddress')}
                  </Button>
                }
              />
            )
          ) : (
            <Form.Item
              name="shippingAddress"
              label={t('ui.shippingAddress')}
              rules={
                canIssue
                  ? []
                  : [
                      {
                        required: true,
                        whitespace: true,
                        message: t('inv.emptyIssueShippingAddressRequired'),
                      },
                    ]
              }
            >
              <Input.TextArea rows={2} maxLength={500} />
            </Form.Item>
          )}
          <Form.Item name="notes" label={t('ui.emptyIssueNotes')}>
            <Input.TextArea rows={2} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={t('ui.issueEmptyBottles')}
        open={issuing !== null}
        onCancel={() => setIssuing(null)}
        destroyOnHidden
        footer={[
          <Button key="cancel" onClick={() => setIssuing(null)}>
            {t('ui.cancel')}
          </Button>,
          ...(boxSealConfirmed
            ? [
                <Button
                  key="submit"
                  type="primary"
                  loading={issueMut.isPending || addPackingPhoto.isPending}
                  onClick={() => void handleIssue()}
                >
                  {t('ui.confirmSendEmptyBottles')}
                </Button>,
              ]
            : []),
        ]}
      >
        {issuing?.plannedVolumeMl != null && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title={t('ui.warehouseSuggestedIssueHint', {
              volume: issuing.plannedVolumeMl,
              count: issuing.suggestedQuantity ?? issuing.requestedQuantity,
              max: SPEC_CONSTRAINTS.PLATFORM_BOTTLE_MAX_ML,
            })}
          />
        )}
        {issuing?.boxSealCode && (
          <div
            style={{
              border: '1px dashed #999',
              borderRadius: 8,
              padding: '12px 16px',
              marginBottom: 16,
              textAlign: 'center',
            }}
          >
            <BoxSealSheet
              printRef={issuingPrint.ref}
              seal={{
                code: issuing.boxSealCode,
                issueId: issuing.id,
                brandName: issuing.brandName ?? '',
                shippingAddress: issuing.shippingAddress,
                quantity: issuedQtyInput ?? issuing.suggestedQuantity ?? issuing.requestedQuantity,
                plannedVolumeMl: issuing.plannedVolumeMl,
              }}
            />
            <div style={{ marginTop: 10 }}>
              <Button
                type="primary"
                icon={<PrinterOutlined />}
                onClick={() => {
                  setBoxSealPrinted(true);
                  issuingPrint.print();
                }}
              >
                {t('ui.printBoxSeal')}
              </Button>
            </div>
            <div style={{ marginTop: 10, textAlign: 'left' }}>
              <Checkbox
                checked={boxSealConfirmed}
                disabled={!boxSealPrinted}
                onChange={(e) => setBoxSealConfirmed(e.target.checked)}
              >
                {t('ui.confirmBoxSealApplied')}
              </Checkbox>
            </div>
          </div>
        )}
        <Form form={issueForm} layout="vertical" initialValues={{ photos: [] }}>
          <Form.Item
            name="issuedQuantity"
            label={t('ui.issuedQuantity')}
            extra={
              issuing
                ? t('ui.issuedQuantityMinHint', { min: minIssueQuantity(issuing) })
                : undefined
            }
            rules={[
              { required: true, message: t('validation.required') },
              {
                // ADR-0065 mục 3: không xuất ít hơn số chai thương hiệu yêu cầu; máy chủ kiểm lại.
                validator: (_, value: number | null | undefined) =>
                  issuing && typeof value === 'number' && value < minIssueQuantity(issuing)
                    ? Promise.reject(
                        new Error(
                          t('inv.emptyIssueQuantityBelowRequested', {
                            min: minIssueQuantity(issuing),
                          }),
                        ),
                      )
                    : Promise.resolve(),
              },
            ]}
          >
            <InputNumber
              min={issuing ? minIssueQuantity(issuing) : 1}
              precision={0}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item
            name="photos"
            label={t('ui.emptyIssuePackingPhotos')}
            valuePropName="fileList"
            rules={[
              {
                required: true,
                type: 'array',
                min: 1,
                message: t('ui.emptyIssuePackingPhotoRequired'),
              },
            ]}
          >
            <PhotoPicker testId="empty-issue-packing-photos" />
          </Form.Item>
          <Form.Item name="notes" label={t('ui.emptyIssueNotes')}>
            <Input.TextArea rows={2} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={t('ui.emptyIssuePackingPhotos')}
        open={viewingPhotos !== null}
        onCancel={() => setViewingPhotos(null)}
        footer={null}
      >
        <Image.PreviewGroup>
          <Space wrap size="middle">
            {(viewingPhotos ?? []).map((url) => (
              <Image key={url} src={url} width={140} height={140} style={{ objectFit: 'cover' }} />
            ))}
          </Space>
        </Image.PreviewGroup>
      </Modal>

      <Modal
        title={t('ui.unboxingEvidence')}
        open={viewingUnboxing !== null}
        onCancel={() => setViewingUnboxing(null)}
        footer={null}
        width={600}
      >
        <ShipmentEvidenceGallery evidence={viewingUnboxing ?? []} />
      </Modal>

      <Modal
        title={t('ui.boxSealCode')}
        open={boxSealIssue !== null}
        onCancel={() => setBoxSealIssue(null)}
        width={640}
        footer={[
          <Button key="close" onClick={() => setBoxSealIssue(null)}>
            {t('ui.close')}
          </Button>,
          <Button
            key="print"
            type="primary"
            icon={<PrinterOutlined />}
            onClick={boxSealPrint.print}
          >
            {t('ui.printBoxSeal')}
          </Button>,
        ]}
      >
        {boxSealIssue?.boxSealCode && (
          <BoxSealSheet
            printRef={boxSealPrint.ref}
            seal={{
              code: boxSealIssue.boxSealCode,
              issueId: boxSealIssue.id,
              issuedAt: boxSealIssue.issuedAt,
              brandName: boxSealIssue.brandName ?? '',
              shippingAddress: boxSealIssue.shippingAddress,
              quantity: boxSealIssue.issuedQuantity ?? boxSealIssue.requestedQuantity,
              plannedVolumeMl: boxSealIssue.plannedVolumeMl,
            }}
          />
        )}
      </Modal>

      <Modal
        title={t('ui.printSealsAndGuide')}
        open={guideIssue !== null}
        onCancel={() => setGuideIssue(null)}
        width={720}
        footer={[
          <Button key="close" onClick={() => setGuideIssue(null)}>
            {t('ui.close')}
          </Button>,
          <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={guidePrint.print}>
            {t('ui.printSealLabels')}
          </Button>,
        ]}
      >
        {guideIssue && (
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <DecantGuideIllustrations />
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
                {t('ui.sealCodesColumn')} ({guideIssue.sealCodes?.length ?? 0})
              </Typography.Text>
              <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
                {t('ui.sealSheetHint')}
              </Typography.Paragraph>
              <BottleSealSheet
                printRef={guidePrint.ref}
                seals={(guideIssue.sealCodes ?? []).map((code, idx, all) => ({
                  code,
                  no: idx + 1,
                  total: all.length,
                  brandName: guideIssue.brandName ?? '',
                  issueId: guideIssue.id,
                  receivedAt: guideIssue.receivedAt,
                }))}
              />
            </div>
          </Space>
        )}
      </Modal>

      <Modal
        title={t('ui.confirmEmptyReceipt')}
        open={confirming !== null}
        onOk={handleConfirm}
        confirmLoading={confirmMut.isPending || unboxingBusy}
        okButtonProps={{ disabled: unboxingBusy }}
        onCancel={() => setConfirming(null)}
        destroyOnHidden
      >
        {confirming && (
          <Typography.Paragraph type="secondary">
            {t('ui.issuedQuantity')}: {confirming.issuedQuantity ?? confirming.requestedQuantity}
            {confirming.boxSealCode ? ` · ${t('ui.boxSealCode')}: ${confirming.boxSealCode}` : ''}
          </Typography.Paragraph>
        )}
        <Form form={confirmForm} layout="vertical">
          <Form.Item
            name="receivedQuantity"
            label={t('ui.receivedQuantity')}
            rules={[{ required: true, message: t('validation.required') }]}
          >
            <InputNumber min={0} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label={t('ui.unboxingEvidence')}
            required
            extra={t('ui.unboxingEvidenceHelp', {
              max: SPEC_CONSTRAINTS.SHIPMENT_EVIDENCE_MAX_FILES,
            })}
          >
            <Space orientation="vertical" size="small" style={{ width: '100%' }}>
              <ShipmentEvidenceGallery
                evidence={confirming?.unboxingEvidence ?? []}
                onRemove={(evId) => void handleRemoveUnboxing(evId)}
              />
              {(confirming?.unboxingEvidence?.length ?? 0) <
                SPEC_CONSTRAINTS.SHIPMENT_EVIDENCE_MAX_FILES && (
                <Upload
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  showUploadList={false}
                  disabled={unboxingBusy}
                  beforeUpload={(file) => {
                    void handleUploadUnboxing(file);
                    return false;
                  }}
                >
                  <Button icon={<PlusOutlined />} loading={unboxingBusy}>
                    {t('ui.shipmentPhotoAdd')}
                  </Button>
                </Upload>
              )}
            </Space>
          </Form.Item>
          <Form.Item
            name="discrepancyNotes"
            label={t('ui.discrepancyNotes')}
            rules={[
              ({ getFieldValue }) => ({
                validator(_, val: string | undefined) {
                  const issued = confirming?.issuedQuantity ?? confirming?.requestedQuantity ?? 0;
                  const rec = getFieldValue('receivedQuantity') as number | undefined;
                  if (typeof rec === 'number' && rec !== issued && !val?.trim()) {
                    return Promise.reject(new Error(t('inv.emptyIssueDiscrepancyNotesRequired')));
                  }
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <Input.TextArea
              rows={2}
              maxLength={2000}
              placeholder={
                typeof receivedQty === 'number' &&
                confirming &&
                receivedQty !== (confirming.issuedQuantity ?? confirming.requestedQuantity)
                  ? t('inv.emptyIssueDiscrepancyNotesRequired')
                  : undefined
              }
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
