import { Alert } from 'antd';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { estimatePrice } from './price-estimate';

const vnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} VND`;
const num = (n: number, digits = 0) => n.toLocaleString('vi-VN', { maximumFractionDigits: digits });

interface Props {
  price: number | null;
  retailPrice: number | null;
  volumeMl: number | null;
}

/** Khung ước tính dưới ô giá mỗi lượt xịt của form sản phẩm. */
export function PriceEstimateBox({ price, retailPrice, volumeMl }: Props) {
  const { t } = useI18n();
  const dosageMl = SPEC_CONSTRAINTS.SPRAY_REFERENCE_DOSAGE_ML;
  const estimate = estimatePrice({ price, retailPrice, volumeMl, dosageMl });

  if (!estimate) {
    return (
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 24 }}
        message={t('ui.priceEstimateNeedVolume')}
      />
    );
  }

  const lines = [
    t('ui.priceEstimateSprays', {
      volume: num(volumeMl!),
      sprays: num(estimate.sprays),
      dose: num(dosageMl, 2),
    }),
  ];
  if (estimate.costPerSpray != null) {
    lines.push(t('ui.priceEstimateCost', { cost: vnd(estimate.costPerSpray) }));
  }
  if (estimate.bottleRevenue != null) {
    lines.push(
      t('ui.priceEstimateRevenue', { price: vnd(price!), revenue: vnd(estimate.bottleRevenue) }),
    );
  }
  if (estimate.retailMultiple != null) {
    lines.push(
      t('ui.priceEstimateMultiple', {
        multiple: num(estimate.retailMultiple, estimate.retailMultiple < 10 ? 1 : 0),
      }),
    );
  }

  return (
    <Alert
      type={estimate.belowCost ? 'warning' : 'info'}
      showIcon
      style={{ marginBottom: 24 }}
      message={t('ui.priceEstimateTitle')}
      description={
        <>
          {lines.map((line) => (
            <div key={line}>{line}</div>
          ))}
          {estimate.belowCost && <div>{t('ui.priceEstimateBelowCost')}</div>}
          <div style={{ marginTop: 4, opacity: 0.75 }}>{t('ui.priceEstimateNote')}</div>
        </>
      }
    />
  );
}
