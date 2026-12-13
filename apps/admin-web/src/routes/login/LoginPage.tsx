import { MailOutlined } from '@ant-design/icons';
import type { LoginRequest } from '@scentstation/contracts';
import { Alert, Button, Form, Input, Typography } from 'antd';
import { useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
  type Location,
} from 'react-router';
import { ApiRequestError, errorMessage } from '@/shared/api';
import { useAuth } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import { useLogin } from './useLogin';

export default function LoginPage() {
  const { t } = useI18n();
  const { status, signedOutElsewhere } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const prefilledEmail = searchParams.get('email') ?? '';
  const [attemptedEmail, setAttemptedEmail] = useState(prefilledEmail);
  const login = useLogin();

  const from = (location.state as { from?: Location } | null)?.from?.pathname ?? '/';
  if (status === 'authenticated') return <Navigate to={from} replace />;

  const handleFinish = (values: LoginRequest) => {
    setAttemptedEmail(values.email.trim());
    login.mutate(values, { onSuccess: () => void navigate(from, { replace: true }) });
  };

  const isEmailNotVerified =
    login.isError &&
    login.error instanceof ApiRequestError &&
    login.error.code === 'EMAIL_NOT_VERIFIED';

  const verifyEmailTarget = attemptedEmail
    ? `/verify-email?email=${encodeURIComponent(attemptedEmail)}`
    : '/verify-email';

  return (
    <div className="auth-form">
      <Typography.Title level={3} className="auth-title">
        {t('ui.loginHeading')}
      </Typography.Title>
      {signedOutElsewhere && !login.isError && (
        <Alert
          type="info"
          showIcon
          message={t('ui.loginSignedOutElsewhere')}
          className="login-error"
        />
      )}
      {login.isError && isEmailNotVerified && (
        <Alert
          type="warning"
          showIcon
          message={t('ui.loginEmailNotVerifiedTitle')}
          description={errorMessage(login.error, t)}
          action={
            <Button size="small" type="primary" onClick={() => void navigate(verifyEmailTarget)}>
              {t('ui.loginEnterVerificationCode')}
            </Button>
          }
          className="login-error"
        />
      )}
      {login.isError && !isEmailNotVerified && (
        <Alert
          type="error"
          showIcon
          message={errorMessage(login.error, t)}
          className="login-error"
        />
      )}
      <Form<LoginRequest>
        layout="vertical"
        requiredMark={false}
        initialValues={{ email: prefilledEmail }}
        onFinish={handleFinish}
        disabled={login.isPending}
      >
        <Form.Item
          name="email"
          label={t('ui.email')}
          rules={[
            { required: true, message: t('validation.required') },
            { type: 'email', message: t('validation.invalidEmail') },
          ]}
        >
          <Input
            autoComplete="username"
            autoFocus={!prefilledEmail}
            placeholder="brand@perfume.com"
            suffix={<MailOutlined className="auth-input-icon" />}
          />
        </Form.Item>
        <Form.Item
          name="password"
          label={t('ui.password')}
          rules={[{ required: true, message: t('validation.required') }]}
        >
          <Input.Password autoComplete="current-password" autoFocus={Boolean(prefilledEmail)} />
        </Form.Item>
        <div className="login-forgot">
          <Link to="/forgot-password">{t('ui.forgotPasswordLink')}</Link>
        </div>
        <Button
          type="primary"
          htmlType="submit"
          block
          loading={login.isPending}
          className="auth-submit"
        >
          {t('ui.loginSubmit')}
        </Button>
      </Form>
      <p className="auth-switch">
        {t('ui.loginNoAccount')} <Link to="/register">{t('ui.loginRegisterNow')}</Link>
      </p>
    </div>
  );
}
