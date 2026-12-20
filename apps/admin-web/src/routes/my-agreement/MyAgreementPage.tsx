import { DownloadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Descriptions, Empty, Skeleton, Space } from 'antd';
import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import {
  AgreementDocument,
  agreementFileName,
  agreementToDocx,
  downloadDocx,
  FrameworkAgreementModal,
  useCurrentAgreement,
} from '@/shared/agreement';
import { ApiRequestError, errorMessage } from '@/shared/api';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { Page, PageCard, PageHead } from '@/shared/ui';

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
    <Page>
      <PageHead
        title={t('ui.frameworkAgreementTitle')}
        extra={
          data ? (
            <Button
              icon={<DownloadOutlined />}
              onClick={() =>
                downloadDocx(
                  agreementFileName(data.agreement.title, data.agreement.version),
                  agreementToDocx(data.agreement.content, [
                    ...(data.agreement.publishedAt
                      ? [
                          {
                            label: t('ui.agreementPublishedAtLabel'),
                            value: formatDateTime(data.agreement.publishedAt),
                          },
                        ]
                      : []),
                    ...(data.acceptance
                      ? [
                          {
                            label: t('ui.myAgreementAcceptedAt'),
                            value: formatDateTime(data.acceptance.acceptedAt),
                          },
                        ]
                      : []),
                  ]),
                )
              }
            >
              {t('ui.downloadAgreement')}
            </Button>
          ) : undefined
        }
      />

      {data ? (
        <>
          {data.acceptance ? (
            <Alert type="success" showIcon title={t('ui.myAgreementAccepted')} />
          ) : (
            <Alert
              type="warning"
              showIcon
              title={t('ui.myAgreementPending')}
              action={
                <Button type="primary" onClick={() => setAcceptOpen(true)}>
                  {t('ui.openAgreementModal')}
                </Button>
              }
            />
          )}
          <PageCard padded lead={t('ui.myAgreementSubtitle')}>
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
          </PageCard>
          <FrameworkAgreementModal open={acceptOpen} onClose={() => setAcceptOpen(false)} />
        </>
      ) : error instanceof ApiRequestError && error.code === 'NOT_FOUND' ? (
        <Card>
          <Empty description={t('ui.myAgreementEmpty')} />
        </Card>
      ) : error ? (
        <Alert type="error" showIcon title={errorMessage(error, t)} />
      ) : (
        <Card aria-label={t('ui.loadingFrameworkAgreement')}>
          <Skeleton active paragraph={{ rows: 10 }} />
        </Card>
      )}
    </Page>
  );
}
