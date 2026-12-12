import { Checkbox, Form, Input, Select } from 'antd';
import { VIETQR_BANKS } from '@/shared/banks';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';

/** Email, tài khoản nhận tiền và đồng ý xử lý dữ liệu — dùng ở form từ QR và form không cần mã. */
export function ClaimantFields() {
  const { t } = useI18n();
  return (
    <>
      <Form.Item
        name="contact"
        label={t('ui.claimContact')}
        extra={t('ui.claimContactHint')}
        rules={[
          { required: true, message: t('ui.claimFieldRequired') },
          { type: 'email', message: t('validation.invalidEmail') },
        ]}
      >
        <Input type="email" inputMode="email" autoComplete="email" maxLength={200} />
      </Form.Item>
      <Form.Item
        name="bankBin"
        label={t('ui.claimBank')}
        rules={[{ required: true, message: t('ui.claimFieldRequired') }]}
      >
        <Select
          showSearch
          optionFilterProp="label"
          options={VIETQR_BANKS.map((b) => ({ value: b.bin, label: b.name }))}
        />
      </Form.Item>
      <Form.Item
        name="accountNumber"
        label={t('ui.claimAccountNumber')}
        rules={[
          { required: true, message: t('ui.claimFieldRequired') },
          { pattern: /^[0-9]{6,19}$/, message: t('ui.claimAccountNumberInvalid') },
        ]}
      >
        <Input inputMode="numeric" maxLength={19} />
      </Form.Item>
      <Form.Item
        name="accountName"
        label={t('ui.claimAccountName')}
        extra={t('ui.claimAccountNameHint')}
        rules={[{ required: true, message: t('ui.claimFieldRequired') }]}
      >
        <Input maxLength={100} style={{ textTransform: 'uppercase' }} />
      </Form.Item>
      <Form.Item
        name="consent"
        valuePropName="checked"
        rules={[
          {
            validator: (_, checked: boolean) =>
              checked ? Promise.resolve() : Promise.reject(new Error(t('ui.claimConsentRequired'))),
          },
        ]}
      >
        <Checkbox>
          {t('ui.claimConsent', { days: SPEC_CONSTRAINTS.REFUND_CLAIM_CONTACT_RETENTION_DAYS })}
        </Checkbox>
      </Form.Item>
    </>
  );
}
