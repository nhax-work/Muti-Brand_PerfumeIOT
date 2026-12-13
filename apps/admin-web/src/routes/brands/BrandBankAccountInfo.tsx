import { Alert, Descriptions, Spin, Typography } from 'antd';
import { useI18n } from '@/shared/i18n';
import { useBrand } from './api';

/**
 * Thông tin tài khoản ngân hàng nhận tiền của thương hiệu cho Super Admin trước khi chuyển khoản
 * (bồi thường hàng hóa hoặc chi trả kỳ doanh thu). `GET /brands/{id}` chỉ trả `payoutAccount` đầy
 * đủ cho `PLATFORM_SUPER_ADMIN`.
 */
export function BrandBankAccountInfo({
  brandId,
  fallbackBrandName,
}: {
  brandId: string;
  fallbackBrandName?: string | null | undefined;
}) {
  const { t } = useI18n();
  const brand = useBrand(brandId);
  const payoutAccount = brand.data?.payoutAccount;
  const brandDisplayName = brand.data?.name ?? fallbackBrandName ?? brandId;

  return (
    <div style={{ marginTop: 24 }}>
      <Typography.Title level={5}>{t('ui.compensationRecipientInfo')}</Typography.Title>
      {brand.isLoading ? (
        <Spin size="small" />
      ) : payoutAccount ? (
        <Descriptions column={1} size="small" bordered>
          <Descriptions.Item label={t('ui.payoutBrand')}>{brandDisplayName}</Descriptions.Item>
          <Descriptions.Item label={t('ui.brandBankCode')}>
            {payoutAccount.bankCode}
          </Descriptions.Item>
          <Descriptions.Item label={t('ui.brandAccountNumber')}>
            <Typography.Text copyable strong>
              {payoutAccount.accountNumber}
            </Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label={t('ui.brandAccountHolder')}>
            {payoutAccount.accountHolder}
          </Descriptions.Item>
        </Descriptions>
      ) : (
        <Alert type="warning" showIcon message={t('ui.compensationNoBankAccount')} />
      )}
    </div>
  );
}
