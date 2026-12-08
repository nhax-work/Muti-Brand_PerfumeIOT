/**
 * Unit test cho DefaultEmailVerificationSender (W7-23, FR-USR-07, ADR-0013, ADR-0040).
 *
 * Kiểm tra:
 *   - Gửi thư xác minh qua kênh dùng chung EMAIL_PROVIDER với tiêu đề và nội dung từ packages/i18n.
 *   - Nội dung chỉ chứa mã 6 số và số phút hết hạn EMAIL_VERIFICATION_CODE_TTL_MIN (không có link).
 *   - Không làm vỡ tiến trình đăng ký khi nhà cung cấp email gặp lỗi (resilience).
 *   - Xử lý cờ DEV_LOG_EMAIL_VERIFICATION_TOKEN ở dev.
 */

import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../apps/api/src/shared/config/index.js';
import {
  DefaultEmailVerificationSender,
  LoggingEmailVerificationSender,
} from '../../apps/api/src/modules/auth/email-verification-sender.js';
import type {
  EmailProvider,
  EmailSendOptions,
  EmailSendResult,
} from '../../apps/api/src/adapters/email/index.js';

function fakeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'development',
    port: 3000,
    databaseUrl: 'postgres://localhost:5432/test',
    jwtSecret: 'test-secret-min-32-characters-long-example',
    paymentProvider: 'mock',
    paymentWebhookSecret: null,
    payos: null,
    mqttUrl: null,
    dispenseSigningKey: null,
    swaggerEnabled: true,
    refundAccountEncKey: null,
    refundClaimTokenSecret: null,
    adminWebBaseUrl: 'https://admin.scentstation.vn',
    devLogEmailVerificationToken: false,
    constraint: (name: string) => {
      if (name === 'EMAIL_VERIFICATION_CODE_TTL_MIN') return 15;
      return 0 as never;
    },
    ...overrides,
  } as unknown as AppConfig;
}

class FakeEmailProvider implements EmailProvider {
  sentOptions: EmailSendOptions[] = [];
  shouldFail = false;
  shouldThrow = false;

  async send(options: EmailSendOptions): Promise<EmailSendResult> {
    if (this.shouldThrow) {
      throw new Error('NETWORK_TIMEOUT: Mail server did not respond');
    }
    if (this.shouldFail) {
      return {
        success: false,
        error: 'SMTP_550: Mailbox unavailable',
      };
    }
    this.sentOptions.push(options);
    return {
      success: true,
      providerMessageId: 'fake-msg-id-123',
    };
  }
}

describe('DefaultEmailVerificationSender (ADR-0040)', () => {
  it('tương thích ngược: LoggingEmailVerificationSender trỏ tới DefaultEmailVerificationSender', () => {
    expect(LoggingEmailVerificationSender).toBe(DefaultEmailVerificationSender);
  });

  it('test_FR_USR_07_sender_sends_only_6_digit_code_and_expiry_minutes', async () => {
    const config = fakeConfig();
    const provider = new FakeEmailProvider();
    const sender = new DefaultEmailVerificationSender(config, provider);

    const email = 'brand@example.com';
    const code = '084219';

    await sender.sendVerificationEmail(email, code);

    expect(provider.sentOptions).toHaveLength(1);
    const sent = provider.sentOptions[0]!;
    expect(sent.to).toBe(email);
    expect(sent.subject).toContain('ScentStation');
    expect(sent.text).toContain('Mã xác minh: 084219');
    expect(sent.text).toContain('15 phút');
    expect(sent.text).not.toContain('/verify-email?token=');
    expect(sent.html).toContain('084219');
    expect(sent.html).not.toContain('/verify-email?token=');
    expect(sent.html).not.toContain('<a ');
  });

  it('không làm hỏng đăng ký khi provider trả về thất bại (success: false)', async () => {
    const config = fakeConfig();
    const provider = new FakeEmailProvider();
    provider.shouldFail = true;
    const sender = new DefaultEmailVerificationSender(config, provider);

    await expect(
      sender.sendVerificationEmail('fail@example.com', '123456'),
    ).resolves.toBeUndefined();
  });

  it('không làm hỏng đăng ký khi provider ném lỗi ngoại lệ mạng', async () => {
    const config = fakeConfig();
    const provider = new FakeEmailProvider();
    provider.shouldThrow = true;
    const sender = new DefaultEmailVerificationSender(config, provider);

    await expect(
      sender.sendVerificationEmail('error@example.com', '123456'),
    ).resolves.toBeUndefined();
  });

  it('hoạt động êm dịu khi không cấu hình emailProvider', async () => {
    const config = fakeConfig();
    const sender = new DefaultEmailVerificationSender(config, undefined);

    await expect(
      sender.sendVerificationEmail('nobackend@example.com', '123456'),
    ).resolves.toBeUndefined();
  });

  it('in mã 6 số ra log console khi bật cờ DEV_LOG_EMAIL_VERIFICATION_TOKEN ở môi trường dev', async () => {
    const config = fakeConfig({ devLogEmailVerificationToken: true, env: 'development' });
    const provider = new FakeEmailProvider();
    const sender = new DefaultEmailVerificationSender(config, provider);

    const logSpy = vi.spyOn(
      (sender as unknown as { logger: { log: (msg: string) => void } }).logger,
      'log',
    );

    await sender.sendVerificationEmail('brand@example.com', '654321');

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('654321'));
  });
});
