import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Divider,
  List,
  Modal,
  QRCode,
  Result,
  Row,
  Spin,
  Statistic,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  CreditCardOutlined,
  ExportOutlined,
  FileProtectOutlined,
  FileTextOutlined,
  QrcodeOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { RequireRole } from '@/app/guards/RequireRole';
import { AgreementDocument } from '@/shared/agreement';
import { ApiRequestError, errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import {
  useAcceptCheckoutAnnex,
  useCancelCheckout,
  useCheckout,
  useCheckoutAnnex,
  usePayCheckout,
  useRentalInvoice,
  type RentalPaymentIntent,
} from './api';
import { formatDateTime, formatVnd } from '@/shared/format';
import { Page, PageHead } from '@/shared/ui';

const { Title, Text, Paragraph } = Typography;

/**
 * Một dòng hóa đơn trong phiên: tên máy và số slot lấy từ hóa đơn của chính slot đó, vì phiên thanh
 * toán chỉ mang slotId (SlotRental) — trước đây màn hình in nguyên UUID của slot.
 */
function CheckoutInvoiceLine({
  rentalId,
  totalAmount,
}: {
  rentalId: string;
  totalAmount: string | null | undefined;
}) {
  const { t } = useI18n();
  const { data: invoice } = useRentalInvoice(rentalId);
  const slot = invoice
    ? `${invoice.machineDisplayName ?? ''} · Slot #${invoice.slotNumber}`
    : t('ui.slot');
  return (
    <>
      {t('ui.checkoutInvoiceLine', {
        slot,
        amount: formatVnd(totalAmount || 0),
      })}
    </>
  );
}

/**
 * Một dòng slot trong danh sách chờ thanh toán: ưu tiên hiện tên máy và số slot dễ đọc
 * thay vì UUID hệ thống, kèm phân tách chi phí rõ ràng.
 */
function CheckoutPendingItem({
  item,
  index,
}: {
  item: {
    id: string;
    durationMonths?: number | null;
    rentAmount?: string | null;
    storageAmount?: string | null;
    graceFeeAmount?: string | null;
    totalAmount?: string | null;
  };
  index: number;
}) {
  const { t } = useI18n();
  const { data: invoice } = useRentalInvoice(item.id);
  const title = invoice?.machineDisplayName
    ? `${invoice.machineDisplayName} · Slot #${invoice.slotNumber}`
    : t('ui.checkoutItemTitle', {
        index: index + 1,
        months: item.durationMonths ?? '—',
      });
  const showDurationTag = Boolean(invoice?.machineDisplayName && item.durationMonths);
  const hasGraceFee = Number(item.graceFeeAmount ?? 0) > 0;

  return (
    <List.Item
      style={{
        padding: '16px 20px',
        alignItems: 'center',
        gap: 16,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 6,
          }}
        >
          <Text strong style={{ fontSize: 15 }}>
            {title}
          </Text>
          {showDurationTag && (
            <Tag style={{ margin: 0 }}>
              {t('ui.checkoutDurationTag', { months: item.durationMonths! })}
            </Tag>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '4px 16px',
            fontSize: 13,
            color: 'var(--text-2, #595959)',
          }}
        >
          <span>{t('ui.checkoutItemRent', { amount: formatVnd(item.rentAmount || 0) })}</span>
          <span>{t('ui.checkoutItemStorage', { amount: formatVnd(item.storageAmount || 0) })}</span>
          {hasGraceFee && (
            <span style={{ color: '#b45309' }}>
              {t('ui.checkoutItemGrace', { amount: formatVnd(item.graceFeeAmount!) })}
            </span>
          )}
        </div>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <Text strong style={{ fontSize: 16, whiteSpace: 'nowrap' }}>
          {formatVnd(item.totalAmount || 0)}
        </Text>
      </div>
    </List.Item>
  );
}
const { Countdown } = Statistic;

function isValidHttpsUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function CheckoutDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const navigate = useNavigate();

  const [paymentIntent, setPaymentIntent] = useState<RentalPaymentIntent | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [annexAgreed, setAnnexAgreed] = useState(false);

  // Poll mỗi 2s khi phiên chưa PAID, chưa CANCELLED, chưa hết hạn hold và unmount tự hủy
  const {
    data: checkout,
    isLoading,
    error,
    refetch,
  } = useCheckout(id, (query) => {
    if (!paymentIntent) return false;
    const data = query?.state?.data as { stage?: string; holdExpiresAt?: string } | undefined;
    if (!data) return 2000;
    if (data.stage === 'PAID' || data.stage === 'CANCELLED') return false;
    if (Date.now() >= new Date(data.holdExpiresAt || '').getTime()) return false;
    return 2000;
  });

  const isPaid = checkout?.stage === 'PAID';
  const isCancelled = checkout?.stage === 'CANCELLED';

  // Hết hạn giữ chỗ (holdExpiresAt) so với đồng hồ client: đóng modal, báo rõ và dừng polling
  useEffect(() => {
    if (!checkout?.holdExpiresAt || isPaid || isCancelled) return;

    const msUntilExpiry = new Date(checkout.holdExpiresAt).getTime() - Date.now();
    const timer = setTimeout(
      () => {
        if (showPaymentModal) {
          setShowPaymentModal(false);
          message.warning(t('ui.checkoutExpiredNotice'));
        }
        void refetch();
      },
      Math.max(0, msUntilExpiry),
    );

    return () => clearTimeout(timer);
  }, [checkout?.holdExpiresAt, isPaid, isCancelled, showPaymentModal, refetch, t]);

  const {
    data: annex,
    isLoading: isAnnexLoading,
    error: annexError,
    refetch: refetchAnnex,
  } = useCheckoutAnnex(id);

  const payCheckout = usePayCheckout();
  const cancelCheckout = useCancelCheckout();
  const acceptAnnex = useAcceptCheckoutAnnex();

  const isLegacyCheckout = annexError instanceof ApiRequestError && annexError.status === 404;
  const isAnnexAccepted = Boolean(annex?.acceptance) || isLegacyCheckout;

  const handleAcceptAnnex = async () => {
    if (!id || !annex) return;
    try {
      await acceptAnnex.mutateAsync({
        checkoutId: id,
        contentHash: annex.contentHash,
      });
      message.success(t('ui.checkoutAnnexAcceptedSuccess'));
      void refetchAnnex();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handlePay = async () => {
    if (!id) return;
    if (!isAnnexAccepted) {
      message.warning(t('slt.annexNotAccepted'));
      return;
    }
    try {
      const intent = await payCheckout.mutateAsync(id);
      setPaymentIntent(intent);
      setShowPaymentModal(true);
      void refetch();
    } catch (err: unknown) {
      message.error(errorMessage(err, t));
    }
  };

  const handleCancelCheckout = () => {
    Modal.confirm({
      title: t('ui.cancelCheckout'),
      content: t('ui.cancelCheckoutConfirm'),
      okText: t('ui.confirm'),
      cancelText: t('ui.cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        if (id) {
          try {
            await cancelCheckout.mutateAsync(id);
          } catch {
            // Bỏ qua nếu phiên đã bị hủy trước đó
          }
        }
        setShowPaymentModal(false);
        message.info(t('ui.checkoutCancelledNotice'));
        void navigate('/rentals/available');
      },
    });
  };

  if (isLoading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error || !checkout) {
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

  const holdDeadline = new Date(checkout.holdExpiresAt).getTime();

  return (
    <RequireRole allow={['BRAND_ADMIN']}>
      <Page>
        <PageHead title={t('ui.checkoutTitle')} onBack={() => void navigate('/rentals')} />

        {isPaid ? (
          <Card>
            <Result
              status="success"
              title={t('ui.paymentSuccess')}
              subTitle={t('ui.paymentSuccessDesc')}
              extra={[
                <Button
                  type="primary"
                  key="rentals"
                  icon={<FileTextOutlined />}
                  onClick={() => void navigate('/rentals')}
                >
                  {t('ui.rentalsList')}
                </Button>,
              ]}
            >
              <div style={{ textAlign: 'left', maxWidth: 650, margin: '0 auto' }}>
                <Title level={4}>{t('ui.invoicesInCheckout')}</Title>
                <List
                  bordered
                  dataSource={checkout.invoices}
                  renderItem={(item) => (
                    <List.Item
                      actions={[
                        <Button
                          type="primary"
                          key="config"
                          icon={<SettingOutlined />}
                          onClick={() => void navigate(`/rentals/${item.id}`)}
                        >
                          {t('ui.configSlot')}
                        </Button>,
                        <Button
                          type="link"
                          key="view"
                          onClick={() => void navigate(`/rentals/${item.id}`)}
                        >
                          {t('ui.viewDetail')}
                        </Button>,
                      ]}
                    >
                      <List.Item.Meta
                        title={<Text strong>{item.invoiceNumber || t('ui.unpaid')}</Text>}
                        description={
                          <CheckoutInvoiceLine rentalId={item.id} totalAmount={item.totalAmount} />
                        }
                      />
                    </List.Item>
                  )}
                />
              </div>
            </Result>
          </Card>
        ) : isCancelled ? (
          <Card>
            <Result
              status="warning"
              title={t('ui.checkoutCancelled')}
              subTitle={t('ui.checkoutCancelledDesc')}
              extra={[
                <Button
                  type="primary"
                  key="available"
                  icon={<ArrowLeftOutlined />}
                  onClick={() => void navigate('/rentals/available')}
                >
                  {t('ui.availableRentals')}
                </Button>,
              ]}
            />
          </Card>
        ) : (
          <Row gutter={[24, 24]} align="top">
            <Col xs={24} lg={16}>
              <Card
                title={t('ui.invoicesInCheckout')}
                extra={
                  <Tag style={{ margin: 0 }}>
                    {t('ui.checkoutInvoiceCount', { count: checkout.invoices.length })}
                  </Tag>
                }
                styles={{ body: { padding: 0 } }}
              >
                <List
                  itemLayout="horizontal"
                  dataSource={checkout.invoices}
                  renderItem={(item, index) => <CheckoutPendingItem item={item} index={index} />}
                />
              </Card>

              {/* Phụ lục hợp đồng thuê slot (FR-SLT-50) */}
              <Card
                title={
                  <span>
                    <FileProtectOutlined style={{ marginRight: 8 }} />
                    {t('ui.checkoutAnnexTitle')}
                  </span>
                }
                extra={
                  annex && !isLegacyCheckout ? (
                    annex.acceptance ? (
                      <Tag color="green" icon={<CheckCircleOutlined />} style={{ margin: 0 }}>
                        {t('ui.checkoutAnnexAccepted')}
                      </Tag>
                    ) : (
                      <Tag color="gold" icon={<ClockCircleOutlined />} style={{ margin: 0 }}>
                        {t('ui.checkoutStatusAwaitingAnnex')}
                      </Tag>
                    )
                  ) : null
                }
                style={{ marginTop: 20 }}
              >
                <Paragraph type="secondary" style={{ marginBottom: 16 }}>
                  {t('ui.checkoutAnnexDesc')}
                </Paragraph>
                {isAnnexLoading ? (
                  <div style={{ textAlign: 'center', padding: '24px 0' }}>
                    <Spin />
                  </div>
                ) : isLegacyCheckout ? (
                  <Alert type="info" message={t('ui.checkoutAnnexLegacy')} showIcon />
                ) : annexError ? (
                  <Alert type="error" message={errorMessage(annexError, t)} showIcon />
                ) : annex ? (
                  <div>
                    <div className="agreement-annex-body">
                      <AgreementDocument content={annex.content} compact />
                    </div>

                    {annex.acceptance ? (
                      <Alert
                        type="success"
                        message={t('ui.checkoutAnnexAccepted')}
                        description={t('ui.annexAcceptedAt', {
                          time: formatDateTime(annex.acceptance.acceptedAt),
                        })}
                        showIcon
                      />
                    ) : (
                      <div
                        style={{
                          padding: 16,
                          borderRadius: 10,
                          background: '#fafafa',
                          border: '1px solid #f0f0f0',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 12,
                        }}
                      >
                        <Checkbox
                          checked={annexAgreed}
                          onChange={(e) => setAnnexAgreed(e.target.checked)}
                        >
                          <Text strong>{t('ui.checkoutAnnexAgreed')}</Text>
                        </Checkbox>
                        <div>
                          <Button
                            type="primary"
                            disabled={!annexAgreed}
                            loading={acceptAnnex.isPending}
                            onClick={handleAcceptAnnex}
                          >
                            {t('ui.checkoutAnnexAcceptBtn')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </Card>
            </Col>

            <Col xs={24} lg={8}>
              <Card
                title={
                  <span>
                    <CreditCardOutlined style={{ marginRight: 8 }} />
                    {t('ui.checkoutDetailTitle', { date: formatDateTime(checkout.createdAt) })}
                  </span>
                }
                style={{ position: 'sticky', top: 20 }}
              >
                <div style={{ marginBottom: 16 }}>
                  {isAnnexAccepted ? (
                    <Tag color="green" icon={<CheckCircleOutlined />}>
                      {t('ui.checkoutStatusReadyToPay')}
                    </Tag>
                  ) : (
                    <Tag color="gold" icon={<ClockCircleOutlined />}>
                      {t('ui.checkoutStatusAwaitingAnnex')}
                    </Tag>
                  )}
                </div>

                <Statistic
                  title={t('ui.totalFee')}
                  value={formatVnd(checkout.totalAmount)}
                  styles={{ content: { fontSize: 28, fontWeight: 700 } }}
                />

                <Divider style={{ margin: '16px 0' }} />

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#fafafa',
                    border: '1px solid #f0f0f0',
                  }}
                >
                  <Countdown
                    title={
                      <span>
                        <ClockCircleOutlined style={{ marginRight: 4 }} />
                        {t('ui.checkoutExpiresIn')}
                      </span>
                    }
                    value={holdDeadline}
                    format="mm:ss"
                    styles={{ content: { fontSize: 22, fontWeight: 600 } }}
                    onFinish={() => {
                      setShowPaymentModal(false);
                      message.warning(t('ui.checkoutCancelled'));
                      void navigate('/rentals/available');
                    }}
                  />
                </div>

                <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <Button
                    type="primary"
                    size="large"
                    block
                    icon={<QrcodeOutlined />}
                    loading={payCheckout.isPending}
                    disabled={!isAnnexAccepted || isAnnexLoading}
                    onClick={handlePay}
                  >
                    {t('ui.payNow')}
                  </Button>
                  {!isAnnexAccepted && !isAnnexLoading && (
                    <Text type="secondary" style={{ fontSize: 12, textAlign: 'center' }}>
                      {t('ui.checkoutPayRequiresAnnexHint')}
                    </Text>
                  )}
                  <Button
                    danger
                    type="text"
                    block
                    icon={<CloseCircleOutlined />}
                    onClick={handleCancelCheckout}
                  >
                    {t('ui.cancelCheckout')}
                  </Button>
                </div>
              </Card>
            </Col>
          </Row>
        )}

        {/* Modal QR Code Thanh toán */}
        <Modal
          title={
            <span>
              <QrcodeOutlined style={{ marginRight: 8 }} />
              {t('ui.paymentQr')}
            </span>
          }
          open={showPaymentModal && !isPaid}
          onCancel={() => setShowPaymentModal(false)}
          footer={[
            <Button
              key="cancel"
              danger
              icon={<CloseCircleOutlined />}
              onClick={handleCancelCheckout}
            >
              {t('ui.cancelCheckout')}
            </Button>,
            <Button key="close" onClick={() => setShowPaymentModal(false)}>
              {t('ui.close')}
            </Button>,
          ]}
        >
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            {paymentIntent?.qrPayload ? (
              <div
                style={{
                  display: 'inline-block',
                  padding: 16,
                  background: '#fff',
                  borderRadius: 8,
                  border: '1px solid #f0f0f0',
                }}
              >
                <QRCode value={paymentIntent.qrPayload} size={220} />
              </div>
            ) : (
              <Spin />
            )}

            {(() => {
              const displayReference = (() => {
                if (!paymentIntent?.qrPayload)
                  return paymentIntent?.paymentId?.slice(0, 8) ?? '...';
                const parts = paymentIntent.qrPayload.split('|');
                if (parts.length >= 2 && parts[1]?.startsWith('CHK-')) {
                  return parts[1];
                }
                return paymentIntent.qrPayload.startsWith('CHK-')
                  ? paymentIntent.qrPayload
                  : paymentIntent.paymentId.slice(0, 8);
              })();

              return (
                <Paragraph style={{ marginTop: 16 }}>
                  <Text strong>{t('ui.paymentCode')}: </Text>
                  <Text copyable code style={{ fontSize: 16, fontWeight: 'bold' }}>
                    {displayReference}
                  </Text>
                </Paragraph>
              );
            })()}

            {isValidHttpsUrl(paymentIntent?.checkoutUrl) && (
              <div style={{ marginTop: 12, marginBottom: 12 }}>
                <Button
                  type="primary"
                  icon={<ExportOutlined />}
                  onClick={() => {
                    window.open(paymentIntent!.checkoutUrl!, '_blank', 'noopener,noreferrer');
                  }}
                >
                  {t('ui.openPayosCheckout')}
                </Button>
              </div>
            )}

            <Paragraph type="secondary">{t('ui.scanQrInstructions')}</Paragraph>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginTop: 16,
              }}
            >
              <Spin size="small" />
              <Text type="secondary">{t('ui.waitingGatewayConfirmation')}</Text>
            </div>
          </div>
        </Modal>
      </Page>
    </RequireRole>
  );
}
