/**
 * Truy vấn của module auth. Chỉ module auth được import file này (QT3, ADR-0003) — module khác gọi
 * qua `AuthService` hoặc các hàm xuất ở `index.ts`.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { RoleCode } from '@scentstation/contracts';
import { DATABASE, type Database } from '../../shared/db/index.js';

export const LOGIN_SUCCEEDED = 'auth.login.succeeded';
export const LOGIN_FAILED = 'auth.login.failed';
/** Lần thử trong lúc đang bị khóa. KHÔNG tính vào chuỗi sai liên tiếp — xem AuthService.login. */
export const LOGIN_REJECTED_LOCKED = 'auth.login.locked';
/** Từ chối đăng nhập vì tài khoản tự đăng ký chưa xác minh email (ADR-0040). Không tính vào chuỗi khóa. */
export const LOGIN_REJECTED_UNVERIFIED = 'auth.login.rejected_unverified';
/**
 * Đặt lại mật khẩu qua email (ADR-0030). Nằm trong chuỗi đếm của FR-AUTH-03 để ngắt chuỗi đăng nhập
 * sai liên tiếp — người vừa đặt lại mật khẩu không phải chờ hết thời gian khóa.
 */
export const PASSWORD_RESET = 'auth.password.reset';

export type UserStatus = 'INVITED' | 'ACTIVE' | 'LOCKED' | 'DISABLED';

export interface LoginUserRow {
  readonly id: string;
  readonly brandId: string | null;
  readonly email: string;
  readonly fullName: string;
  readonly passwordHash: string;
  readonly status: UserStatus;
  readonly permissionVersion: number;
}

export interface PrincipalScopeRow {
  readonly type: string;
  readonly id: string | null;
}

export interface PrincipalRow {
  readonly id: string;
  readonly brandId: string | null;
  readonly email: string;
  readonly fullName: string;
  readonly status: UserStatus;
  readonly permissionVersion: number;
  readonly roles: RoleCode[];
  readonly permissions: string[];
  readonly scopes: PrincipalScopeRow[];
  /** Có dòng email_verifications chưa xác minh — điều kiện của EMAIL_NOT_VERIFIED (ADR-0021). */
  readonly emailVerificationPending: boolean;
}

export interface SessionRow {
  readonly id: string;
  readonly userId: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
}

@Injectable()
export class AuthQueries {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findUserForLogin(email: string): Promise<LoginUserRow | undefined> {
    // users.email là citext nên so sánh không phân biệt hoa thường ngay trong CSDL.
    const row = await this.db
      .selectFrom('users')
      .select([
        'id',
        'brand_id',
        'email',
        'full_name',
        'password_hash',
        'status',
        'permission_version',
      ])
      .where('email', '=', email)
      .executeTakeFirst();
    if (!row) return undefined;
    return {
      id: row.id,
      brandId: row.brand_id,
      email: row.email,
      fullName: row.full_name,
      passwordHash: row.password_hash,
      status: row.status,
      permissionVersion: row.permission_version,
    };
  }

  /** Băm mật khẩu hiện tại — dùng khi xác thực lại (FR-AUTH-09). */
  async findPasswordHash(userId: string): Promise<string | undefined> {
    const row = await this.db
      .selectFrom('users')
      .select('password_hash')
      .where('id', '=', userId)
      .executeTakeFirst();
    return row?.password_hash;
  }

  /**
   * Các kết quả đăng nhập gần nhất của một tài khoản, mới nhất trước.
   *
   * Chỉ lấy thành công và thất bại; bỏ qua các lần bị từ chối vì đang khóa, để lần thử trong lúc
   * khóa không kéo dài thời gian khóa.
   */
  async recentLoginOutcomes(
    userId: string,
    limit: number,
  ): Promise<{ action: string; at: Date }[]> {
    const rows = await this.db
      .selectFrom('audit_logs')
      .select(['action', 'occurred_at'])
      .where('target_type', '=', 'user')
      .where('target_id', '=', userId)
      .where('action', 'in', [LOGIN_SUCCEEDED, LOGIN_FAILED, PASSWORD_RESET])
      .orderBy('occurred_at', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => ({ action: r.action, at: new Date(r.occurred_at) }));
  }

  async loadPrincipal(userId: string): Promise<PrincipalRow | undefined> {
    const rows = await this.db
      .selectFrom('users as u')
      .leftJoin('user_roles as ur', 'ur.user_id', 'u.id')
      .leftJoin('roles as r', 'r.id', 'ur.role_id')
      .leftJoin('role_permissions as rp', 'rp.role_id', 'r.id')
      .leftJoin('permissions as p', 'p.id', 'rp.permission_id')
      .select((eb) => [
        'u.id',
        'u.brand_id',
        'u.email',
        'u.full_name',
        'u.status',
        'u.permission_version',
        'r.code as role_code',
        'p.code as permission_code',
        'ur.scope_type',
        'ur.scope_id',
        // Cùng điều kiện chặn tạo phiên thanh toán thuê slot (FR-USR-07); không có dòng = không cần xác minh.
        eb
          .exists(
            eb
              .selectFrom('email_verifications as ev')
              .select('ev.id')
              .whereRef('ev.user_id', '=', 'u.id')
              .where('ev.verified_at', 'is', null),
          )
          .as('email_verification_pending'),
      ])
      .where('u.id', '=', userId)
      .execute();

    const first = rows[0];
    if (!first) return undefined;

    const roles = new Set<RoleCode>();
    const permissions = new Set<string>();
    const scopes = new Map<string, PrincipalScopeRow>();
    for (const row of rows) {
      if (row.role_code) roles.add(row.role_code as RoleCode);
      if (row.permission_code) permissions.add(row.permission_code);
      if (row.scope_type) {
        const key = `${row.scope_type}:${row.scope_id ?? '-'}`;
        scopes.set(key, { type: row.scope_type, id: row.scope_id });
      }
    }

    return {
      id: first.id,
      brandId: first.brand_id,
      email: first.email,
      fullName: first.full_name,
      status: first.status,
      permissionVersion: first.permission_version,
      roles: [...roles],
      permissions: [...permissions],
      scopes: [...scopes.values()],
      emailVerificationPending: Boolean(first.email_verification_pending),
    };
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    ipAddress: string | null;
    userAgent: string | null;
  }): Promise<string> {
    const row = await this.db
      .insertInto('refresh_sessions')
      .values({
        user_id: input.userId,
        token_hash: input.tokenHash,
        expires_at: input.expiresAt,
        ip_address: input.ipAddress,
        user_agent: input.userAgent,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRow | undefined> {
    const row = await this.db
      .selectFrom('refresh_sessions')
      .select(['id', 'user_id', 'expires_at', 'revoked_at'])
      .where('token_hash', '=', tokenHash)
      .executeTakeFirst();
    if (!row) return undefined;
    return {
      id: row.id,
      userId: row.user_id,
      expiresAt: new Date(row.expires_at),
      revokedAt: row.revoked_at === null ? null : new Date(row.revoked_at),
    };
  }

  /** Đổi token của phiên (xoay vòng). Giữ nguyên expires_at: phiên có hạn tuyệt đối, không trượt. */
  async rotateSession(sessionId: string, newTokenHash: string, now: Date): Promise<void> {
    await this.db
      .updateTable('refresh_sessions')
      .set({ token_hash: newTokenHash, last_used_at: now })
      .where('id', '=', sessionId)
      .execute();
  }

  async isSessionActive(sessionId: string, now: Date): Promise<boolean> {
    const row = await this.db
      .selectFrom('refresh_sessions')
      .select('id')
      .where('id', '=', sessionId)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', now)
      .executeTakeFirst();
    return row !== undefined;
  }

  async revokeSession(sessionId: string, now: Date): Promise<void> {
    await this.db
      .updateTable('refresh_sessions')
      .set({ revoked_at: now })
      .where('id', '=', sessionId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  async revokeAllSessions(userId: string, now: Date): Promise<number> {
    const result = await this.db
      .updateTable('refresh_sessions')
      .set({ revoked_at: now })
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }

  /**
   * Tăng permission_version: mọi access token đang lưu hành của người dùng mất hiệu lực trong tối đa
   * SESSION_REVOKE_MAX_SEC (FR-AUTH-10 AC2).
   */
  async bumpPermissionVersion(userId: string): Promise<void> {
    await this.db
      .updateTable('users')
      .set((eb) => ({ permission_version: eb('permission_version', '+', 1) }))
      .where('id', '=', userId)
      .execute();
  }

  /** Ghi băm mật khẩu mới kèm trạng thái đi cùng (INVITED khi cấp tạm, ACTIVE khi tự đổi). */
  async setPassword(userId: string, passwordHash: string, status: UserStatus): Promise<void> {
    await this.db
      .updateTable('users')
      .set({ password_hash: passwordHash, status })
      .where('id', '=', userId)
      .execute();
  }

  async touchLastLogin(userId: string, now: Date): Promise<void> {
    await this.db
      .updateTable('users')
      .set({ last_login_at: now })
      .where('id', '=', userId)
      .execute();
  }

  async emailExists(email: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('users')
      .select('id')
      .where('email', '=', email)
      .executeTakeFirst();
    return row !== undefined;
  }

  async brandCodeExists(code: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('brands')
      .select('id')
      .where('code', '=', code)
      .executeTakeFirst();
    return row !== undefined;
  }

  /**
   * FR-USR-06 (ADR-0013, ADR-0040): trong một transaction tạo Brand ACTIVE, tài khoản Brand Admin ACTIVE
   * và dòng `email_verifications` duy nhất của tài khoản đó với mã 6 số (FR-USR-07).
   */
  async registerBrandAndAdmin(params: {
    brandName: string;
    brandCode: string;
    email: string;
    fullName: string;
    passwordHash: string;
    verificationId: string;
    codeHash: string;
    codeExpiresAt: Date;
    now: Date;
  }): Promise<{ brandId: string; userId: string; email: string }> {
    return this.db.transaction().execute(async (tx) => {
      const brand = await tx
        .insertInto('brands')
        .values({
          code: params.brandCode,
          name: params.brandName,
          status: 'ACTIVE',
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      const user = await tx
        .insertInto('users')
        .values({
          brand_id: brand.id,
          email: params.email,
          full_name: params.fullName,
          password_hash: params.passwordHash,
          status: 'ACTIVE',
        })
        .returning(['id', 'email'])
        .executeTakeFirstOrThrow();

      const role = await tx
        .selectFrom('roles')
        .select('id')
        .where('code', '=', 'BRAND_ADMIN')
        .executeTakeFirst();

      if (role) {
        await tx
          .insertInto('user_roles')
          .values({
            user_id: user.id,
            role_id: role.id,
            scope_type: 'BRAND',
            scope_id: brand.id,
          })
          .execute();
      }

      await tx
        .insertInto('email_verifications')
        .values({
          id: params.verificationId,
          user_id: user.id,
          email: user.email,
          token_hash: null,
          expires_at: null,
          code_hash: params.codeHash,
          code_expires_at: params.codeExpiresAt,
          code_failed_attempts: 0,
          last_sent_at: params.now,
          created_at: params.now,
          updated_at: params.now,
        })
        .execute();

      return { brandId: brand.id, userId: user.id, email: user.email };
    });
  }

  /** Tài khoản tự đăng ký còn bản ghi xác minh chưa hoàn tất — chặn login và thuê slot (ADR-0040). */
  async isEmailVerificationPending(userId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('email_verifications')
      .select('id')
      .where('user_id', '=', userId)
      .where('verified_at', 'is', null)
      .executeTakeFirst();
    return row !== undefined;
  }

  async findEmailVerificationByTokenHash(tokenHash: string): Promise<EmailVerificationRow | null> {
    const row = await this.db
      .selectFrom('email_verifications')
      .select(['id', 'user_id', 'email', 'expires_at', 'verified_at'])
      .where('token_hash', '=', tokenHash)
      .executeTakeFirst();
    return row ? toEmailVerification(row) : null;
  }

  async findEmailVerificationByEmail(email: string): Promise<EmailVerificationCodeRow | null> {
    const row = await this.db
      .selectFrom('email_verifications')
      .select([
        'id',
        'user_id',
        'email',
        'code_hash',
        'code_expires_at',
        'code_failed_attempts',
        'last_sent_at',
        'verified_at',
      ])
      .where('email', '=', email)
      .executeTakeFirst();
    return row ? toEmailVerificationCode(row) : null;
  }

  /** Không có dòng = tài khoản do Super Admin tạo, không cần xác minh (FR-USR-07). */
  async findEmailVerificationByUser(userId: string): Promise<EmailVerificationRow | null> {
    const row = await this.db
      .selectFrom('email_verifications')
      .select(['id', 'user_id', 'email', 'expires_at', 'verified_at'])
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? toEmailVerification(row) : null;
  }

  async markEmailVerified(verificationId: string, verifiedAt: Date): Promise<void> {
    await this.db
      .updateTable('email_verifications')
      .set({
        verified_at: verifiedAt,
        code_hash: null,
        code_expires_at: null,
        updated_at: verifiedAt,
      })
      .where('id', '=', verificationId)
      .execute();
  }

  /**
   * Thử một mã 6 số (ADR-0040). Khóa dòng `FOR UPDATE` rồi kiểm, đếm sai và ghi xác minh trong CÙNG
   * transaction: nhiều yêu cầu song song phải xếp hàng, nên tổng số lần thử của một mã không vượt
   * `maxAttempts` (kiểm ngoài khóa thì các yêu cầu đã đọc mã cũ vẫn được so tiếp sau khi mã bị hủy).
   * `matches` do service truyền vào để việc băm và so sánh hằng thời gian nằm ở một chỗ.
   */
  async attemptVerificationCode(
    verificationId: string,
    matches: (codeHash: string) => boolean,
    maxAttempts: number,
    now: Date,
  ): Promise<VerificationCodeOutcome> {
    return this.db.transaction().execute(async (tx) => {
      const row = await tx
        .selectFrom('email_verifications')
        .select(['code_hash', 'code_expires_at', 'code_failed_attempts', 'verified_at'])
        .where('id', '=', verificationId)
        .forUpdate()
        .executeTakeFirst();

      if (!row) return 'EXPIRED';
      if (row.verified_at !== null) return 'ALREADY_VERIFIED';
      if (row.code_hash === null || row.code_expires_at === null) return 'EXPIRED';
      if (new Date(row.code_expires_at) <= now) return 'EXPIRED';

      if (matches(row.code_hash)) {
        await tx
          .updateTable('email_verifications')
          .set({ verified_at: now, code_hash: null, code_expires_at: null, updated_at: now })
          .where('id', '=', verificationId)
          .execute();
        return 'VERIFIED';
      }

      const nextAttempts = row.code_failed_attempts + 1;
      const locked = nextAttempts >= maxAttempts;
      await tx
        .updateTable('email_verifications')
        .set({
          code_failed_attempts: nextAttempts,
          ...(locked ? { code_hash: null, code_expires_at: null } : {}),
          updated_at: now,
        })
        .where('id', '=', verificationId)
        .execute();
      return locked ? 'LOCKED' : 'WRONG';
    });
  }

  /** Gửi lại mã 6 số: ghi đè mã cũ trên dòng duy nhất của tài khoản và reset bộ đếm thử sai. */
  async replaceEmailVerificationCode(
    verificationId: string,
    codeHash: string,
    codeExpiresAt: Date,
    now: Date,
  ): Promise<void> {
    await this.db
      .updateTable('email_verifications')
      .set({
        token_hash: null,
        expires_at: null,
        code_hash: codeHash,
        code_expires_at: codeExpiresAt,
        code_failed_attempts: 0,
        last_sent_at: now,
        updated_at: now,
      })
      .where('id', '=', verificationId)
      .where('verified_at', 'is', null)
      .execute();
  }

  // -----------------------------------------------------------------------------------
  // Quên mật khẩu (FR-AUTH-13, ADR-0030)
  // -----------------------------------------------------------------------------------

  /** Mỗi tài khoản một mã hiệu lực: yêu cầu mới thay mã cũ, kể cả mã đã dùng. */
  async upsertPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<void> {
    await this.db
      .insertInto('password_reset_tokens')
      .values({ user_id: userId, token_hash: tokenHash, expires_at: expiresAt, created_at: now })
      .onConflict((oc) =>
        oc.column('user_id').doUpdateSet({
          token_hash: tokenHash,
          expires_at: expiresAt,
          used_at: null,
          created_at: now,
        }),
      )
      .execute();
  }

  async findPasswordResetByTokenHash(tokenHash: string): Promise<PasswordResetRow | null> {
    const row = await this.db
      .selectFrom('password_reset_tokens as t')
      .innerJoin('users as u', 'u.id', 't.user_id')
      .select(['t.id', 't.user_id', 't.expires_at', 't.used_at', 'u.status', 'u.brand_id'])
      .where('t.token_hash', '=', tokenHash)
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          brandId: row.brand_id,
          userStatus: row.status,
          expiresAt: row.expires_at,
          usedAt: row.used_at,
        }
      : null;
  }

  /**
   * Đánh dấu mã đã dùng. Chỉ mã chưa dùng và còn hạn mới đổi — hai lần gửi cùng mã thì chỉ một lần
   * đặt được mật khẩu.
   *
   * @returns true nếu lần gọi này là lần dùng mã
   */
  async consumePasswordResetToken(id: string, now: Date): Promise<boolean> {
    const result = await this.db
      .updateTable('password_reset_tokens')
      .set({ used_at: now })
      .where('id', '=', id)
      .where('used_at', 'is', null)
      .where('expires_at', '>', now)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }
}

export interface PasswordResetRow {
  readonly id: string;
  readonly userId: string;
  readonly brandId: string | null;
  readonly userStatus: UserStatus;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
}

export interface EmailVerificationRow {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly expiresAt: Date | null;
  readonly verifiedAt: Date | null;
}

/** Kết quả một lần thử mã 6 số (ADR-0040). */
export type VerificationCodeOutcome =
  'VERIFIED' | 'ALREADY_VERIFIED' | 'EXPIRED' | 'WRONG' | 'LOCKED';

export interface EmailVerificationCodeRow {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly codeHash: string | null;
  readonly codeExpiresAt: Date | null;
  readonly codeFailedAttempts: number;
  readonly lastSentAt: Date;
  readonly verifiedAt: Date | null;
}

function toEmailVerification(row: {
  id: string;
  user_id: string;
  email: string;
  expires_at: Date | null;
  verified_at: Date | null;
}): EmailVerificationRow {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    verifiedAt: row.verified_at ? new Date(row.verified_at) : null,
  };
}

function toEmailVerificationCode(row: {
  id: string;
  user_id: string;
  email: string;
  code_hash: string | null;
  code_expires_at: Date | null;
  code_failed_attempts: number;
  last_sent_at: Date;
  verified_at: Date | null;
}): EmailVerificationCodeRow {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    codeHash: row.code_hash,
    codeExpiresAt: row.code_expires_at ? new Date(row.code_expires_at) : null,
    codeFailedAttempts: row.code_failed_attempts,
    lastSentAt: new Date(row.last_sent_at),
    verifiedAt: row.verified_at ? new Date(row.verified_at) : null,
  };
}
