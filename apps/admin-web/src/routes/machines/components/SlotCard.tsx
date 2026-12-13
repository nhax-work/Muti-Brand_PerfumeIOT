import { useState } from 'react';
import {
  Avatar,
  Button,
  Card,
  Modal,
  Progress,
  Tag,
  Tooltip,
  Typography,
  notification,
} from 'antd';
import { ShopOutlined } from '@ant-design/icons';
import { errorMessage } from '@/shared/api';
import { useI18n } from '@/shared/i18n';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import {
  useNotifySlotRestock,
  useSetSlotEnabled,
  type Brand,
  type MachineSlot,
  type SlotRental,
} from '../api';
import { formatMl, formatNumber, formatVnd } from '@/shared/format';
import { SLOT_RENTAL_STATUS_COLOR, SLOT_STATUS_COLOR } from '@/shared/status-colors';

export interface SlotProductInfo {
  readonly id?: string;
  readonly name: string;
  readonly sku?: string;
  /** Dung tích chai đầy; thiếu thì không vẽ thanh mức còn lại vì không biết đầy là bao nhiêu. */
  readonly fullBottleMl?: number | null | undefined;
}

interface SlotCardProps {
  readonly slot: MachineSlot;
  readonly rental: SlotRental | undefined;
  readonly brand: Brand | undefined;
  readonly product?: SlotProductInfo | undefined;
  readonly onOpenConfig?: ((slot: MachineSlot) => void) | undefined;
  readonly canOperate?: boolean;
  /** Có khi người xem được xịt chẩn đoán (FR-MNT-09); bỏ trống thì không hiện nút. */
  readonly onDiagnosticDispense?: ((slot: MachineSlot) => void) | undefined;
  readonly warehouseStock?: { readonly original: number; readonly platform: number } | undefined;
  readonly canNotifyRestock?: boolean | undefined;
}

export function SlotCard({
  slot,
  rental,
  brand,
  product,
  onOpenConfig,
  onDiagnosticDispense,
  canOperate = true,
  warehouseStock,
  canNotifyRestock = false,
}: SlotCardProps) {
  const { t } = useI18n();
  const setSlotEnabled = useSetSlotEnabled();
  const notifyRestock = useNotifySlotRestock();
  const [toggleModalOpen, setToggleModalOpen] = useState(false);

  const remainingMl = slot.estimatedRemainingMl ?? 0;
  const remainingSprays = slot.estimatedRemainingSprays ?? 0;

  const isLowStock =
    Boolean(slot.activeBottleId) &&
    slot.lowStockThresholdMl !== null &&
    slot.lowStockThresholdMl !== undefined &&
    remainingMl <= slot.lowStockThresholdMl;

  const isAvailable =
    (slot.adminEnabled ?? slot.status === 'AVAILABLE') && slot.status !== 'MAINTENANCE';
  const isUnavailable = !isAvailable;
  const canToggle = slot.status !== 'DISABLED';
  const diagnosticDisabled =
    slot.status === 'DISABLED' || slot.calibratedDosageMl == null || slot.calibratedDosageMl <= 0;

  const fullMl = product?.fullBottleMl;
  const remainingPercent =
    fullMl && fullMl > 0 ? Math.min(100, Math.max(0, (remainingMl / fullMl) * 100)) : null;

  const handleConfirmToggle = async () => {
    try {
      const nextEnabled = !isAvailable;
      await setSlotEnabled.mutateAsync({
        id: slot.id,
        enabled: nextEnabled,
        reason: nextEnabled
          ? t('ui.slotEnableReason', { slotNumber: slot.slotNumber })
          : t('ui.slotDisableReason', { slotNumber: slot.slotNumber }),
      });
      setToggleModalOpen(false);

      notification.success({
        message: nextEnabled
          ? t('ui.slotEnabledSuccess', { slotNumber: slot.slotNumber })
          : t('ui.slotDisabledSuccess', { slotNumber: slot.slotNumber }),
        description: nextEnabled
          ? t('ui.slotEnabledDesc', { slotNumber: slot.slotNumber })
          : t('ui.slotDisabledDesc', { slotNumber: slot.slotNumber }),
        placement: 'topRight',
      });
    } catch (err) {
      notification.error({
        message: t('ui.actionFailed'),
        description: errorMessage(err, t),
        placement: 'topRight',
      });
    }
  };

  return (
    <>
      <Card
        className={`slot-bay-card ${isUnavailable ? 'slot-unavailable' : ''}`}
        title={t('ui.slotNumber', { slotNumber: slot.slotNumber })}
        extra={<Tag color={SLOT_STATUS_COLOR[slot.status]}>{t(`slotStatus.${slot.status}`)}</Tag>}
      >
        {/* CHAI ĐANG LẮP VÀ THƯƠNG HIỆU THUÊ */}
        <div className="slot-bay-bottle">
          <Avatar
            src={brand?.logoUrl}
            icon={<ShopOutlined />}
            shape="square"
            size={44}
            className="slot-bay-logo"
          />
          <div className="slot-bay-names">
            <Typography.Text strong ellipsis={{ tooltip: true }}>
              {product?.name ??
                (slot.activeBottleId ? t('ui.activeBottle') : t('ui.noBottleInstalled'))}
            </Typography.Text>
            <Typography.Text type="secondary" ellipsis={{ tooltip: true }}>
              {rental && brand ? brand.name : t('ui.vacantSlotDesc')}
            </Typography.Text>
          </div>
          {rental && brand ? (
            <Tag color={SLOT_RENTAL_STATUS_COLOR[rental.status]}>
              {t(`slotRentalStatus.${rental.status}`)}
            </Tag>
          ) : (
            <Tag>{t('ui.vacantSlot')}</Tag>
          )}
        </div>

        {/* LƯỢNG NƯỚC HOA CÒN LẠI */}
        <div className="slot-bay-volume">
          <div className="slot-bay-row">
            <Typography.Text type="secondary">{t('ui.remainingVolume')}</Typography.Text>
            <Typography.Text strong type={isLowStock ? 'danger' : undefined}>
              {formatMl(remainingMl)} ({formatNumber(remainingSprays)} {t('ui.sprays')})
            </Typography.Text>
          </div>
          {remainingPercent !== null && (
            <Progress
              percent={remainingPercent}
              showInfo={false}
              size="small"
              status={isLowStock ? 'exception' : 'normal'}
            />
          )}
          {isLowStock && <Typography.Text type="danger">{t('ui.lowStockAlert')}</Typography.Text>}
        </div>

        {/* CẤU HÌNH VÒI XỊT */}
        <dl className="slot-bay-specs">
          {product?.sku && (
            <div className="slot-bay-row">
              <dt>{t('ui.productSku')}</dt>
              <dd>{product.sku}</dd>
            </div>
          )}
          {rental && (
            <div className="slot-bay-row">
              <dt>{t('ui.pricePerSpray')}</dt>
              <dd>{formatVnd(rental.pricePerSpray)}</dd>
            </div>
          )}
          <div className="slot-bay-row">
            <dt>{t('ui.pumpRunTimeSeconds')}</dt>
            <dd>
              {slot.actuatorRunMs == null
                ? t('ui.pumpRunTimeBoardDefault', {
                    seconds: formatNumber(SPEC_CONSTRAINTS.ACTUATOR_RUN_MS / 1000, 3),
                  })
                : formatNumber(slot.actuatorRunMs / 1000, 3)}
            </dd>
          </div>
          <div className="slot-bay-row">
            <dt>{t('ui.calibratedDosage')}</dt>
            <dd>
              {slot.calibratedDosageMl == null
                ? '—'
                : `${formatNumber(slot.calibratedDosageMl, 4)} ml`}
            </dd>
          </div>
          <div className="slot-bay-row">
            <dt>{t('ui.lowStockThreshold')}</dt>
            <dd>{formatMl(slot.lowStockThresholdMl)}</dd>
          </div>
        </dl>

        {rental && product && warehouseStock && (
          <div
            style={{
              marginTop: 8,
              padding: '8px 10px',
              borderRadius: 6,
              border:
                warehouseStock.original + warehouseStock.platform === 0
                  ? '1px solid #ff4d4f'
                  : '1px solid #e2e8f0',
              background:
                warehouseStock.original + warehouseStock.platform === 0 ? '#fff2f0' : '#f8fafc',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 12,
            }}
          >
            <Typography.Text
              strong
              type={warehouseStock.original + warehouseStock.platform === 0 ? 'danger' : undefined}
              style={{ fontSize: 12 }}
            >
              {t('ui.warehouseStockLabel')}
            </Typography.Text>
            <Typography.Text
              type={
                warehouseStock.original + warehouseStock.platform === 0 ? 'danger' : 'secondary'
              }
              style={{ fontSize: 12 }}
            >
              {t('ui.warehouseStockCounts', {
                original: warehouseStock.original,
                platform: warehouseStock.platform,
              })}
            </Typography.Text>
          </div>
        )}

        {(onOpenConfig ||
          onDiagnosticDispense ||
          canOperate ||
          (canNotifyRestock && rental && product)) && (
          <div className="slot-bay-actions">
            {onOpenConfig && (
              <Button size="small" onClick={() => onOpenConfig(slot)}>
                {t('ui.configSlot')}
              </Button>
            )}
            {onDiagnosticDispense && (
              <Tooltip
                title={
                  slot.status === 'DISABLED'
                    ? t('dsp.diagnosticSlotUnavailable')
                    : diagnosticDisabled
                      ? t('ui.diagnosticNotCalibrated')
                      : undefined
                }
              >
                <Button
                  size="small"
                  disabled={diagnosticDisabled}
                  onClick={() => onDiagnosticDispense(slot)}
                >
                  {t('ui.diagnosticDispense')}
                </Button>
              </Tooltip>
            )}
            {canOperate && (
              <Tooltip title={canToggle ? undefined : t('ui.slotDisabledTooltip')}>
                <Button size="small" disabled={!canToggle} onClick={() => setToggleModalOpen(true)}>
                  {isUnavailable ? t('ui.enableSlot') : t('ui.disableSlot')}
                </Button>
              </Tooltip>
            )}
            {canNotifyRestock && rental && product && (
              <Button
                size="small"
                loading={notifyRestock.isPending}
                onClick={() => {
                  void notifyRestock
                    .mutateAsync(slot.id)
                    .then(() => {
                      notification.success({
                        message: t('ui.notifyRestockSuccess'),
                        placement: 'topRight',
                      });
                    })
                    .catch((err) => {
                      notification.error({
                        message: errorMessage(err, t),
                        placement: 'topRight',
                      });
                    });
                }}
              >
                {t('ui.notifyRestockButton')}
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* XÁC NHẬN BẬT / TẮT SLOT */}
      <Modal
        open={toggleModalOpen}
        title={
          isAvailable
            ? t('ui.confirmDisableSlotTitle', { slotNumber: slot.slotNumber })
            : t('ui.confirmEnableSlotTitle', { slotNumber: slot.slotNumber })
        }
        okText={isAvailable ? t('ui.confirmDisableSlotBtn') : t('ui.confirmEnableSlotBtn')}
        cancelText={t('ui.cancel')}
        confirmLoading={setSlotEnabled.isPending}
        onOk={() => void handleConfirmToggle()}
        onCancel={() => setToggleModalOpen(false)}
        centered
        width={440}
      >
        <Typography.Paragraph type="secondary">
          {isAvailable ? t('ui.disableSlotWarning') : t('ui.enableSlotNotice')}
        </Typography.Paragraph>
        <dl className="slot-bay-specs slot-bay-summary">
          <div className="slot-bay-row">
            <dt>{t('ui.rentedBrand')}</dt>
            <dd>{brand?.name ?? t('ui.vacantSlot')}</dd>
          </div>
          {product?.name && (
            <div className="slot-bay-row">
              <dt>{t('ui.installedFragrance')}</dt>
              <dd>{product.name}</dd>
            </div>
          )}
          <div className="slot-bay-row">
            <dt>{t('ui.remainingVolume')}</dt>
            <dd>
              {formatMl(remainingMl)} ({formatNumber(remainingSprays)} {t('ui.sprays')})
            </dd>
          </div>
        </dl>
      </Modal>
    </>
  );
}
