import { Typography } from 'antd';
import { useI18n } from '@/shared/i18n';
import type { RentalInvoiceStage } from './api';
import { rentalTerm } from './rental-term';

/** Dòng "Còn N ngày" / "Quá hạn N ngày" của một hóa đơn (ADR-0062 mục 7). */
export function RentalTermLabel({
  rental,
  now,
}: {
  readonly rental: {
    readonly stage?: RentalInvoiceStage | undefined;
    readonly endsAt?: string | null;
  };
  readonly now?: Date;
}) {
  const { t } = useI18n();
  const term = rentalTerm(rental, now);
  switch (term.kind) {
    case 'running':
      return (
        <Typography.Text type={rental.stage === 'EXPIRING' ? 'warning' : 'secondary'}>
          {t('ui.rentalDaysLeft', { days: term.days })}
        </Typography.Text>
      );
    case 'overdue':
      return (
        <Typography.Text type="danger">
          {t('ui.rentalDaysOverdue', { days: term.days })}
        </Typography.Text>
      );
    case 'notStarted':
      return <Typography.Text type="secondary">{t('ui.rentalNotStarted')}</Typography.Text>;
    case 'ended':
      return <Typography.Text type="secondary">—</Typography.Text>;
  }
}
