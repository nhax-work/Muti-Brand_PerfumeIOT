import { ReloadOutlined, SendOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Form,
  Input,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { useAuth } from '@/shared/auth';
import { useBrandHasRentedSlot } from '@/shared/brand-rental-gate';
import { RentSlotRequiredCard } from '@/shared/RentSlotRequiredCard';
import { codeLabel } from '@/shared/codes';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { RowActions, StatusChips } from '@/shared/table';
import { Page, PageCard, PageHead } from '@/shared/ui';
import {
  type BottleReturn,
  type BottleReturnHandover,
  useBottleReturn,
  useBottleReturns,
  useHandOverBottleReturn,
} from './api';
import { ReturnShipmentSection } from './ReturnShipmentSection';
import { ReturnPreparation } from './ReturnPreparation';

export default function BottleReturnsPage() {
  const { user } = useAuth();
  const isBrand = user?.brandId != null;
  const rentalGate = useBrandHasRentedSlot(isBrand);
  const canHandover =
    user?.roles.some((role) => role === 'PLATFORM_SUPER_ADMIN' || role === 'INVENTORY_STAFF') ??
    false;
  const { t } = useI18n();

  // Filters
  const [openOnly, setOpenOnly] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Queries
  const {
    data: returnsData,
    isLoading,
    refetch,
  } = useBottleReturns({
    page,
    pageSize,
    open: openOnly ? true : undefined,
  });

  // State
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [isDetailDrawerOpen, setIsDetailDrawerOpen] = useState(false);
  const [isHandoverModalOpen, setIsHandoverModalOpen] = useState(false);
  const [handoverTarget, setHandoverTarget] = useState<BottleReturn | null>(null);

  // Forms
  const [handoverForm] = Form.useForm();

  // Mutations
  const handoverMutation = useHandOverBottleReturn();

  // Detail query
  const { data: detailData, isLoading: isDetailLoading } = useBottleReturn(
    selectedReturnId ?? undefined,
  );

  const handleOpenDetail = (record: BottleReturn) => {
    setSelectedReturnId(record.id);
    setIsDetailDrawerOpen(true);
  };

  const handleOpenHandover = (record: BottleReturn) => {
    setHandoverTarget(record);
    handoverForm.resetFields();
    handoverForm.setFieldsValue({
      recipientName: record.recipientName ?? '',
      trackingNumber: record.trackingNumber ?? '',
    });
    setIsHandoverModalOpen(true);
  };

  const handleHandoverSubmit = async (values: {
    recipientName: string;
    trackingNumber?: string;
  }) => {
    if (!handoverTarget) return;
    try {
      const payload: BottleReturnHandover = {
        recipientName: values.recipientName.trim(),
        trackingNumber: values.trackingNumber?.trim() || undefined,
        handedOverAt: new Date().toISOString(),
      };
      await handoverMutation.mutateAsync({
        id: handoverTarget.id,
        body: payload,
      });
      message.success(t('ui.handoverSuccess'));
      setIsHandoverModalOpen(false);
      handoverForm.resetFields();
      if (selectedReturnId === handoverTarget.id) {
        setIsDetailDrawerOpen(false);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('common.internalError');
      message.error(msg);
    }
  };

  // FR-EXP-29: máy chủ từ chối bàn giao khi thiếu ảnh; báo trước cho kho.
  const missingPackingPhoto =
    handoverTarget?.returnMethod === 'SHIP_TO_BRAND' &&
    handoverTarget.packingPhotoUrls.length === 0;

  const renderStatusTag = (record: BottleReturn) => {
    if (record.handedOverAt) {
      return <Tag color="green">{t('ui.statusHandedOver')}</Tag>;
    }
    if (record.forfeitedAt) {
      return <Tag color="red">{t('ui.statusForfeited')}</Tag>;
    }
    const isOverdue = dayjs(record.pickupDeadline).isBefore(dayjs());
    return (
      <Tag color={isOverdue ? 'error' : 'processing'}>
        {t('ui.statusWaitingPickup')}
        {isOverdue ? t('ui.returnOverdueSuffix') : ''}
      </Tag>
    );
  };

  const columns: ColumnsType<BottleReturn> = [
    {
      title: t('ui.returnTicketId'),
      dataIndex: 'id',
      key: 'id',
      width: 120,
      render: (id: string) => (
        <Typography.Text strong className="text-nowrap">
          {id.slice(0, 8).toUpperCase()}
        </Typography.Text>
      ),
    },
    {
      title: t('ui.returnMethod'),
      dataIndex: 'returnMethod',
      key: 'returnMethod',
      width: 140,
      render: (m: string) => (
        <Tag color={m === 'SHIP_TO_BRAND' ? 'blue' : 'orange'}>
          {m === 'SHIP_TO_BRAND' ? t('ui.returnMethodShip') : t('ui.returnMethodPickup')}
        </Tag>
      ),
    },
    {
      title: t('ui.bottleCount'),
      key: 'bottleCount',
      width: 90,
      align: 'center',
      render: (_, record) => record.bottles.length,
    },
    {
      title: t('ui.readyAt'),
      dataIndex: 'readyAt',
      key: 'readyAt',
      width: 150,
      render: (val: string) => formatDateTime(val),
    },
    {
      title: t('ui.pickupDeadline'),
      dataIndex: 'pickupDeadline',
      key: 'pickupDeadline',
      width: 150,
      render: (val: string) => {
        const isNear = dayjs(val).diff(dayjs(), 'day') <= 3;
        return (
          <Typography.Text type={isNear ? 'danger' : undefined}>
            {formatDateTime(val)}
          </Typography.Text>
        );
      },
    },
    {
      title: t('ui.returnStatus'),
      key: 'status',
      width: 140,
      render: (_, record) => (
        <Space direction="vertical" size={4}>
          {renderStatusTag(record)}
          {record.hasPendingDamageReport && (
            <Tag color="orange">{t('ui.returnHasPendingDamage')}</Tag>
          )}
        </Space>
      ),
    },
    {
      title: t('ui.actions'),
      key: 'action',
      fixed: 'right',
      width: 120,
      render: (_, record) => {
        const isClosed = Boolean(record.handedOverAt || record.forfeitedAt);
        return (
          <RowActions
            primary={{
              key: 'view',
              label: t('ui.details'),
              onClick: () => handleOpenDetail(record),
            }}
            actions={[
              {
                key: 'handover',
                label: t('ui.handoverReturn'),
                icon: <SendOutlined />,
                visible: !isClosed && canHandover,
                onClick: () => handleOpenHandover(record),
              },
            ]}
          />
        );
      },
    },
  ];

  return (
    <Page>
      <PageHead
        title={t('ui.bottleReturnsTitle')}
        extra={
          <Button icon={<ReloadOutlined />} onClick={() => void refetch()}>
            {t('ui.refresh')}
          </Button>
        }
      />
      {canHandover && <ReturnPreparation />}
      {rentalGate.needsSlot && !isLoading && (returnsData?.meta.total ?? 0) === 0 ? (
        <RentSlotRequiredCard />
      ) : (
        <PageCard
          lead={t('ui.bottleReturnsSubtitle')}
          filters={
            <StatusChips<'open'>
              value={openOnly ? 'open' : undefined}
              onChange={(v) => {
                setOpenOnly(v === 'open');
                setPage(1);
              }}
              options={[{ value: 'open', label: t('ui.openReturnsOnly') }]}
            />
          }
        >
          <Table
            rowKey="id"
            columns={columns}
            dataSource={returnsData?.items ?? []}
            loading={isLoading}
            pagination={{
              current: page,
              pageSize,
              total: returnsData?.meta.total ?? 0,
              showSizeChanger: true,
              onChange: (p, ps) => {
                setPage(p);
                setPageSize(ps);
              },
            }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: t('ui.bottleReturnsEmpty') }}
          />
        </PageCard>
      )}

      {/* Detail Drawer */}
      <Drawer
        title={t('ui.details')}
        width={620}
        open={isDetailDrawerOpen}
        onClose={() => setIsDetailDrawerOpen(false)}
      >
        {isDetailLoading || !detailData ? (
          <Typography.Text>{t('ui.loading')}</Typography.Text>
        ) : (
          <div>
            <Descriptions bordered size="small" column={1} style={{ marginBottom: 20 }}>
              <Descriptions.Item label={t('ui.returnTicketIdFull')}>
                <Typography.Text copyable>{detailData.id}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.slotRentalId')}>
                <Typography.Text copyable>{detailData.slotRentalId}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.returnBrandId')}>
                <Typography.Text copyable>{detailData.brandId}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.returnMethod')}>
                <Tag color={detailData.returnMethod === 'SHIP_TO_BRAND' ? 'blue' : 'orange'}>
                  {detailData.returnMethod === 'SHIP_TO_BRAND'
                    ? t('ui.returnMethodShipLong')
                    : t('ui.returnMethodPickupLong')}
                </Tag>
              </Descriptions.Item>
              {detailData.shippingAddress && (
                <Descriptions.Item label={t('ui.shippingAddress')}>
                  {detailData.shippingAddress}
                </Descriptions.Item>
              )}
              <Descriptions.Item label={t('ui.readyAt')}>
                {formatDateTime(detailData.readyAt)}
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.pickupDeadline')}>
                <Typography.Text
                  type={dayjs(detailData.pickupDeadline).isBefore(dayjs()) ? 'danger' : undefined}
                >
                  {formatDateTime(detailData.pickupDeadline)}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label={t('ui.returnStatus')}>
                {renderStatusTag(detailData)}
              </Descriptions.Item>
              {detailData.handedOverAt && (
                <>
                  <Descriptions.Item label={t('ui.handedOverAt')}>
                    {formatDateTime(detailData.handedOverAt)}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.recipientName')}>
                    {detailData.recipientName ?? '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.trackingNumber')}>
                    {detailData.trackingNumber ?? '-'}
                  </Descriptions.Item>
                </>
              )}
              {detailData.forfeitedAt && (
                <Descriptions.Item label={t('ui.forfeitedAt')}>
                  {formatDateTime(detailData.forfeitedAt)}
                </Descriptions.Item>
              )}
            </Descriptions>

            <Typography.Title level={5} style={{ marginTop: 24, marginBottom: 12 }}>
              {t('ui.bottlesToReturn')} ({detailData.bottles.length})
            </Typography.Title>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={detailData.bottles}
              columns={[
                {
                  title: t('ui.returnBottleIdentifier'),
                  dataIndex: 'identifier',
                  key: 'identifier',
                },
                {
                  title: t('ui.returnBottleRemainingMl'),
                  dataIndex: 'currentEstimatedMl',
                  key: 'currentEstimatedMl',
                },
                {
                  title: t('ui.returnBottleStatus'),
                  dataIndex: 'status',
                  key: 'status',
                  render: (s: string) => (
                    <Tag color={s === 'DAMAGED' ? 'red' : 'cyan'}>
                      {codeLabel(t, 'bottleStatus', s)}
                    </Tag>
                  ),
                },
              ]}
            />

            <ReturnShipmentSection key={detailData.id} bottleReturn={detailData} />

            {!detailData.handedOverAt && !detailData.forfeitedAt && (
              <div style={{ marginTop: 24, textAlign: 'right' }}>
                <RequireRole allow={['PLATFORM_SUPER_ADMIN', 'INVENTORY_STAFF']} fallback={null}>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    onClick={() => handleOpenHandover(detailData)}
                  >
                    {t('ui.handoverReturn')}
                  </Button>
                </RequireRole>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Handover Modal */}
      <Modal
        title={t('ui.handoverReturnTitle')}
        open={isHandoverModalOpen}
        onCancel={() => setIsHandoverModalOpen(false)}
        footer={null}
        destroyOnClose
      >
        <Form
          form={handoverForm}
          layout="vertical"
          onFinish={(values) => void handleHandoverSubmit(values)}
        >
          {missingPackingPhoto && (
            <Alert
              message={t('ui.packingPhotosRequired')}
              type="error"
              showIcon
              style={{ marginBottom: 16 }}
            />
          )}
          {handoverTarget?.returnMethod === 'SHIP_TO_BRAND' && (
            <Alert
              message={t('ui.returnTrackingRequiredTitle')}
              description={t('ui.returnTrackingRequiredDesc')}
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
            />
          )}

          <Form.Item
            name="recipientName"
            label={t('ui.recipientName')}
            rules={[{ required: true, message: t('ui.returnRecipientRequired') }]}
          >
            <Input placeholder={t('ui.returnRecipientPlaceholder')} />
          </Form.Item>

          <Form.Item
            name="trackingNumber"
            label={t('ui.trackingNumber')}
            rules={[
              {
                required: handoverTarget?.returnMethod === 'SHIP_TO_BRAND',
                message: t('ui.returnTrackingRequired'),
              },
            ]}
          >
            <Input placeholder={t('ui.returnTrackingPlaceholder')} />
          </Form.Item>

          <div style={{ textAlign: 'right', marginTop: 16 }}>
            <Space>
              <Button onClick={() => setIsHandoverModalOpen(false)}>{t('ui.cancel')}</Button>
              <Button
                type="primary"
                htmlType="submit"
                loading={handoverMutation.isPending}
                disabled={missingPackingPhoto}
              >
                {t('ui.handoverReturn')}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>
    </Page>
  );
}
