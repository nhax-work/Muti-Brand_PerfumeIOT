import { useMutation } from '@tanstack/react-query';
import type { components } from '@scentstation/contracts';
import { Alert, Button, Card, Form, Result, Typography } from 'antd';
import { Link, useSearchParams } from 'react-router';
import { api, errorMessage, unwrap } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { formatVnd } from '@/shared/format';
import { claimantBody, type ClaimantValues } from './claimant';
import { ClaimantFields } from './ClaimantFields';
import { ClaimReceipt } from './ClaimReceipt';

type ClaimCreate = components['schemas']['RefundClaimCreate'];

/**
 * Trang khiếu nại hoàn tiền công khai — khách mở bằng điện thoại sau khi quét QR sự cố trên kiosk
 * (FR-ORD-29, ADR-0012). Không cần đăng nhập; mã đơn và mã khiếu nại nằm trên đường dẫn (?o=…&t=…).
 * Gửi xong hiện mã khiếu nại để khách tự tra cứu tiến độ, dù email không tới (ADR-0031).
 */
export default function ClaimPage() {
  const { t, locale } = useI18n();
  const [params] = useSearchParams();
  const orderId = params.get('o');
  const claimToken = params.get('t');

  const submit = useMutation({
    mutationFn: (body: ClaimCreate) => unwrap(api.POST('/public/refund-claims', { body })),
  });

  if (!orderId || !claimToken) {
    return (
      <Card className="login-card">
        <Result
          status="warning"
          title={t('ui.claimLinkInvalid')}
          subTitle={t('ui.manualClaimFromInvalidLink')}
          extra={
            <Link to="/claim/manual">
              <Button type="primary">{t('ui.manualClaimOpen')}</Button>
            </Link>
          }
        />
      </Card>
    );
  }

  if (submit.data) {
    return (
      <ClaimReceipt
        code={submit.data.code}
        detail={t('ui.claimSubmittedDetail', { amount: formatVnd(submit.data.amount) })}
      />
    );
  }

  const onFinish = (values: ClaimantValues) => {
    submit.mutate({
      orderId,
      claimToken,
      locale,
      ...claimantBody(values),
    });
  };

  return (
    <Card className="login-card">
      <Typography.Title level={3}>{t('ui.claimPageTitle')}</Typography.Title>
      <Typography.Paragraph>
        {t('ui.claimPageIntro', { hours: SPEC_CONSTRAINTS.REFUND_CLAIM_SLA_HOURS })}
      </Typography.Paragraph>

      {submit.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message={errorMessage(submit.error, t)}
        />
      )}

      <Form<ClaimantValues> layout="vertical" onFinish={onFinish} requiredMark={false}>
        <ClaimantFields />
        <Button type="primary" htmlType="submit" block loading={submit.isPending}>
          {t('ui.claimSubmit')}
        </Button>
      </Form>
    </Card>
  );
}
