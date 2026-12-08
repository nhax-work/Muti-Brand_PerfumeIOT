import type { BrandRegistration } from '@scentstation/contracts';
import { Alert, Button, Card, Form, Input, Result, Steps } from 'antd';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage, unwrap } from '@/shared/api';
import { EmailCodeForm } from '@/shared/auth';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';

interface FormValues extends BrandRegistration {
  confirmPassword?: string;
}

export default function RegisterPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  const handleFinish = async (values: FormValues) => {
    setLoading(true);
    setError(null);
    try {
      await unwrap(
        api.POST('/auth/register-brand', {
          body: {
            brandName: values.brandName.trim(),
            fullName: values.fullName.trim(),
            email: values.email.trim(),
            password: values.password,
          },
        }),
      );
      setRegisteredEmail(values.email.trim());
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  if (registeredEmail && verified) {
    return (
      <Card className="login-card">
        <Result
          status="success"
          title={t('ui.verifyEmailSuccess')}
          subTitle={t('ui.verifyEmailSuccessDesc')}
          extra={[
            <Button
              type="primary"
              key="login"
              onClick={() => navigate(`/login?email=${encodeURIComponent(registeredEmail)}`)}
            >
              {t('ui.loginSubmitNow')}
            </Button>,
          ]}
        />
      </Card>
    );
  }

  if (registeredEmail) {
    return (
      <Card title={t('ui.verifyEmailTitle')} className="login-card">
        <Steps
          size="small"
          current={1}
          style={{ marginBottom: 24 }}
          items={[{ title: t('ui.registerStepInfo') }, { title: t('ui.registerStepVerify') }]}
        />
        <EmailCodeForm
          email={registeredEmail}
          onVerified={() => setVerified(true)}
          initialCooldownSec={SPEC_CONSTRAINTS.EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC}
        />
      </Card>
    );
  }

  return (
    <Card title={t('ui.registerTitle')} className="login-card">
      <Steps
        size="small"
        current={0}
        style={{ marginBottom: 24 }}
        items={[{ title: t('ui.registerStepInfo') }, { title: t('ui.registerStepVerify') }]}
      />
      {Boolean(error) && (
        <Alert
          type="error"
          showIcon
          message={errorMessage(error, t)}
          className="login-error"
          style={{ marginBottom: 16 }}
        />
      )}
      <Form<FormValues> layout="vertical" onFinish={handleFinish} disabled={loading}>
        <Form.Item
          name="brandName"
          label={t('ui.brandName')}
          rules={[{ required: true, message: t('validation.required') }]}
        >
          <Input autoFocus placeholder={t('ui.brandName')} />
        </Form.Item>

        <Form.Item
          name="fullName"
          label={t('ui.userFullName')}
          rules={[{ required: true, whitespace: true, message: t('validation.required') }]}
        >
          <Input autoComplete="name" />
        </Form.Item>

        <Form.Item
          name="email"
          label={t('ui.email')}
          rules={[
            { required: true, message: t('validation.required') },
            { type: 'email', message: t('validation.invalidEmail') },
          ]}
        >
          <Input autoComplete="email" placeholder="contact@example.com" />
        </Form.Item>

        <Form.Item
          name="password"
          label={t('ui.password')}
          rules={[
            { required: true, message: t('validation.required') },
            { min: 8, message: t('ui.passwordMinLength') },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>

        <Form.Item
          name="confirmPassword"
          label={t('ui.registerConfirmPassword')}
          dependencies={['password']}
          rules={[
            { required: true, message: t('validation.required') },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('password') === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error(t('ui.passwordMismatch')));
              },
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>

        <Button type="primary" htmlType="submit" block loading={loading}>
          {t('ui.register')}
        </Button>

        <div style={{ marginTop: 16, textAlign: 'center' }}>
          <Link to="/login">{t('ui.backToLogin')}</Link>
        </div>
      </Form>
    </Card>
  );
}
