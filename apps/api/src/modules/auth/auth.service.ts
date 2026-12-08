/**
 * Nghiệp vụ xác thực: đăng nhập, làm mới, đăng xuất, xác thực lại, thu hồi quyền truy cập.
 *
 * KHÔNG biết gì về HTTP (QT2, ADR-0003): nhận dữ liệu thuần, trả dữ liệu thuần, báo lỗi bằng
 * AppError. Địa chỉ IP và user-agent được tầng HTTP trích ra rồi truyền vào như tham số thường.
 * Nhờ vậy unit test khởi tạo service trực tiếp với các phụ thuộc giả, không cần dựng server.
 */

import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type {
  BrandRegistered,
  BrandRegistration,
  CurrentUser,
  TokenPair,
} from '@scentstation/contracts';
import { AuditService } from '../../shared/audit/index.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config/index.js';
import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';
import { AppError, invalidField } from '../../shared/errors/index.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { PerMinuteRateLimiter } from '../../shared/http/rate-limiter.js';
import type { RequestOrigin } from '../../shared/http/request-origin.js';
import {
  AuthQueries,
  LOGIN_FAILED,
  LOGIN_REJECTED_LOCKED,
  LOGIN_REJECTED_UNVERIFIED,
  LOGIN_SUCCEEDED,
  PASSWORD_RESET,
  type PrincipalRow,
} from './auth.queries.js';
import {
  burnPasswordCheck,
  generateTemporaryPassword,
  hashPassword,
  verifyPassword,
} from './password.js';
import {
  canHoldSession,
  PrincipalLoader,
  toAuthenticatedUser,
  type AuthenticatedUser,
} from './principal.loader.js';
import {
  EMAIL_VERIFICATION_SENDER,
  type EmailVerificationSender,
} from './email-verification-sender.js';
import { BRAND_SIGNUP_LISTENER, type BrandSignupListener } from './brand-signup-listener.js';
import { PASSWORD_RESET_SENDER, type PasswordResetSender } from './password-reset-sender.js';
import { TOKEN_SERVICE } from './auth.tokens.provider.js';
import {
  hashRefreshToken,
  hashVerificationCode,
  hashVerificationToken,
  newRefreshToken,
  newVerificationCode,
  newVerificationToken,
  verifyVerificationCodeHash,
  type TokenService,
} from './tokens.js';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

type Queries = Pick<
  AuthQueries,
  | 'findUserForLogin'
  | 'findPasswordHash'
  | 'recentLoginOutcomes'
  | 'loadPrincipal'
  | 'createSession'
  | 'findSessionByTokenHash'
  | 'rotateSession'
  | 'revokeSession'
  | 'revokeAllSessions'
  | 'bumpPermissionVersion'
  | 'touchLastLogin'
  | 'setPassword'
  | 'emailExists'
  | 'brandCodeExists'
  | 'registerBrandAndAdmin'
  | 'isEmailVerificationPending'
  | 'findEmailVerificationByTokenHash'
  | 'findEmailVerificationByEmail'
  | 'findEmailVerificationByUser'
  | 'markEmailVerified'
  | 'attemptVerificationCode'
  | 'replaceEmailVerificationCode'
  | 'upsertPasswordResetToken'
  | 'findPasswordResetByTokenHash'
  | 'consumePasswordResetToken'
>;

/** Trạng thái được tự lấy lại mật khẩu — DISABLED và LOCKED là khóa có chủ ý (ADR-0030). */
const RESETTABLE_STATUSES: ReadonlySet<string> = new Set(['ACTIVE', 'INVITED']);

type Loader = Pick<PrincipalLoader, 'invalidateUser' | 'invalidateSession'>;
type Audit = Pick<AuditService, 'log'>;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');
  /** FR-USR-06: theo IP. */
  private readonly registerLimiter: PerMinuteRateLimiter;
  /** FR-USR-07: gửi lại mã, theo tài khoản — dùng chung ngưỡng với đăng ký. */
  private readonly resendLimiter: PerMinuteRateLimiter;
  /** FR-AUTH-13: theo IP (chặn dò email) và theo email (chặn dội thư vào một hòm). */
  private readonly resetIpLimiter: PerMinuteRateLimiter;
  private readonly resetEmailLimiter: PerMinuteRateLimiter;
  /** FR-USR-07 (ADR-0040): giới hạn thử mã 6 số và gửi lại mã công khai theo IP. */
  private readonly verifyCodeLimiter: PerMinuteRateLimiter;
  private readonly resendCodeIpLimiter: PerMinuteRateLimiter;

  constructor(
    @Inject(AuthQueries) private readonly queries: Queries,
    @Inject(AuditService) private readonly audit: Audit,
    @Inject(PrincipalLoader) private readonly loader: Loader,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(EMAIL_VERIFICATION_SENDER)
    private emailSender?: EmailVerificationSender,
    @Optional()
    @Inject(BRAND_SIGNUP_LISTENER)
    private readonly signupListener?: BrandSignupListener,
    @Optional()
    @Inject(PASSWORD_RESET_SENDER)
    private readonly resetSender?: PasswordResetSender,
  ) {
    const limit = () => config.constraint('BRAND_REGISTER_RATE_LIMIT_PER_MIN');
    this.registerLimiter = new PerMinuteRateLimiter(clock, limit);
    this.resendLimiter = new PerMinuteRateLimiter(clock, limit);
    const resetLimit = () => config.constraint('PASSWORD_RESET_RATE_LIMIT_PER_MIN');
    this.resetIpLimiter = new PerMinuteRateLimiter(clock, resetLimit);
    this.resetEmailLimiter = new PerMinuteRateLimiter(clock, resetLimit);
    this.verifyCodeLimiter = new PerMinuteRateLimiter(clock, resetLimit);
    this.resendCodeIpLimiter = new PerMinuteRateLimiter(clock, resetLimit);
  }

  setEmailSender(sender?: EmailVerificationSender): void {
    this.emailSender = sender;
  }

  /**
   * FR-AUTH-01, FR-AUTH-02, FR-AUTH-03, FR-AUD-01.
   *
   * Thứ tự kiểm tra có chủ ý:
   *   1. Tìm tài khoản. Không có thì VẪN chạy argon2 (burnPasswordCheck) rồi mới báo lỗi, để thời
   *      gian phản hồi không tiết lộ email nào tồn tại (AC2).
   *   2. Kiểm khóa TRƯỚC khi kiểm mật khẩu — tài khoản đang khóa bị từ chối kể cả khi nhập đúng
   *      mật khẩu (FR-AUTH-03 AC1).
   *   3. Kiểm mật khẩu.
   *   4. Kiểm trạng thái sau cùng, và trả cùng INVALID_CREDENTIALS như sai mật khẩu, để không lộ
   *      tài khoản nào bị vô hiệu hóa.
   *
   * Tài khoản INVITED đăng nhập được — mật khẩu tạm là cách duy nhất để vào đổi mật khẩu — nhưng
   * CurrentUser trả về có mustChangePassword = true và AccessGuard chặn mọi thao tác khác (ADR-0004).
   */
  async login(email: string, password: string, origin: RequestOrigin): Promise<TokenPair> {
    const user = await this.queries.findUserForLogin(email);

    if (!user) {
      await burnPasswordCheck(password);
      await this.audit.log({
        actorType: 'ANONYMOUS',
        action: LOGIN_FAILED,
        targetType: 'user',
        sourceIp: origin.ip,
        userAgent: origin.userAgent,
        metadata: { email, reason: 'unknown_email' },
      });
      throw new AppError('INVALID_CREDENTIALS', 'auth.invalidCredentials');
    }

    const base = {
      actorType: 'ANONYMOUS' as const,
      brandId: user.brandId,
      targetType: 'user',
      targetId: user.id,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
    };

    if (user.status === 'LOCKED' || (await this.isTemporarilyLocked(user.id))) {
      await this.audit.log({ ...base, action: LOGIN_REJECTED_LOCKED, severity: 'WARNING' });
      throw new AppError('ACCOUNT_LOCKED', 'auth.accountLocked');
    }

    if (!(await verifyPassword(user.passwordHash, password))) {
      await this.audit.log({
        ...base,
        action: LOGIN_FAILED,
        metadata: { reason: 'wrong_password' },
      });
      throw new AppError('INVALID_CREDENTIALS', 'auth.invalidCredentials');
    }

    if (!canHoldSession(user.status)) {
      await this.audit.log({
        ...base,
        action: LOGIN_FAILED,
        metadata: { reason: `status_${user.status.toLowerCase()}` },
      });
      throw new AppError('INVALID_CREDENTIALS', 'auth.invalidCredentials');
    }

    // ADR-0040: tài khoản tự đăng ký chưa xác minh email bị chặn đăng nhập sau khi đã kiểm đúng
    // mật khẩu và trạng thái — không lộ trạng thái email khi sai mật khẩu, không tăng bộ đếm khóa.
    if (await this.queries.isEmailVerificationPending(user.id)) {
      await this.audit.log({ ...base, action: LOGIN_REJECTED_UNVERIFIED, severity: 'WARNING' });
      throw new AppError('EMAIL_NOT_VERIFIED', 'auth.emailNotVerified');
    }

    const now = this.clock.now();
    const refreshToken = newRefreshToken();
    const sessionId = await this.queries.createSession({
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(now.getTime() + this.refreshTtlMs()),
      ipAddress: origin.ip,
      userAgent: origin.userAgent,
    });
    await this.queries.touchLastLogin(user.id, now);
    await this.audit.log({ ...base, actorType: 'USER', actorId: user.id, action: LOGIN_SUCCEEDED });

    const row = await this.queries.loadPrincipal(user.id);
    if (!row) throw new AppError('UNAUTHENTICATED', 'auth.sessionExpired');
    return this.tokenPair(row, sessionId, refreshToken);
  }

  /** FR-AUTH-02 AC3/AC4. Xoay vòng refresh token: token cũ mất hiệu lực ngay khi dùng. */
  async refresh(refreshToken: string): Promise<TokenPair> {
    const now = this.clock.now();
    const session = await this.queries.findSessionByTokenHash(hashRefreshToken(refreshToken));
    if (!session || session.revokedAt !== null || session.expiresAt <= now) {
      throw new AppError('UNAUTHENTICATED', 'auth.invalidRefreshToken');
    }

    // Kiểm trạng thái tài khoản TRƯỚC khi xoay vòng: yêu cầu bị từ chối thì không được làm thay
    // đổi gì trên phiên.
    const row = await this.queries.loadPrincipal(session.userId);
    if (!row || !canHoldSession(row.status)) {
      throw new AppError('UNAUTHENTICATED', 'auth.invalidRefreshToken');
    }

    const nextToken = newRefreshToken();
    await this.queries.rotateSession(session.id, hashRefreshToken(nextToken), now);
    return this.tokenPair(row, session.id, nextToken);
  }

  /** FR-AUTH-04: thu hồi đúng phiên hiện tại, các phiên khác của cùng người dùng không bị ảnh hưởng. */
  async logout(user: AuthenticatedUser, origin: RequestOrigin): Promise<void> {
    await this.queries.revokeSession(user.sessionId, this.clock.now());
    this.loader.invalidateSession(user.userId, user.sessionId);
    await this.audit.log({
      actorType: 'USER',
      actorId: user.userId,
      brandId: user.brandId,
      action: 'auth.logout',
      targetType: 'user',
      targetId: user.userId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
    });
  }

  /** FR-AUTH-09: đổi mật khẩu nhập lại lấy một reauth token sống REAUTH_TOKEN_TTL_SEC. */
  async reauthenticate(
    user: AuthenticatedUser,
    password: string,
    origin: RequestOrigin,
  ): Promise<{ reauthToken: string; expiresIn: number }> {
    const passwordHash = await this.queries.findPasswordHash(user.userId);
    const ok = passwordHash !== undefined && (await verifyPassword(passwordHash, password));
    await this.audit.log({
      actorType: 'USER',
      actorId: user.userId,
      brandId: user.brandId,
      action: ok ? 'auth.reauth.succeeded' : 'auth.reauth.failed',
      targetType: 'user',
      targetId: user.userId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
      severity: ok ? 'INFO' : 'WARNING',
    });
    if (!ok) throw new AppError('INVALID_CREDENTIALS', 'auth.wrongPassword');
    return {
      reauthToken: this.tokens.signReauth(user.userId),
      expiresIn: this.tokens.reauthTokenTtlSec,
    };
  }

  /**
   * ADR-0004: người dùng tự đổi mật khẩu. INVITED chuyển thành ACTIVE.
   *
   * Đổi xong thì thu hồi MỌI phiên, kể cả phiên đang gọi: ai đó biết mật khẩu cũ và đang giữ một
   * phiên khác thì phải bị đẩy ra. Người dùng đăng nhập lại bằng mật khẩu mới.
   */
  async changePassword(
    user: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
    origin: RequestOrigin,
  ): Promise<void> {
    const passwordHash = await this.queries.findPasswordHash(user.userId);
    const ok = passwordHash !== undefined && (await verifyPassword(passwordHash, currentPassword));
    if (!ok) {
      await this.audit.log({
        actorType: 'USER',
        actorId: user.userId,
        brandId: user.brandId,
        action: 'auth.password.change_failed',
        targetType: 'user',
        targetId: user.userId,
        sourceIp: origin.ip,
        userAgent: origin.userAgent,
        severity: 'WARNING',
      });
      throw new AppError('INVALID_CREDENTIALS', 'auth.wrongCurrentPassword');
    }
    if (currentPassword === newPassword) {
      throw new AppError('VALIDATION_ERROR', 'auth.newPasswordMustDiffer', undefined, {
        fields: [
          {
            path: 'newPassword',
            rule: 'custom',
            messageKey: 'auth.newPasswordSameAsCurrent',
            message: translate(DEFAULT_LOCALE, 'auth.newPasswordSameAsCurrent'),
          },
        ],
      });
    }

    await this.queries.setPassword(user.userId, await hashPassword(newPassword), 'ACTIVE');
    await this.revokeAllAccess(user.userId);
    await this.audit.log({
      actorType: 'USER',
      actorId: user.userId,
      brandId: user.brandId,
      action: 'auth.password.changed',
      targetType: 'user',
      targetId: user.userId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
    });
  }

  /**
   * FR-USR-04 + ADR-0004: cấp mật khẩu tạm mới, đưa tài khoản về INVITED, thu hồi mọi phiên.
   *
   * Trả mật khẩu tạm dạng gốc để gọi viên trả về cho Super Admin ĐÚNG MỘT LẦN. Hàm này không ghi
   * audit — người gọi ghi, và KHÔNG được đưa mật khẩu tạm vào bản ghi audit.
   */
  async resetToTemporaryPassword(userId: string): Promise<string> {
    const temporaryPassword = generateTemporaryPassword();
    await this.queries.setPassword(userId, await hashPassword(temporaryPassword), 'INVITED');
    await this.revokeAllAccess(userId);
    return temporaryPassword;
  }

  /**
   * FR-AUTH-10, FR-AUTH-11: cắt mọi quyền truy cập đang có của một người dùng.
   *
   * Hai việc, đều cần: thu hồi mọi refresh session (không làm mới được nữa) VÀ tăng
   * permission_version (access token đang lưu hành chết trong tối đa SESSION_REVOKE_MAX_SEC).
   * Chỉ làm việc thứ nhất thì access token còn sống thêm tới ACCESS_TOKEN_TTL_MIN.
   */
  async revokeAllAccess(userId: string): Promise<void> {
    await this.queries.bumpPermissionVersion(userId);
    await this.queries.revokeAllSessions(userId, this.clock.now());
    this.loader.invalidateUser(userId);
  }

  toCurrentUser(user: AuthenticatedUser): CurrentUser {
    return {
      id: user.userId,
      email: user.email,
      fullName: user.fullName,
      brandId: user.brandId,
      roles: [...user.roles],
      permissions: [...user.permissions].sort(),
      mustChangePassword: user.mustChangePassword,
      emailVerificationPending: user.emailVerificationPending,
    };
  }

  /**
   * FR-USR-06, FR-AUTH-05 (ADR-0013, ADR-0040): thương hiệu tự đăng ký — tạo Brand ACTIVE kèm tài
   * khoản Brand Admin ACTIVE; sinh mã xác minh 6 số trong cùng transaction. Tài khoản chỉ đăng nhập
   * được sau khi xác minh email.
   */
  async registerBrand(input: BrandRegistration, origin: RequestOrigin): Promise<BrandRegistered> {
    const clientIp = origin.ip ?? 'unknown';
    if (!this.registerLimiter.tryAcquire(clientIp)) {
      throw new AppError('RATE_LIMITED', 'auth.registerRateLimited');
    }

    if (await this.queries.emailExists(input.email)) {
      throw invalidField('email', 'usr.emailTaken');
    }

    // Sinh brandCode tự động từ brandName
    let baseCode = input.brandName
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30);
    if (!baseCode) baseCode = 'BRAND';

    let brandCode = baseCode;
    let counter = 1;
    while (await this.queries.brandCodeExists(brandCode)) {
      brandCode = `${baseCode.slice(0, 24)}_${counter++}`;
    }

    const now = this.clock.now();
    const passwordHash = await hashPassword(input.password);
    const verificationId = randomUUID();
    const code = newVerificationCode();
    const result = await this.queries.registerBrandAndAdmin({
      brandName: input.brandName,
      brandCode,
      email: input.email,
      fullName: input.fullName,
      passwordHash,
      verificationId,
      codeHash: hashVerificationCode(verificationId, code),
      codeExpiresAt: this.verificationCodeExpiry(now),
      now,
    });

    await this.audit.log({
      actorType: 'ANONYMOUS',
      action: 'auth.brand.registered',
      targetType: 'brand',
      targetId: result.brandId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
      metadata: { brandCode, email: result.email, userId: result.userId },
    });

    await this.emailSender?.sendVerificationEmail(input.email, code);

    return result;
  }

  /**
   * FR-USR-07 (ADR-0013, legacy trước ADR-0040): xác minh qua token liên kết cũ nếu còn tồn tại
   * và còn hạn.
   */
  async verifyEmail(token: string): Promise<void> {
    const record = await this.queries.findEmailVerificationByTokenHash(
      hashVerificationToken(token),
    );
    if (!record) {
      throw new AppError('VALIDATION_ERROR', 'auth.invalidVerificationToken');
    }
    if (record.verifiedAt !== null) return;

    const now = this.clock.now();
    if (!record.expiresAt || record.expiresAt <= now) {
      throw new AppError('VALIDATION_ERROR', 'auth.verificationTokenExpired');
    }

    await this.queries.markEmailVerified(record.id, now);
    await this.afterEmailVerified(record.userId, record.email, now);
  }

  /**
   * FR-USR-07 (ADR-0040): xác minh email bằng mã 6 số.
   *
   * - Email không tồn tại/không cần xác minh và mã sai trả cùng một thông báo lỗi trên trường `code`
   *   để không lộ email đã đăng ký.
   * - Đã xác minh rồi → trả thành công (idempotent).
   * - Kiểm mã, tăng bộ đếm sai và ghi xác minh trong một transaction `FOR UPDATE`; đạt ngưỡng tối đa
   *   thì hủy mã.
   */
  async verifyEmailCode(email: string, code: string, origin: RequestOrigin): Promise<void> {
    if (!this.verifyCodeLimiter.tryAcquire(origin.ip ?? 'unknown')) {
      throw new AppError('RATE_LIMITED', 'auth.verifyCodeRateLimited');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const record = await this.queries.findEmailVerificationByEmail(normalizedEmail);
    if (!record) {
      throw invalidField('code', 'auth.invalidVerificationCode');
    }
    if (record.verifiedAt !== null) return;

    const now = this.clock.now();
    const outcome = await this.queries.attemptVerificationCode(
      record.id,
      (codeHash) => verifyVerificationCodeHash(record.id, code, codeHash),
      this.config.constraint('EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS'),
      now,
    );
    switch (outcome) {
      case 'ALREADY_VERIFIED':
        return;
      case 'EXPIRED':
        throw invalidField('code', 'auth.verificationCodeExpired');
      case 'LOCKED':
        throw invalidField('code', 'auth.verificationCodeLocked');
      case 'WRONG':
        throw invalidField('code', 'auth.invalidVerificationCode');
      case 'VERIFIED':
        await this.afterEmailVerified(record.userId, record.email, now);
    }
  }

  /**
   * FR-USR-07 (ADR-0040): gửi lại mã 6 số theo email (công khai). Luôn trả 204 dù email không tồn
   * tại, đã xác minh, hay chưa hết cooldown để tránh dò email và chống gửi dồn dập.
   */
  async resendVerificationCode(email: string, origin: RequestOrigin): Promise<void> {
    if (!this.resendCodeIpLimiter.tryAcquire(origin.ip ?? 'unknown')) {
      throw new AppError('RATE_LIMITED', 'auth.registerRateLimited');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const record = await this.queries.findEmailVerificationByEmail(normalizedEmail);
    if (!record || record.verifiedAt !== null) return;

    const now = this.clock.now();
    const cooldownMs = this.config.constraint('EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC') * 1_000;
    if (now.getTime() - record.lastSentAt.getTime() < cooldownMs) return;

    const code = newVerificationCode();
    await this.queries.replaceEmailVerificationCode(
      record.id,
      hashVerificationCode(record.id, code),
      this.verificationCodeExpiry(now),
      now,
    );

    await this.audit.log({
      actorType: 'ANONYMOUS',
      action: 'auth.email.verification_resent',
      targetType: 'user',
      targetId: record.userId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
      metadata: { email: record.email },
    });

    await this.emailSender?.sendVerificationEmail(record.email, code);
  }

  /**
   * FR-USR-07: sinh mã 6 số mới thay mã cũ cho tài khoản đang đăng nhập. Tài khoản không cần xác
   * minh (không có dòng) hoặc đã xác minh → không làm gì.
   */
  async resendVerification(actor: AuthenticatedUser, origin: RequestOrigin): Promise<void> {
    if (!this.resendLimiter.tryAcquire(actor.userId)) {
      throw new AppError('RATE_LIMITED', 'auth.registerRateLimited');
    }

    const record = await this.queries.findEmailVerificationByUser(actor.userId);
    if (!record || record.verifiedAt !== null) return;

    const now = this.clock.now();
    const code = newVerificationCode();
    await this.queries.replaceEmailVerificationCode(
      record.id,
      hashVerificationCode(record.id, code),
      this.verificationCodeExpiry(now),
      now,
    );

    await this.audit.log({
      actorType: 'USER',
      actorId: actor.userId,
      action: 'auth.email.verification_resent',
      targetType: 'user',
      targetId: actor.userId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
      metadata: { email: record.email },
    });

    await this.emailSender?.sendVerificationEmail(record.email, code);
  }

  /** Việc làm sau khi đã ghi `verified_at` — dùng chung cho xác minh qua liên kết cũ và mã 6 số. */
  private async afterEmailVerified(userId: string, email: string, now: Date): Promise<void> {
    // Phiên đang mở của tài khoản phải thấy ngay emailVerificationPending = false (ADR-0021).
    this.loader.invalidateUser(userId);
    await this.audit.log({
      actorType: 'USER',
      actorId: userId,
      action: 'auth.email.verified',
      targetType: 'user',
      targetId: userId,
      metadata: { email },
    });

    // Báo Super Admin có thương hiệu mới. Xác minh đã ghi xong — lỗi báo tin chỉ ghi log.
    try {
      await this.signupListener?.onBrandEmailVerified(userId, now);
    } catch (err: unknown) {
      this.logger.warn(`Không báo được thương hiệu mới đăng ký: ${String(err)}`);
    }
  }

  /**
   * FR-AUTH-13 (ADR-0030): gửi liên kết đặt lại mật khẩu. Không ném lỗi theo tài khoản — email không
   * có thật, tài khoản bị khóa và tài khoản hợp lệ cho cùng một kết quả, để không lộ email nào có
   * tài khoản. Chỉ vượt giới hạn tần suất mới trả lỗi.
   */
  async requestPasswordReset(email: string, origin: RequestOrigin): Promise<void> {
    const normalized = email.trim().toLowerCase();
    if (
      !this.resetIpLimiter.tryAcquire(origin.ip ?? 'unknown') ||
      !this.resetEmailLimiter.tryAcquire(normalized)
    ) {
      throw new AppError('RATE_LIMITED', 'auth.passwordResetRateLimited');
    }

    const user = await this.queries.findUserForLogin(normalized);
    if (!user || !RESETTABLE_STATUSES.has(user.status)) return;

    const now = this.clock.now();
    const ttlMs = this.config.constraint('PASSWORD_RESET_TOKEN_TTL_MIN') * MS_PER_MINUTE;
    const rawToken = newVerificationToken();
    await this.queries.upsertPasswordResetToken(
      user.id,
      hashVerificationToken(rawToken),
      new Date(now.getTime() + ttlMs),
      now,
    );
    await this.audit.log({
      actorType: 'ANONYMOUS',
      brandId: user.brandId,
      action: 'auth.password.reset_requested',
      targetType: 'user',
      targetId: user.id,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
    });
    // Không chờ gửi xong: thời gian trả lời không được để lộ email có tài khoản. Cổng gửi tự bắt lỗi.
    void this.resetSender?.sendPasswordResetEmail(user.email, rawToken);
  }

  /**
   * FR-AUTH-13 (ADR-0030): mã đúng, còn hạn, chưa dùng và tài khoản còn ACTIVE/INVITED → đặt mật khẩu
   * mới, tài khoản về ACTIVE, thu hồi mọi phiên. Mọi trường hợp khác cùng một lỗi VALIDATION_ERROR.
   */
  async resetPassword(token: string, newPassword: string, origin: RequestOrigin): Promise<void> {
    const record = await this.queries.findPasswordResetByTokenHash(hashVerificationToken(token));
    const now = this.clock.now();
    if (
      !record ||
      record.usedAt !== null ||
      record.expiresAt <= now ||
      !RESETTABLE_STATUSES.has(record.userStatus) ||
      !(await this.queries.consumePasswordResetToken(record.id, now))
    ) {
      throw new AppError('VALIDATION_ERROR', 'auth.invalidResetToken');
    }

    await this.queries.setPassword(record.userId, await hashPassword(newPassword), 'ACTIVE');
    await this.revokeAllAccess(record.userId);
    await this.audit.log({
      actorType: 'USER',
      actorId: record.userId,
      brandId: record.brandId,
      action: PASSWORD_RESET,
      targetType: 'user',
      targetId: record.userId,
      sourceIp: origin.ip,
      userAgent: origin.userAgent,
    });
  }

  private verificationCodeExpiry(now: Date): Date {
    const ttlMin = this.config.constraint('EMAIL_VERIFICATION_CODE_TTL_MIN');
    return new Date(now.getTime() + ttlMin * MS_PER_MINUTE);
  }

  /**
   * FR-AUTH-03: khóa khi LOGIN_LOCKOUT_ATTEMPTS lần gần nhất đều sai VÀ lần sai gần nhất còn trong
   * LOGIN_LOCKOUT_MIN.
   *
   * Đếm từ audit_logs thay vì thêm cột bộ đếm vào bảng users: FR-AUD-01 vốn đã bắt ghi mọi lần
   * đăng nhập, nên dữ liệu có sẵn, không phải đổi lược đồ đã đóng băng, và sống qua lần khởi động
   * lại mà không cần Redis.
   *
   * "Liên tiếp" được bảo đảm tự nhiên: chỉ cần một lần thành công lọt vào cửa sổ là không khóa
   * (AC3). Đếm theo tài khoản chứ không theo IP (AC4).
   */
  private async isTemporarilyLocked(userId: string): Promise<boolean> {
    const attempts = this.config.constraint('LOGIN_LOCKOUT_ATTEMPTS');
    const windowMs = this.config.constraint('LOGIN_LOCKOUT_MIN') * MS_PER_MINUTE;
    const outcomes = await this.queries.recentLoginOutcomes(userId, attempts);
    const newest = outcomes[0];
    if (!newest || outcomes.length < attempts) return false;
    if (!outcomes.every((o) => o.action === LOGIN_FAILED)) return false;
    return this.clock.now().getTime() - newest.at.getTime() < windowMs;
  }

  private tokenPair(row: PrincipalRow, sessionId: string, refreshToken: string): TokenPair {
    return {
      accessToken: this.tokens.signAccess({
        sub: row.id,
        sid: sessionId,
        pv: row.permissionVersion,
      }),
      refreshToken,
      expiresIn: this.tokens.accessTokenTtlSec,
      user: this.toCurrentUser(toAuthenticatedUser(row, sessionId)),
    };
  }

  private refreshTtlMs(): number {
    return this.config.constraint('REFRESH_TOKEN_TTL_DAYS') * MS_PER_DAY;
  }
}
