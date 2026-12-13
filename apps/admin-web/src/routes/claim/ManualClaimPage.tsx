import { useMutation } from '@tanstack/react-query';
import type { components } from '@scentstation/contracts';
import { Alert, Button, Card, Form, Input, InputNumber, Select, Typography } from 'antd';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, errorMessage, unwrap } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { claimantBody, type ClaimantValues } from './claimant';
import { ClaimantFields } from './ClaimantFields';
import { ClaimReceipt } from './ClaimReceipt';
import { INCIDENT_LABEL, type ClaimIncident } from './incident';

type ManualClaimCreate = components['schemas']['ManualRefundClaimCreate'];

interface ManualClaimValues extends ClaimantValues {
  machineSerial: string;
  incident: ClaimIncident;
  paidAt: string;
  amount: number;
  transferContent: string;
  product?: string;
  description?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Giờ địa phương dạng `YYYY-MM-DDTHH:mm` cho ô `datetime-local`. */
function toLocalInput(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * Form khiếu nại không cần mã QR sự cố (FR-ORD-41, ADR-0052) — khách quét tem dán trên máy
 * (`/claim/manual?m=<số sê-ri>`) khi máy mất điện, màn hình tắt. Câu trả lời không cho biết có tìm
 * thấy đơn hay không: nhân viên đối chiếu rồi mới hoàn tiền.
 */
export default function ManualClaimPage() {
  const { t, locale, setLocale } = useI18n();
  const [params] = useSearchParams();
  const [form] = Form.useForm<ManualClaimValues>();
  const [openedAt] = useState(() => Date.now());
  const incident = Form.useWatch('incident', form);

  const submit = useMutation({
    mutationFn: (body: ManualClaimCreate) =>
      unwrap(api.POST('/public/manual-refund-claims', { body })),
  });

  if (submit.data) {
    return (
      <ClaimReceipt
        code={submit.data.code}
        detail={t('ui.manualClaimSubmittedDetail', {
          hours: SPEC_CONSTRAINTS.REFUND_CLAIM_SLA_HOURS,
        })}
      />
    );
  }

  const onFinish = (values: ManualClaimValues) => {
    const product = values.product?.trim();
    const description = values.description?.trim();
    submit.mutate({
      ...claimantBody(values),
      machineSerial: values.machineSerial.trim(),
      incident: values.incident,
      paidAt: new Date(values.paidAt).toISOString(),
      amount: String(values.amount),
      transferContent: values.transferContent.trim(),
      ...(product ? { product } : {}),
      ...(description ? { description } : {}),
      locale,
    });
  };

  const required = { required: true, whitespace: true, message: t('ui.claimFieldRequired') };
  const maxAgeDays = SPEC_CONSTRAINTS.REFUND_CLAIM_MANUAL_MAX_AGE_DAYS;

  return (
    <Card className="login-card">
      <Typography.Title level={3}>{t('ui.manualClaimTitle')}</Typography.Title>
      <Typography.Paragraph>
        {t('ui.manualClaimIntro', { hours: SPEC_CONSTRAINTS.REFUND_CLAIM_SLA_HOURS })}
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary">
        {t('ui.manualClaimHaveCode')} <Link to="/claim/status">{t('ui.claimTrackPageTitle')}</Link>
        {' · '}
        {/* Khách nước ngoài quét tem trên máy: trang công khai chưa có chỗ đổi ngôn ngữ nào khác. */}
        <Typography.Link onClick={() => setLocale(locale === 'vi' ? 'en' : 'vi')}>
          {locale === 'vi' ? 'English' : 'Tiếng Việt'}
        </Typography.Link>
      </Typography.Paragraph>

      <Form<ManualClaimValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        // Để luật của form báo lỗi đúng ngôn ngữ, thay vì bong bóng của trình duyệt (`max`, `type=email`).
        noValidate
        scrollToFirstError={{ behavior: 'smooth', block: 'center' }}
        initialValues={{ machineSerial: params.get('m') ?? '' }}
        onFinish={onFinish}
      >
        <Typography.Title level={5}>{t('ui.manualClaimSectionIncident')}</Typography.Title>
        <Form.Item
          name="machineSerial"
          label={t('ui.manualClaimMachine')}
          extra={t('ui.manualClaimMachineHint')}
          rules={[required]}
        >
          <Input maxLength={100} autoComplete="off" autoCapitalize="characters" />
        </Form.Item>
        <Form.Item
          name="incident"
          label={t('ui.manualClaimIncident')}
          rules={[{ required: true, message: t('ui.claimFieldRequired') }]}
        >
          <Select
            options={(Object.keys(INCIDENT_LABEL) as ClaimIncident[]).map((value) => ({
              value,
              label: t(INCIDENT_LABEL[value]),
            }))}
          />
        </Form.Item>
        <Form.Item
          name="product"
          label={t('ui.manualClaimProduct')}
          extra={t('ui.manualClaimOptional')}
        >
          <Input maxLength={150} autoComplete="off" />
        </Form.Item>
        <Form.Item
          name="description"
          label={t('ui.manualClaimDescription')}
          extra={incident === 'OTHER' ? undefined : t('ui.manualClaimOptional')}
          dependencies={['incident']}
          rules={incident === 'OTHER' ? [required] : []}
        >
          <Input.TextArea rows={3} maxLength={1000} />
        </Form.Item>

        <Typography.Title level={5}>{t('ui.manualClaimSectionPayment')}</Typography.Title>
        <Typography.Paragraph type="secondary">
          {t('ui.manualClaimPaymentHint')}
        </Typography.Paragraph>
        <Form.Item
          name="paidAt"
          label={t('ui.manualClaimPaidAt')}
          rules={[
            { required: true, message: t('ui.claimFieldRequired') },
            {
              validator: (_, value: string | undefined) => {
                if (!value) return Promise.resolve();
                const at = new Date(value).getTime();
                if (at > Date.now()) {
                  return Promise.reject(new Error(t('ord.claimPaidAtInFuture')));
                }
                return at < Date.now() - maxAgeDays * DAY_MS
                  ? Promise.reject(new Error(t('ord.claimPaidAtTooOld', { days: maxAgeDays })))
                  : Promise.resolve();
              },
            },
          ]}
        >
          {/* Ô ngày giờ của trình duyệt: trên điện thoại mở bộ chọn quen thuộc của máy. `max` là cuối
              ngày để khách mở trang từ trước vẫn điền được giờ mới hơn; luật ở trên chặn tương lai. */}
          <Input
            type="datetime-local"
            min={toLocalInput(new Date(openedAt - maxAgeDays * DAY_MS))}
            max={`${toLocalInput(new Date(openedAt)).slice(0, 10)}T23:59`}
          />
        </Form.Item>
        <Form.Item
          name="amount"
          label={t('ui.manualClaimAmount')}
          rules={[{ required: true, message: t('ui.claimFieldRequired') }]}
        >
          <InputNumber<number>
            style={{ width: '100%' }}
            inputMode="numeric"
            min={1}
            max={999_999_999}
            precision={0}
            controls={false}
            suffix="VND"
            formatter={(value) => String(value ?? '').replace(/\B(?=(\d{3})+$)/g, '.')}
            parser={(text) => Number((text ?? '').replace(/\D/g, ''))}
          />
        </Form.Item>
        <Form.Item
          name="transferContent"
          label={t('ui.manualClaimTransferContent')}
          extra={t('ui.manualClaimTransferContentHint')}
          rules={[required]}
        >
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} maxLength={200} />
        </Form.Item>

        <Typography.Title level={5}>{t('ui.manualClaimSectionRefund')}</Typography.Title>
        <ClaimantFields />

        {/* Form dài: lỗi từ máy chủ đặt ngay trên nút gửi, nơi khách đang nhìn. */}
        {submit.isError && (
          <Alert
            type="error"
            showIcon
            className="login-error"
            title={errorMessage(submit.error, t)}
          />
        )}
        <Button type="primary" htmlType="submit" block loading={submit.isPending}>
          {t('ui.claimSubmit')}
        </Button>
      </Form>
    </Card>
  );
}
