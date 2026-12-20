import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  Alert,
  Button,
  DatePicker,
  Descriptions,
  Divider,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ArrowLeftOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  ReloadOutlined,
  SettingOutlined,
  StopOutlined,
  SwapOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { RequireRole } from '@/app/guards/RequireRole';
import { useMyBrand } from '@/routes/brand-profile/api';
import { BRAND_ADDRESS_ANCHOR } from '@/routes/brand-profile/contact';
import { useRentalPackages, useStoragePlans } from '@/routes/pricing/api';
import { errorMessage } from '@/shared/api';
import { RelocationBanner } from '@/routes/rental-relocations/RelocationBanner';
import { formatDate, formatDateTime, formatVnd } from '@/shared/format';
import { CONFIGURE_PARAM, PRODUCT_PARAM } from '@/shared/return-to';
import { useAuth } from '@/shared/auth';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { Page, PageCard, PageHead } from '@/shared/ui';
import {
  useAvailableSlots,
  useBrandProducts,
  useCloseSlotRental,
  useLiquidateSlotRental,
  useRentalInvoice,
  useRenewSlotRental,
  useRequestNonRenewal,
  useSetGracePeriod,
  useSlotRental,
  useSwapSlot,
  useWithdrawNonRenewal,
  type BottleReturnMethod,
  type RentalInvoiceStage,
} from './api';
import { BottleEventsCard } from '@/shared/bottle-events';
import { ProductPeriodsCard } from './ProductPeriodsCard';
import { SlotSetupModal } from './SlotSetupModal';

const { Title, Text, Paragraph } = Typography;

const STAGE_TAGS: Record<RentalInvoiceStage, { color: string; labelKey: string }> = {
  AWAITING_PAYMENT: { color: 'gold', labelKey: 'ui.stageAwaitingPayment' },
  AWAITING_STOCK: { color: 'blue', labelKey: 'ui.stageAwaitingStock' },
  ACTIVE: { color: 'green', labelKey: 'ui.stageActive' },
  EXPIRING: { color: 'gold', labelKey: 'ui.stageExpiring' },
  GRACE: { color: 'orange', labelKey: 'ui.stageGrace' },
  LIQUIDATED: { color: 'purple', labelKey: 'ui.stageLiquidated' },
  ENDED: { color: 'default', labelKey: 'ui.stageEnded' },
  CANCELLED: { color: 'default', labelKey: 'ui.stageCancelled' },
};

export default function RentalDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const navigate = useNavigate();

  const { data: invoice, isLoading, error, refetch } = useRentalInvoice(id);
  const { user } = useAuth();
  const isSuperAdmin = user?.roles.includes('PLATFORM_SUPER_ADMIN') ?? false;
  const isBrandAdmin = user?.roles.includes('BRAND_ADMIN') ?? false;

  const { data: rental, refetch: refetchRental } = useSlotRental(id);
  const { data: productsData } = useBrandProducts();
  // Địa chỉ nhận hàng chỉ có ở hồ sơ của Brand Admin; Super Admin không có /brands/me.
  const { data: brand } = useMyBrand(isBrandAdmin);
  const { data: packages = [] } = useRentalPackages();
  const { data: plans = [] } = useStoragePlans();
  const swapSlot = useSwapSlot();
  const requestNonRenewal = useRequestNonRenewal();
  const withdrawNonRenewal = useWithdrawNonRenewal();
  const renewRental = useRenewSlotRental();
  const setGracePeriod = useSetGracePeriod();
  const liquidateRental = useLiquidateSlotRental();
  const closeRental = useCloseSlotRental();

  // `?configure=<id>&product=<sản phẩm>`: quay về từ trang tạo sản phẩm hay khai báo gửi hàng.
  const [searchParams, setSearchParams] = useSearchParams();
  const [isSetupModalOpen, setIsSetupModalOpen] = useState(
    () => searchParams.get(CONFIGURE_PARAM) === id,
  );
  const [returnedProductId] = useState(() => searchParams.get(PRODUCT_PARAM) ?? undefined);
  useEffect(() => {
    if (searchParams.has(CONFIGURE_PARAM)) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);
  const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
  const [isNonRenewalModalOpen, setIsNonRenewalModalOpen] = useState(false);
  const [returnMethod, setReturnMethod] = useState<BottleReturnMethod>('WAREHOUSE_PICKUP');
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [selectedTargetSlotId, setSelectedTargetSlotId] = useState<string | undefined>(undefined);

  const [isRenewModalOpen, setIsRenewModalOpen] = useState(false);
  const [selectedRenewalPackageId, setSelectedRenewalPackageId] = useState<string | undefined>(
    undefined,
  );
  const [selectedRenewalPlanId, setSelectedRenewalPlanId] = useState<string | undefined>(undefined);

  const [isGracePeriodModalOpen, setIsGracePeriodModalOpen] = useState(false);
  const [graceEndsAtInput, setGraceEndsAtInput] = useState<string>('');

  const [isLiquidateModalOpen, setIsLiquidateModalOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState<string>('');

  const [currentTimestamp] = useState(() => Date.now());

  const { data: availableSlotsData, isLoading: isAvailableSlotsLoading } = useAvailableSlots({
    machineId: invoice?.machineId,
    pageSize: 100,
  });

  if (isLoading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div style={{ maxWidth: 800, margin: '0 auto' }}>
        <Alert
          type="error"
          message={error ? errorMessage(error, t) : t('common.notFound')}
          showIcon
        />
        <Button
          icon={<ArrowLeftOutlined />}
          style={{ marginTop: 16 }}
          onClick={() => void navigate('/rentals')}
        >
          {t('ui.back')}
        </Button>
      </div>
    );
  }

  const products = productsData?.items ?? [];
  const isPaid = Boolean(invoice.paidAt);
  const stageConfig = STAGE_TAGS[invoice.stage] || { color: 'default', labelKey: invoice.stage };

  const swapWindowHours = SPEC_CONSTRAINTS.SLOT_SWAP_WINDOW_HOURS;
  const isAwaitingStock = invoice.stage === 'AWAITING_STOCK' || rental?.status === 'DRAFT';
  const hasNotSwapped = !rental?.swappedFromSlotId;
  const withinSwapWindow = Boolean(
    invoice.paidAt &&
    currentTimestamp - new Date(invoice.paidAt).getTime() <= swapWindowHours * 3600 * 1000,
  );
  // Đổi slot, báo/rút không gia hạn là quyết định của thương hiệu (bảng 3.1.3) — Super Admin chỉ xem.
  const canSwap = isBrandAdmin && isPaid && isAwaitingStock && hasNotSwapped && withinSwapWindow;

  const isRentalActiveOrExpiring = ['ACTIVE', 'EXPIRING'].includes(rental?.status ?? invoice.stage);
  const isBeforeEndsAt = invoice.endsAt
    ? new Date(invoice.endsAt).getTime() > currentTimestamp
    : true;
  const canRequestNonRenewal =
    isBrandAdmin &&
    isPaid &&
    isRentalActiveOrExpiring &&
    isBeforeEndsAt &&
    !rental?.nonRenewalRequestedAt;
  const canWithdrawNonRenewal =
    isBrandAdmin &&
    isPaid &&
    isRentalActiveOrExpiring &&
    isBeforeEndsAt &&
    Boolean(rental?.nonRenewalRequestedAt);

  const brandContact = (brand?.contactInfo ?? {}) as Record<string, unknown>;
  const brandAddress =
    typeof brandContact['address'] === 'string' ? brandContact['address'] : undefined;
  const brandPhone = typeof brandContact['phone'] === 'string' ? brandContact['phone'] : undefined;
  const brandEmail = typeof brandContact['email'] === 'string' ? brandContact['email'] : undefined;

  const candidateSlots = (availableSlotsData?.items ?? []).filter(
    (s) =>
      s.slotId !== invoice.slotId &&
      Number(s.monthlyRentPrice) === Number(invoice.monthlyRentPrice),
  );

  const handleSwapSlotSubmit = async () => {
    if (!id || !selectedTargetSlotId) return;
    try {
      await swapSlot.mutateAsync({ rentalId: id, targetSlotId: selectedTargetSlotId });
      message.success(t('ui.swapSlotSuccess'));
      setIsSwapModalOpen(false);
      setSelectedTargetSlotId(undefined);
      void refetch();
      void refetchRental();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handleNonRenewalSubmit = async () => {
    if (!id) return;
    try {
      await requestNonRenewal.mutateAsync({ rentalId: id, returnMethod });
      message.success(t('ui.nonRenewalSuccess'));
      setIsNonRenewalModalOpen(false);
      void refetch();
      void refetchRental();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handleWithdrawNonRenewalSubmit = async () => {
    if (!id) return;
    try {
      await withdrawNonRenewal.mutateAsync(id);
      message.success(t('ui.withdrawNonRenewalSuccess'));
      setIsWithdrawModalOpen(false);
      void refetch();
      void refetchRental();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const canRenew = isBrandAdmin && ['EXPIRING', 'GRACE'].includes(rental?.status ?? invoice.stage);
  // Cấu hình sản phẩm và giá là việc của thương hiệu khi hóa đơn còn giữ slot (FR-SLT-27, FR-SLT-08).
  const canConfigure =
    isBrandAdmin &&
    Boolean(rental) &&
    ['AWAITING_STOCK', 'ACTIVE', 'EXPIRING', 'GRACE'].includes(invoice.stage);
  const assignedProductName = rental?.fragranceProductId
    ? products.find((p) => p.id === rental.fragranceProductId)?.name
    : undefined;
  const canEditGracePeriod = isSuperAdmin && (rental?.status ?? invoice.stage) === 'GRACE';
  const canLiquidate = isSuperAdmin && (rental?.status ?? invoice.stage) === 'GRACE';
  const canCloseRental = isSuperAdmin && (rental?.status ?? invoice.stage) === 'LIQUIDATED';

  const handleRenewSubmit = async () => {
    if (!id || !selectedRenewalPackageId || !selectedRenewalPlanId) return;
    try {
      const checkout = await renewRental.mutateAsync({
        rentalId: id,
        rentalPackageId: selectedRenewalPackageId,
        storagePlanId: selectedRenewalPlanId,
      });
      message.success(t('ui.renewSuccess'));
      setIsRenewModalOpen(false);
      void navigate(`/rentals/checkouts/${checkout.id}`);
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handleSetGracePeriodSubmit = async () => {
    if (!id || !graceEndsAtInput) return;
    try {
      await setGracePeriod.mutateAsync({
        rentalId: id,
        graceEndsAt: new Date(graceEndsAtInput).toISOString(),
      });
      message.success(t('ui.gracePeriodUpdated'));
      setIsGracePeriodModalOpen(false);
      void refetch();
      void refetchRental();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handleLiquidateSubmit = async () => {
    if (!id || !reauthPassword) return;
    try {
      await liquidateRental.mutateAsync({
        rentalId: id,
        password: reauthPassword,
      });
      message.success(t('ui.liquidateSuccess'));
      setIsLiquidateModalOpen(false);
      setReauthPassword('');
      void refetch();
      void refetchRental();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handleCloseRentalSubmit = async () => {
    if (!id) return;
    try {
      await closeRental.mutateAsync(id);
      message.success(t('ui.closeRentalSuccess'));
      void refetch();
      void refetchRental();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  return (
    <RequireRole allow={['BRAND_ADMIN', 'PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead
          onBack={() => void navigate('/rentals')}
          title={t('ui.invoiceDetailTitle', { number: invoice.invoiceNumber || t('ui.unpaid') })}
          meta={
            <>
              <Tag color={stageConfig.color}>{t(stageConfig.labelKey as never)}</Tag>
              {rental?.nonRenewalRequestedAt && <Tag color="orange">{t('ui.nonRenewingTag')}</Tag>}
            </>
          }
        />

        <RelocationBanner rentalId={invoice.rentalId} />

        {rental?.swappedFromSlotId && (
          <Alert
            type="info"
            message={t('ui.swappedFromNotice', {
              time: rental.swappedAt ? formatDateTime(rental.swappedAt) : '',
            })}
            showIcon
          />
        )}

        {rental?.nonRenewalRequestedAt && isRentalActiveOrExpiring && isBeforeEndsAt && (
          <Alert
            type="warning"
            showIcon
            message={t('ui.nonRenewalActiveTitle')}
            description={
              <div>
                <div>
                  {t('ui.nonRenewalActiveDesc', {
                    date: formatDateTime(rental.nonRenewalRequestedAt),
                    method:
                      rental.returnMethod === 'WAREHOUSE_PICKUP'
                        ? t('ui.warehousePickup')
                        : t('ui.shipToBrand'),
                  })}
                </div>
                {rental.returnMethod === 'SHIP_TO_BRAND' && (
                  <div style={{ marginTop: 4 }}>
                    <Text strong>{t('ui.returnAddress')}: </Text>
                    <Text>{brandAddress || t('ui.noAddressConfigured')}</Text>
                  </div>
                )}
              </div>
            }
            action={
              canWithdrawNonRenewal && (
                <Button size="small" onClick={() => setIsWithdrawModalOpen(true)}>
                  {t('ui.withdrawNonRenewal')}
                </Button>
              )
            }
          />
        )}

        <PageCard
          padded
          lead={t('ui.rentalDetailLead')}
          actions={
            isPaid && (
              <>
                {canSwap && (
                  <Button
                    icon={<SwapOutlined />}
                    onClick={() => {
                      setSelectedTargetSlotId(undefined);
                      setIsSwapModalOpen(true);
                    }}
                  >
                    {t('ui.swapSlot')}
                  </Button>
                )}
                {canConfigure && (
                  <Button
                    type={canRenew ? 'default' : 'primary'}
                    icon={<SettingOutlined />}
                    onClick={() => setIsSetupModalOpen(true)}
                  >
                    {t('ui.configSlot')}
                  </Button>
                )}
                {canRequestNonRenewal && (
                  <Button
                    danger
                    icon={<StopOutlined />}
                    onClick={() => {
                      setReturnMethod('WAREHOUSE_PICKUP');
                      setIsNonRenewalModalOpen(true);
                    }}
                  >
                    {t('ui.nonRenewal')}
                  </Button>
                )}
                {canWithdrawNonRenewal && (
                  <Button icon={<UndoOutlined />} onClick={() => setIsWithdrawModalOpen(true)}>
                    {t('ui.withdrawNonRenewal')}
                  </Button>
                )}
                {canRenew && (
                  <Button
                    type="primary"
                    icon={<ReloadOutlined />}
                    onClick={() => {
                      setSelectedRenewalPackageId(undefined);
                      setSelectedRenewalPlanId(undefined);
                      setIsRenewModalOpen(true);
                    }}
                  >
                    {t('ui.renew')}
                  </Button>
                )}
                {canEditGracePeriod && (
                  <Button
                    icon={<CalendarOutlined />}
                    onClick={() => {
                      setGraceEndsAtInput('');
                      setIsGracePeriodModalOpen(true);
                    }}
                  >
                    {t('ui.editGracePeriod')}
                  </Button>
                )}
                {canLiquidate && (
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => {
                      setReauthPassword('');
                      setIsLiquidateModalOpen(true);
                    }}
                  >
                    {t('ui.liquidate')}
                  </Button>
                )}
                {canCloseRental && (
                  <Popconfirm
                    title={t('ui.closeRental')}
                    description={t('ui.closeRentalConfirmText')}
                    onConfirm={handleCloseRentalSubmit}
                    okText={t('ui.confirm')}
                    cancelText={t('ui.cancel')}
                  >
                    <Button type="primary" icon={<CheckCircleOutlined />}>
                      {t('ui.closeRental')}
                    </Button>
                  </Popconfirm>
                )}
              </>
            )
          }
        >
          <Descriptions bordered size="small" column={{ xs: 1, sm: 2, md: 3 }}>
            <Descriptions.Item label={t('ui.location')}>{invoice.locationName}</Descriptions.Item>
            <Descriptions.Item label={t('ui.machineInfo')}>
              {invoice.machineDisplayName || invoice.machineId}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.machineCode')}>
              {invoice.machineSerial ? (
                <Text strong copyable>
                  {invoice.machineSerial}
                </Text>
              ) : (
                '—'
              )}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.slot')}>#{invoice.slotNumber}</Descriptions.Item>

            <Descriptions.Item label={t('ui.rentalPeriod')}>
              {t('ui.packageWithMonths', {
                name: invoice.rentalPackage.name,
                months: invoice.durationMonths,
              })}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.storagePlanLabel')}>
              {t('ui.storagePlanWithCoverage', {
                name: invoice.storagePlan.name,
                percent: invoice.storagePlan.coveragePercent,
              })}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.validUntil')}>
              {invoice.startsAt && invoice.endsAt ? (
                `${formatDate(invoice.startsAt)} - ${formatDate(invoice.endsAt)}`
              ) : (
                <Text italic type="secondary">
                  {t('ui.validStartsOnStocking')}
                </Text>
              )}
            </Descriptions.Item>
            {rental && (
              <Descriptions.Item label={t('ui.mySlotsProduct')}>
                {assignedProductName ?? '—'}
              </Descriptions.Item>
            )}
            {rental && (
              <Descriptions.Item label={t('ui.pricePerSpray')}>
                {formatVnd(rental.pricePerSpray)}
              </Descriptions.Item>
            )}
            {rental?.graceEndsAt && (
              <Descriptions.Item label={t('ui.graceEndsAt')}>
                <Text type="danger">{formatDateTime(rental.graceEndsAt)}</Text>
              </Descriptions.Item>
            )}
          </Descriptions>
        </PageCard>

        {isPaid && <ProductPeriodsCard rentalId={invoice.rentalId} />}
        {/* ADR-0066 mục 6: thương hiệu thấy mọi lần chai của slot mình bị rút, cắm lại, mở khóa. */}
        {isPaid && (
          <BottleEventsCard
            source={{ kind: 'rental', id: invoice.rentalId }}
            canOperate={user?.permissions?.includes('machine.operate') ?? false}
            isBrand={isBrandAdmin}
            currentUserId={user?.id ?? null}
          />
        )}

        <PageCard padded title={t('ui.financialBreakdown')}>
          <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label={t('ui.rentFee')}>
              {formatVnd(invoice.rentAmount)}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.storageFee')}>
              {formatVnd(invoice.storageAmount)}
            </Descriptions.Item>
            {Number(invoice.graceFeeAmount) > 0 && (
              <Descriptions.Item label={t('ui.graceFee')}>
                {formatVnd(invoice.graceFeeAmount)}
              </Descriptions.Item>
            )}
            <Descriptions.Item label={t('ui.totalFee')}>
              <Text strong>{formatVnd(invoice.totalAmount)}</Text>
            </Descriptions.Item>
          </Descriptions>

          {/* FR-SLT-58: ngày bù do máy ngừng bán */}
          {invoice.extensions.length > 0 && (
            <Alert
              type="success"
              showIcon
              style={{ marginTop: 16 }}
              message={t('ui.rentalExtensions')}
              description={invoice.extensions.map((e) => (
                <div key={e.createdAt}>
                  {t('ui.rentalExtensionLine', {
                    days: e.days,
                    from: formatDateTime(e.outageStartedAt),
                    to: formatDateTime(e.outageEndedAt),
                    endsAt: formatDateTime(e.newEndsAt),
                  })}
                </div>
              ))}
            />
          )}

          {/* FR-EXP-11: phí ân hạn trừ vào kỳ chi trả nên tách khỏi tổng tiền hóa đơn (ADR-0037) */}
          {invoice.graceFeePerDay !== null && invoice.graceFeePerDay !== undefined && (
            <Descriptions bordered size="small" column={1} style={{ marginTop: 16 }}>
              <Descriptions.Item label={t('ui.graceFeePerDay')}>
                {formatVnd(invoice.graceFeePerDay)}
              </Descriptions.Item>
              {invoice.graceFees.days > 0 && (
                <>
                  <Descriptions.Item
                    label={t('ui.graceFeeAccrued', { days: invoice.graceFees.days })}
                  >
                    {formatVnd(invoice.graceFees.accrued)}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.graceFeeDeducted')}>
                    {formatVnd(invoice.graceFees.deducted)}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.graceFeePaidViaRenewal')}>
                    {formatVnd(invoice.graceFees.paidViaRenewal ?? 0)}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('ui.graceFeeOutstanding')}>
                    {formatVnd(invoice.graceFees.outstanding)}
                  </Descriptions.Item>
                </>
              )}
            </Descriptions>
          )}
        </PageCard>

        {rental && isSetupModalOpen && (
          <SlotSetupModal
            open
            rental={rental}
            slotLabel={`${invoice.machineDisplayName ?? ''} · Slot #${invoice.slotNumber}`}
            locationName={invoice.locationName ?? undefined}
            initialProductId={returnedProductId}
            onClose={() => setIsSetupModalOpen(false)}
          />
        )}

        {/* Modal Đổi slot (FR-SLT-55, ADR-0014) */}
        <Modal
          title={t('ui.swapSlotTitle')}
          open={isSwapModalOpen}
          onCancel={() => {
            setIsSwapModalOpen(false);
            setSelectedTargetSlotId(undefined);
          }}
          onOk={handleSwapSlotSubmit}
          confirmLoading={swapSlot.isPending}
          okButtonProps={{ disabled: !selectedTargetSlotId }}
          okText={t('ui.swapSlotConfirm')}
        >
          <Paragraph type="secondary">{t('ui.swapSlotDesc')}</Paragraph>
          <div
            style={{
              marginBottom: 16,
              padding: '8px 12px',
              background: '#fafafa',
              borderRadius: 6,
              border: '1px solid #f0f0f0',
            }}
          >
            <Text strong>{t('ui.currentSlotInfo')}: </Text>
            <Text>
              Slot #{invoice.slotNumber} •{' '}
              {t('ui.listedPricePerMonth', {
                price: formatVnd(invoice.monthlyRentPrice),
              })}
            </Text>
          </div>

          <Title level={5}>{t('ui.selectCandidateSlot')}</Title>
          {isAvailableSlotsLoading ? (
            <div style={{ textAlign: 'center', padding: '24px 0' }}>
              <Spin />
            </div>
          ) : candidateSlots.length === 0 ? (
            <Empty description={t('ui.noCandidateSlots')} />
          ) : (
            <Radio.Group
              value={selectedTargetSlotId}
              onChange={(e) => setSelectedTargetSlotId(e.target.value)}
              style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              {candidateSlots.map((slot) => (
                <Radio
                  key={slot.slotId}
                  value={slot.slotId}
                  style={{
                    padding: '10px 14px',
                    border: '1px solid #d9d9d9',
                    borderRadius: 6,
                    background: selectedTargetSlotId === slot.slotId ? '#e6f4ff' : '#fff',
                  }}
                >
                  <Text strong>Slot #{slot.slotNumber}</Text> • {slot.locationName} (
                  {t('ui.pricePerMonth', {
                    price: formatVnd(slot.monthlyRentPrice),
                  })}
                  )
                </Radio>
              ))}
            </Radio.Group>
          )}
        </Modal>

        {/* Modal Báo không gia hạn (FR-EXP-23, ADR-0014) */}
        <Modal
          title={t('ui.nonRenewalModalTitle')}
          open={isNonRenewalModalOpen}
          onCancel={() => setIsNonRenewalModalOpen(false)}
          onOk={handleNonRenewalSubmit}
          confirmLoading={requestNonRenewal.isPending}
          okText={t('ui.requestNonRenewal')}
          okButtonProps={{ danger: true }}
        >
          <Paragraph type="secondary">{t('ui.nonRenewalModalDesc')}</Paragraph>
          <Divider />
          <Title level={5}>{t('ui.selectReturnMethod')}</Title>
          <Radio.Group
            value={returnMethod}
            onChange={(e) => setReturnMethod(e.target.value)}
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              marginTop: 8,
            }}
          >
            <Radio
              value="WAREHOUSE_PICKUP"
              style={{
                padding: '10px 14px',
                border: '1px solid #d9d9d9',
                borderRadius: 6,
                background: returnMethod === 'WAREHOUSE_PICKUP' ? '#e6f4ff' : '#fff',
              }}
            >
              <Text strong>{t('ui.warehousePickup')}</Text>
            </Radio>
            <Radio
              value="SHIP_TO_BRAND"
              style={{
                padding: '10px 14px',
                border: '1px solid #d9d9d9',
                borderRadius: 6,
                background: returnMethod === 'SHIP_TO_BRAND' ? '#e6f4ff' : '#fff',
              }}
            >
              <Text strong>{t('ui.shipToBrand')}</Text>
            </Radio>
          </Radio.Group>

          {returnMethod === 'SHIP_TO_BRAND' && (
            <div
              style={{
                marginTop: 16,
                padding: '12px 16px',
                background: '#fafafa',
                borderRadius: 6,
                border: '1px solid #f0f0f0',
              }}
            >
              <Text strong>{t('ui.returnAddress')}: </Text>
              {!brandAddress ? (
                <Alert
                  type="warning"
                  showIcon
                  message={t('ui.noAddressConfigured')}
                  style={{ marginTop: 8 }}
                  action={
                    <Button
                      size="small"
                      onClick={() => void navigate(`/brand-profile#${BRAND_ADDRESS_ANCHOR}`)}
                    >
                      {t('ui.updateBrandAddress')}
                    </Button>
                  }
                />
              ) : (
                <Paragraph style={{ margin: '4px 0 0' }}>{brandAddress}</Paragraph>
              )}
              {(brandPhone || brandEmail) && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {[
                    brandPhone && t('ui.phoneValue', { phone: brandPhone }),
                    brandEmail && t('ui.emailValue', { email: brandEmail }),
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </Text>
              )}
            </div>
          )}
        </Modal>

        {/* Modal Rút lại báo không gia hạn (FR-EXP-24, ADR-0014) */}
        <Modal
          title={t('ui.withdrawNonRenewalConfirmTitle')}
          open={isWithdrawModalOpen}
          onCancel={() => setIsWithdrawModalOpen(false)}
          onOk={handleWithdrawNonRenewalSubmit}
          confirmLoading={withdrawNonRenewal.isPending}
          okText={t('ui.withdrawNonRenewal')}
        >
          <Paragraph>{t('ui.withdrawNonRenewalConfirmDesc')}</Paragraph>
        </Modal>

        {/* Modal Gia hạn slot (FR-SLT-12, FR-EXP-12) */}
        <Modal
          title={t('ui.renewModalTitle')}
          open={isRenewModalOpen}
          onCancel={() => setIsRenewModalOpen(false)}
          onOk={handleRenewSubmit}
          confirmLoading={renewRental.isPending}
          okButtonProps={{ disabled: !selectedRenewalPackageId || !selectedRenewalPlanId }}
          okText={t('ui.renew')}
        >
          <Paragraph type="secondary">
            {t('ui.renewIntro', {
              slotNumber: invoice.slotNumber,
              location: invoice.locationName,
            })}
          </Paragraph>
          {Number(invoice.graceFees.outstanding) > 0 && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message={t('ui.graceFeeEstimate', {
                amount: formatVnd(invoice.graceFees.outstanding),
              })}
              description={t('ui.graceFeeEstimateDesc')}
            />
          )}
          <Form layout="vertical">
            <Form.Item label={t('ui.selectPackage')} required>
              <Select
                placeholder={t('ui.selectPackagePlaceholder')}
                value={selectedRenewalPackageId}
                onChange={setSelectedRenewalPackageId}
                options={packages
                  .filter((p) => p.isActive)
                  .map((p) => ({
                    label:
                      p.discountPercent > 0
                        ? t('ui.packageWithMonthsDiscount', {
                            name: p.name,
                            months: p.durationMonths,
                            discount: p.discountPercent,
                          })
                        : t('ui.packageWithMonths', { name: p.name, months: p.durationMonths }),
                    value: p.id,
                  }))}
              />
            </Form.Item>
            <Form.Item label={t('ui.selectStoragePlan')} required>
              <Select
                placeholder={t('ui.selectStoragePlanPlaceholder')}
                value={selectedRenewalPlanId}
                onChange={setSelectedRenewalPlanId}
                options={plans
                  .filter((p) => p.isActive)
                  .map((p) => ({
                    label: t('ui.storagePlanOption', {
                      name: p.name,
                      price: formatVnd(p.monthlyPrice),
                      percent: p.coveragePercent,
                    }),
                    value: p.id,
                  }))}
              />
            </Form.Item>
          </Form>
        </Modal>

        {/* Modal Sửa thời hạn ân hạn (FR-EXP-07) - Super Admin */}
        <Modal
          title={t('ui.editGracePeriod')}
          open={isGracePeriodModalOpen}
          onCancel={() => setIsGracePeriodModalOpen(false)}
          onOk={handleSetGracePeriodSubmit}
          confirmLoading={setGracePeriod.isPending}
          okButtonProps={{ disabled: !graceEndsAtInput }}
          okText={t('ui.save')}
        >
          <Paragraph type="secondary">
            {t('ui.editGracePeriodHint', { slotNumber: invoice.slotNumber })}
          </Paragraph>
          {rental?.graceEndsAt && (
            <div style={{ marginBottom: 16 }}>
              <Text strong>{t('ui.graceEndsAtCurrent')}: </Text>
              <Text>{formatDateTime(rental.graceEndsAt)}</Text>
            </div>
          )}
          <Form layout="vertical">
            <Form.Item label={t('ui.graceEndsAt')} required>
              <DatePicker
                showTime
                style={{ width: '100%' }}
                onChange={(d) => setGraceEndsAtInput(d ? d.toISOString() : '')}
              />
            </Form.Item>
          </Form>
        </Modal>

        {/* Modal Thanh lý hàng tồn (FR-EXP-14, FR-EXP-15) - Super Admin */}
        <Modal
          title={t('ui.liquidateModalTitle')}
          open={isLiquidateModalOpen}
          onCancel={() => {
            setIsLiquidateModalOpen(false);
            setReauthPassword('');
          }}
          onOk={handleLiquidateSubmit}
          confirmLoading={liquidateRental.isPending}
          okText={t('ui.liquidateConfirmText')}
          okButtonProps={{ danger: true, disabled: !reauthPassword }}
        >
          <div style={{ marginTop: 16 }}>
            <Paragraph type="secondary">
              {t('slt.rentalLiquidatedContent', {
                invoiceNumber: invoice.invoiceNumber || invoice.rentalId,
              })}
            </Paragraph>
            <Form layout="vertical">
              <Form.Item label={t('ui.reauthPasswordLabel')} required>
                <Input.Password
                  placeholder={t('ui.reauthPasswordPlaceholder')}
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                />
              </Form.Item>
            </Form>
          </div>
        </Modal>
      </Page>
    </RequireRole>
  );
}
