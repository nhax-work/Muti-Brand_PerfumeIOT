/**
 * Cổng gửi email xác minh (FR-USR-07, ADR-0013, ADR-0040, W7-23).
 *
 * Tách biệt interface để:
 *   - Production / Dev: gửi qua mailer dùng chung (EMAIL_PROVIDER) hoặc in console nếu bật cờ dev.
 *   - Test / Integration: cắm test double lấy mã 6 số mà không qua cờ dev hay mock private method.
 */

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { EMAIL_PROVIDER, renderEmail, type EmailProvider } from '../../adapters/email/index.js';

export interface EmailVerificationSender {
  sendVerificationEmail(email: string, code: string): Promise<void>;
}

export const EMAIL_VERIFICATION_SENDER = Symbol('EMAIL_VERIFICATION_SENDER');

@Injectable()
export class DefaultEmailVerificationSender implements EmailVerificationSender {
  private readonly logger = new Logger('EmailVerification');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional()
    @Inject(EMAIL_PROVIDER)
    private readonly emailProvider?: EmailProvider,
  ) {}

  async sendVerificationEmail(email: string, code: string): Promise<void> {
    // Chỉ log ra console khi bật cờ chuyên dụng ở dev và KHÔNG phải môi trường test
    if (this.config.devLogEmailVerificationToken && this.config.env !== 'test') {
      this.logger.log(`[DEV] Mã xác minh email cho ${email}: ${code}`);
    }

    if (!this.emailProvider) {
      return;
    }

    const minutes = this.config.constraint('EMAIL_VERIFICATION_CODE_TTL_MIN');
    const locale = DEFAULT_LOCALE;
    const subject = translate(locale, 'auth.verificationEmailSubject');
    const { text, html } = renderEmail({
      locale,
      eyebrow: translate(locale, 'auth.verificationEmailEyebrow'),
      heading: translate(locale, 'auth.verificationEmailHeading'),
      greeting: translate(locale, 'common.emailGreetingPartner'),
      paragraphs: [translate(locale, 'auth.verificationEmailIntro')],
      code,
      notes: [
        translate(locale, 'auth.verificationEmailCodeExpiry', { minutes }),
        translate(locale, 'auth.verificationEmailIgnore'),
      ],
    });

    try {
      const result = await this.emailProvider.send({
        to: email,
        subject,
        text,
        html,
      });

      if (!result.success) {
        this.logger.warn(`Gửi email xác minh thất bại cho ${email}: ${result.error}`);
      }
    } catch (err: unknown) {
      // Gửi lỗi thì chỉ ghi log cảnh báo, không làm hỏng đăng ký (W7-23)
      this.logger.warn(
        `Ngoại lệ khi gửi email xác minh cho ${email}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

/** Tương thích ngược với tên cũ */
export { DefaultEmailVerificationSender as LoggingEmailVerificationSender };
