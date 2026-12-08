import { Alert, Button, Input, Space, Typography, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, unwrap } from '@/shared/api';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';

export interface EmailCodeFormProps {
  readonly email: string;
  readonly onVerified: () => void;
  /**
   * Số giây khóa nút gửi lại ngay khi mở form. Trang đăng ký vừa gửi mã nên khóa đủ cooldown — nếu
   * không, bấm "Gửi lại" ngay sẽ được máy chủ âm thầm bỏ qua mà giao diện vẫn báo đã gửi.
   */
  readonly initialCooldownSec?: number;
}

/**
 * Biểu mẫu nhập mã xác minh 6 số và gửi lại mã (FR-USR-07, ADR-0040).
 *
 * Dùng chung ở bước 2 của trang đăng ký và trang `/verify-email?email=…`.
 */
export function EmailCodeForm({ email, onVerified, initialCooldownSec = 0 }: EmailCodeFormProps) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cooldown, setCooldown] = useState(initialCooldownSec);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const submitCode = useCallback(
    async (value: string) => {
      if (submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        await unwrap(api.POST('/auth/verify-email/code', { body: { email, code: value } }));
        onVerified();
      } catch (err) {
        setError(err);
      } finally {
        setSubmitting(false);
      }
    },
    [email, onVerified, submitting],
  );

  const handleOtpInput = (cells: string[]) => {
    const digits = cells.join('').replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (error) setError(null);
  };

  const handleChange = (next: string) => {
    const digits = next.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (error) setError(null);
    if (digits.length === 6) {
      void submitCode(digits);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending || submitting) return;
    setResending(true);
    setError(null);
    try {
      await unwrap(api.POST('/auth/verify-email/resend-code', { body: { email } }));
      setCode('');
      setCooldown(SPEC_CONSTRAINTS.EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC);
      message.success(t('ui.verifyCodeResent'));
    } catch (err) {
      setError(err);
    } finally {
      setResending(false);
    }
  };

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Paragraph style={{ marginBottom: 0 }}>
        {t('ui.verifyCodePrompt', { email })}
      </Typography.Paragraph>

      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <Input.OTP
          length={6}
          value={code}
          inputMode="numeric"
          formatter={(str) => str.replace(/[^0-9 ]/g, '')}
          onInput={handleOtpInput}
          onChange={handleChange}
          disabled={submitting}
        />
      </div>

      {Boolean(error) && (
        <Alert type="error" showIcon message={errorMessage(error, t)} className="login-error" />
      )}

      <Button
        block
        onClick={() => void handleResend()}
        loading={resending}
        disabled={cooldown > 0 || submitting}
      >
        {cooldown > 0
          ? t('ui.verifyCodeResendCountdown', { seconds: cooldown })
          : t('ui.verifyCodeResend')}
      </Button>
    </Space>
  );
}
