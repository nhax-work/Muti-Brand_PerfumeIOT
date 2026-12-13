import { Alert, Button, Card, Descriptions, Empty, Skeleton, Space, Typography } from 'antd';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import {
  AgreementDocument,
  FrameworkAgreementModal,
  useCurrentAgreement,
} from '@/shared/agreement';
import { ApiRequestError, errorMessage } from '@/shared/api';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';

/**
 * Brand Admin xem lại hợp đồng khung hiện hành và thời điểm thương hiệu đã đồng ý (FR-SLT-49, ADR-0013).
 * Chưa đồng ý bản hiện hành (kể cả khi nền tảng vừa công bố bản mới) thì mở được hộp thoại đồng ý ngay tại đây.
 */
export default function MyAgreementPage() {
  return (
    <RequireRole allow={['BRAND_ADMIN']}>
      <MyAgreement />
    </RequireRole>
  );
}

function MyAgreement() {
  const { t } = useI18n();
  const { data, error } = useCurrentAgreement();
  const [acceptOpen, setAcceptOpen] = useState(false);

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <div>
        <Typography.Title level={3} style={{ margin: 0 }}>
          {t('ui.frameworkAgreementTitle')}
        </Typography.Title>
        <Typography.Text type="secondary">{t('ui.myAgreementSubtitle')}</Typography.Text>
      </div>

      {data ? (
        <>
          {data.acceptance ? (
            <Alert type="success" showIcon message={t('ui.myAgreementAccepted')} />
          ) : (
            <Alert
              type="warning"
              showIcon
              message={t('ui.myAgreementPending')}
              action={
                <Button type="primary" onClick={() => setAcceptOpen(true)}>
                  {t('ui.openAgreementModal')}
                </Button>
              }
            />
          )}
          <Card>
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
              <Descriptions bordered size="small" column={{ xs: 1, md: 2 }}>
                <Descriptions.Item label={t('ui.agreementTitleLabel')} span="filled">
                  {data.agreement.title}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.agreementPublishedAtLabel')}>
                  {data.agreement.publishedAt ? formatDateTime(data.agreement.publishedAt) : '—'}
                </Descriptions.Item>
                <Descriptions.Item label={t('ui.myAgreementAcceptedAt')}>
                  {data.acceptance ? formatDateTime(data.acceptance.acceptedAt) : '—'}
                </Descriptions.Item>
              </Descriptions>
              <AgreementDocument content={data.agreement.content} fullHeight />
            </Space>
          </Card>
          <FrameworkAgreementModal open={acceptOpen} onClose={() => setAcceptOpen(false)} />
        </>
      ) : error instanceof ApiRequestError && error.code === 'NOT_FOUND' ? (
        <Card>
          <Empty description={t('ui.myAgreementEmpty')} />
        </Card>
      ) : error ? (
        <Alert type="error" showIcon message={errorMessage(error, t)} />
      ) : (
        <Card aria-label={t('ui.loadingFrameworkAgreement')}>
          <Skeleton active paragraph={{ rows: 10 }} />
        </Card>
      )}
    </Space>
  );
}
