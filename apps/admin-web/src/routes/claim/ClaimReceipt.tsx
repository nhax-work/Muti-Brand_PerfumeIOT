import { Button, Card, Result, Typography } from 'antd';
import { Link } from 'react-router';
import { useI18n } from '@/shared/i18n';

/**
 * Màn "đã nhận" sau khi gửi khiếu nại: mã khiếu nại thật to để khách tự tra cứu, dù email không tới
 * (ADR-0031).
 */
export function ClaimReceipt({ code, detail }: { code: string; detail: string }) {
  const { t } = useI18n();
  return (
    <Card className="login-card">
      <Result
        status="success"
        title={t('ui.claimSubmitted')}
        subTitle={detail}
        extra={
          <>
            <Typography.Text type="secondary">{t('ui.claimCodeLabel')}</Typography.Text>
            <Typography.Title level={2} copyable className="claim-code">
              {code}
            </Typography.Title>
            <Typography.Paragraph type="secondary">{t('ui.claimCodeKeep')}</Typography.Paragraph>
            <Link to={`/claim/status?code=${encodeURIComponent(code)}`}>
              <Button type="primary">{t('ui.claimTrackLink')}</Button>
            </Link>
          </>
        }
      />
    </Card>
  );
}
