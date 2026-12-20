import { useState } from 'react';
import { Modal, Typography, notification } from 'antd';
import { WarningOutlined } from '@ant-design/icons';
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
import { RentalTermLabel } from '@/routes/rentals/RentalTermLabel';
import { formatDate, formatMl, formatNumber, formatVnd } from '@/shared/format';
import { SLOT_RENTAL_STATUS_COLOR, SLOT_STATUS_COLOR } from '@/shared/status-colors';
import { RowActions } from '@/shared/table';
import { BottleGauge, StatusLabel, TwoLine } from '@/shared/ui';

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

  const stockEmpty =
    warehouseStock !== undefined && warehouseStock.original + warehouseStock.platform === 0;
  const gaugeLabel = t('ui.slotGaugeLabel', {
    ml: formatMl(remainingMl),
    percent: formatNumber(remainingPercent ?? 0, 0),
  });

  const handleNotifyRestock = () =>
    notifyRestock
      .mutateAsync(slot.id)
      .then(() => {
        notification.success({ message: t('ui.notifyRestockSuccess'), placement: 'topRight' });
      })
      .catch((err: unknown) => {
        notification.error({ message: errorMessage(err, t), placement: 'topRight' });
      });

  return (
    <>
      <article className={`slot-bay ${isUnavailable ? 'is-off' : ''}`}>
        <header className="slot-bay-head">
          <strong>{t('ui.slotNumber', { slotNumber: slot.slotNumber })}</strong>
          <StatusLabel color={SLOT_STATUS_COLOR[slot.status]}>
            {t(`slotStatus.${slot.status}`)}
          </StatusLabel>
        </header>

        <div className="slot-bay-level">
          {!slot.activeBottleId ? (
            <BottleGauge
              size="large"
              level="free"
              ratio={0}
              label={t('ui.slotGaugeEmpty', { slotNumber: slot.slotNumber })}
            />
          ) : (
            // Không biết dung tích chai đầy thì không vẽ mức: hình sẽ nói sai.
            remainingPercent !== null && (
              <BottleGauge
                size="large"
                level={isUnavailable ? 'off' : isLowStock ? 'low' : 'ok'}
                ratio={remainingPercent / 100}
                label={gaugeLabel}
              />
            )
          )}
          <div>
            <div className="slot-bay-sprays">
              {`${formatNumber(remainingSprays)} ${t('ui.sprays')}`}
            </div>
            {slot.activeBottleId && (
              <Typography.Text type="secondary">{formatMl(remainingMl)}</Typography.Text>
            )}
            {isLowStock && (
              <div className="slot-bay-low">
                <WarningOutlined /> {t('ui.lowStockAlert')}
              </div>
            )}
          </div>
        </div>

        <TwoLine
          main={`${t('ui.mySlotsProduct')}: ${
            product?.name ??
            (slot.activeBottleId ? t('ui.activeBottle') : t('ui.noBottleInstalled'))
          }`}
          sub={`${t('ui.userBrand')}: ${rental && brand ? brand.name : t('ui.vacantSlotDesc')}`}
        />

        <dl className="slot-bay-specs">
          <div className="slot-bay-row">
            <dt>{t('ui.slotRentalState')}</dt>
            <dd>
              {rental && brand ? (
                <StatusLabel color={SLOT_RENTAL_STATUS_COLOR[rental.status]}>
                  {t(`slotRentalStatus.${rental.status}`)}
                </StatusLabel>
              ) : (
                <StatusLabel color="default">{t('ui.vacantSlot')}</StatusLabel>
              )}
            </dd>
          </div>
          {/* Hợp đồng của slot (ADR-0062 mục 7): số hóa đơn, ngày bắt đầu, ngày kết thúc, còn lại. */}
          {rental && (
            <>
              <div className="slot-bay-row">
                <dt>{t('ui.invoiceNumber')}</dt>
                <dd>{rental.invoiceNumber ?? '—'}</dd>
              </div>
              <div className="slot-bay-row">
                <dt>{t('ui.validUntil')}</dt>
                <dd>
                  {rental.stage === 'AWAITING_STOCK' || rental.stage === 'AWAITING_PAYMENT'
                    ? '—'
                    : `${formatDate(rental.startsAt)} – ${formatDate(rental.endsAt)}`}
                </dd>
              </div>
              <div className="slot-bay-row">
                <dt>{t('ui.rentalTermLeft')}</dt>
                <dd>
                  <RentalTermLabel rental={rental} />
                </dd>
              </div>
            </>
          )}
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
          {rental && product && warehouseStock && (
            <div className="slot-bay-row">
              <dt>{t('ui.warehouseStockLabel')}</dt>
              <dd>
                <Typography.Text type={stockEmpty ? 'danger' : undefined}>
                  {t('ui.warehouseStockCounts', {
                    original: warehouseStock.original,
                    platform: warehouseStock.platform,
                  })}
                </Typography.Text>
              </dd>
            </div>
          )}
        </dl>

        <footer className="slot-bay-actions">
          <RowActions
            {...(onOpenConfig && {
              primary: {
                key: 'config',
                label: t('ui.configSlot'),
                onClick: () => onOpenConfig(slot),
              },
            })}
            actions={[
              {
                key: 'diagnostic',
                label: t('ui.diagnosticDispense'),
                visible: Boolean(onDiagnosticDispense),
                disabled: diagnosticDisabled,
                disabledReason:
                  slot.status === 'DISABLED'
                    ? t('dsp.diagnosticSlotUnavailable')
                    : t('ui.diagnosticNotCalibrated'),
                onClick: () => onDiagnosticDispense?.(slot),
              },
              {
                key: 'restock',
                label: t('ui.notifyRestockButton'),
                visible: Boolean(canNotifyRestock && rental && product),
                disabled: notifyRestock.isPending,
                onClick: handleNotifyRestock,
              },
              {
                key: 'toggle',
                label: isUnavailable ? t('ui.enableSlot') : t('ui.disableSlot'),
                visible: canOperate,
                danger: !isUnavailable,
                disabled: !canToggle,
                disabledReason: t('ui.slotDisabledTooltip'),
                onClick: () => setToggleModalOpen(true),
              },
            ]}
          />
        </footer>
      </article>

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
