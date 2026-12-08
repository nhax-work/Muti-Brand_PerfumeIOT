/**
 * Unit test cho module auth (apps/api/src/modules/auth).
 *
 * Khởi tạo AuthService, PrincipalLoader và TokenService TRỰC TIẾP với phụ thuộc giả, không dựng Nest
 * và không cần CSDL — đó là hệ quả trực tiếp của QT2 trong ADR-0003 (tầng nghiệp vụ không biết gì
 * về cửa vào).
 *
 * KHÔNG có test nào ở đây mang mã FR-AUTH-07 hay FR-AUTH-08: hai FR đó nghiệm thu bằng
 * tests/integration/test_slot_isolation.ts, thuộc 7 nhóm test trọng yếu (spec/testing.md).
 */

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hash } from 'argon2';
import { loadConfig, type AppConfig } from '../../apps/api/src/shared/config/index.js';
import { AppError } from '../../apps/api/src/shared/errors/index.js';
import type { AuditEntry } from '../../apps/api/src/shared/audit/index.js';
import { AuthService } from '../../apps/api/src/modules/auth/auth.service.js';
import {
  LOGIN_FAILED,
  LOGIN_SUCCEEDED,
  PASSWORD_RESET,
  type LoginUserRow,
  type PasswordResetRow,
  type PrincipalRow,
  type SessionRow,
  type UserStatus,
} from '../../apps/api/src/modules/auth/auth.queries.js';
import {
  PrincipalLoader,
  type AuthenticatedUser,
} from '../../apps/api/src/modules/auth/principal.loader.js';
import {
  TokenService,
  hashRefreshToken,
  hashVerificationCode,
  hashVerificationToken,
  newVerificationCode,
} from '../../apps/api/src/modules/auth/tokens.js';

const PASSWORD = 'correct-password-1';
const BRAND_A = '11111111-1111-4111-8111-000000000001';
const MS_PER_MINUTE = 60_000;

// ---------------------------------------------------------------------------------------------
// Phụ thuộc giả
// ---------------------------------------------------------------------------------------------

class FakeClock {
  current = new Date('2026-09-18T08:00:00Z');
  now = (): Date => new Date(this.current);
  advanceMinutes(n: number): void {
    this.current = new Date(this.current.getTime() + n * MS_PER_MINUTE);
  }
}

interface FakeUser {
  id: string;
  brandId: string | null;
  email: string;
  fullName: string;
  passwordHash: string;
  status: UserStatus;
  permissionVersion: number;
  roles: PrincipalRow['roles'];
  permissions: string[];
}

interface FakeVerification {
  id: string;
  userId: string;
  email: string;
  tokenHash: string | null;
  expiresAt: Date | null;
  codeHash: string | null;
  codeExpiresAt: Date | null;
  codeFailedAttempts: number;
  lastSentAt: Date;
  verifiedAt: Date | null;
}

class FakeQueries {
  users = new Map<string, FakeUser>();
  sessions = new Map<string, SessionRow & { tokenHash: string }>();
  loginLog: { userId: string; action: string; at: Date }[] = [];
  private seq = 0;

  constructor(private readonly clock: FakeClock) {}

  async findUserForLogin(email: string): Promise<LoginUserRow | undefined> {
    const u = [...this.users.values()].find((x) => x.email.toLowerCase() === email.toLowerCase());
    return u && { ...u };
  }
  async findPasswordHash(userId: string): Promise<string | undefined> {
    return this.users.get(userId)?.passwordHash;
  }
  async recentLoginOutcomes(userId: string, limit: number) {
    return this.loginLog
      .filter(
        (e) =>
          e.userId === userId && [LOGIN_SUCCEEDED, LOGIN_FAILED, PASSWORD_RESET].includes(e.action),
      )
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, limit)
      .map((e) => ({ action: e.action, at: e.at }));
  }
  async loadPrincipal(userId: string): Promise<PrincipalRow | undefined> {
    const u = this.users.get(userId);
    if (!u) return undefined;
    return {
      id: u.id,
      brandId: u.brandId,
      email: u.email,
      fullName: u.fullName,
      status: u.status,
      permissionVersion: u.permissionVersion,
      roles: u.roles,
      permissions: u.permissions,
      scopes: u.brandId ? [{ type: 'BRAND', id: null }] : [{ type: 'PLATFORM', id: null }],
      // Như truy vấn thật: có dòng xác minh mà verified_at còn null (ADR-0021).
      emailVerificationPending: this.verifications.get(userId)?.verifiedAt === null,
    };
  }
  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    const id = `session-${++this.seq}`;
    this.sessions.set(id, {
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    });
    return id;
  }
  async findSessionByTokenHash(tokenHash: string) {
    return [...this.sessions.values()].find((s) => s.tokenHash === tokenHash);
  }
  async rotateSession(id: string, newTokenHash: string) {
    const s = this.sessions.get(id);
    if (s) this.sessions.set(id, { ...s, tokenHash: newTokenHash });
  }
  async isSessionActive(id: string, now: Date) {
    const s = this.sessions.get(id);
    return !!s && s.revokedAt === null && s.expiresAt > now;
  }
  async revokeSession(id: string, now: Date) {
    const s = this.sessions.get(id);
    if (s && s.revokedAt === null) this.sessions.set(id, { ...s, revokedAt: now });
  }
  async revokeAllSessions(userId: string, now: Date) {
    let n = 0;
    for (const s of this.sessions.values()) {
      if (s.userId === userId && s.revokedAt === null) {
        this.sessions.set(s.id, { ...s, revokedAt: now });
        n++;
      }
    }
    return n;
  }
  async bumpPermissionVersion(userId: string) {
    const u = this.users.get(userId);
    if (u) u.permissionVersion += 1;
  }
  async touchLastLogin() {}
  brandCodes = new Set<string>();
  /** Một dòng mỗi tài khoản, như uq_email_verification_user. */
  verifications = new Map<string, FakeVerification>();

  async emailExists(email: string) {
    return [...this.users.values()].some((u) => u.email.toLowerCase() === email.toLowerCase());
  }

  async brandCodeExists(code: string) {
    return this.brandCodes.has(code);
  }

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
  }) {
    const brandId = `brand-${this.brandCodes.size + 1}`;
    const userId = `user-${this.users.size + 1}`;
    this.brandCodes.add(params.brandCode);
    this.users.set(userId, {
      id: userId,
      brandId,
      email: params.email,
      fullName: params.fullName,
      passwordHash: params.passwordHash,
      status: 'ACTIVE',
      permissionVersion: 1,
      roles: ['BRAND_ADMIN'],
      permissions: ['bnd.self.update', 'slt.view'],
    });
    const row: FakeVerification = {
      id: params.verificationId,
      userId,
      email: params.email,
      tokenHash: null,
      expiresAt: null,
      codeHash: params.codeHash,
      codeExpiresAt: params.codeExpiresAt,
      codeFailedAttempts: 0,
      lastSentAt: params.now,
      verifiedAt: null,
    };
    this.verifications.set(userId, row);
    return { brandId, userId, email: params.email };
  }

  addVerification(userId: string, email: string, tokenHash: string, expiresAt: Date) {
    const id = `ev-${this.verifications.size + 1}`;
    const row: FakeVerification = {
      id,
      userId,
      email,
      tokenHash,
      expiresAt,
      codeHash: null,
      codeExpiresAt: null,
      codeFailedAttempts: 0,
      lastSentAt: this.clock.now(),
      verifiedAt: null,
    };
    this.verifications.set(userId, row);
    return row;
  }

  addCodeVerification(userId: string, email: string, code: string, codeExpiresAt: Date) {
    const id = `ev-${this.verifications.size + 1}`;
    const row: FakeVerification = {
      id,
      userId,
      email,
      tokenHash: null,
      expiresAt: null,
      codeHash: hashVerificationCode(id, code),
      codeExpiresAt,
      codeFailedAttempts: 0,
      lastSentAt: this.clock.now(),
      verifiedAt: null,
    };
    this.verifications.set(userId, row);
    return row;
  }

  async isEmailVerificationPending(userId: string) {
    const v = this.verifications.get(userId);
    return v !== undefined && v.verifiedAt === null;
  }

  async findEmailVerificationByTokenHash(tokenHash: string) {
    return [...this.verifications.values()].find((v) => v.tokenHash === tokenHash) ?? null;
  }

  async findEmailVerificationByEmail(email: string) {
    return (
      [...this.verifications.values()].find((v) => v.email.toLowerCase() === email.toLowerCase()) ??
      null
    );
  }

  async findEmailVerificationByUser(userId: string) {
    return this.verifications.get(userId) ?? null;
  }

  async markEmailVerified(id: string, verifiedAt: Date) {
    const v = [...this.verifications.values()].find((x) => x.id === id);
    if (v) {
      v.verifiedAt = verifiedAt;
      v.codeHash = null;
      v.codeExpiresAt = null;
    }
  }

  async attemptVerificationCode(
    id: string,
    matches: (codeHash: string) => boolean,
    maxAttempts: number,
    now: Date,
  ) {
    const v = [...this.verifications.values()].find((x) => x.id === id);
    if (!v) return 'EXPIRED' as const;
    if (v.verifiedAt !== null) return 'ALREADY_VERIFIED' as const;
    if (v.codeHash === null || v.codeExpiresAt === null || v.codeExpiresAt <= now) {
      return 'EXPIRED' as const;
    }
    if (matches(v.codeHash)) {
      v.verifiedAt = now;
      v.codeHash = null;
      v.codeExpiresAt = null;
      return 'VERIFIED' as const;
    }
    v.codeFailedAttempts += 1;
    if (v.codeFailedAttempts < maxAttempts) return 'WRONG' as const;
    v.codeHash = null;
    v.codeExpiresAt = null;
    return 'LOCKED' as const;
  }

  async replaceEmailVerificationCode(id: string, codeHash: string, codeExpiresAt: Date, now: Date) {
    const v = [...this.verifications.values()].find((x) => x.id === id);
    if (v && v.verifiedAt === null) {
      v.tokenHash = null;
      v.expiresAt = null;
      v.codeHash = codeHash;
      v.codeExpiresAt = codeExpiresAt;
      v.codeFailedAttempts = 0;
      v.lastSentAt = now;
    }
  }

  async setPassword(userId: string, passwordHash: string, status: UserStatus) {
    const u = this.users.get(userId);
    if (u) {
      u.passwordHash = passwordHash;
      u.status = status;
    }
  }

  // Quên mật khẩu (ADR-0030): mỗi tài khoản một dòng, như uq_password_reset_user.
  resets = new Map<
    string,
    { id: string; tokenHash: string; expiresAt: Date; usedAt: Date | null }
  >();

  async upsertPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date) {
    this.resets.set(userId, { id: `pr-${userId}`, tokenHash, expiresAt, usedAt: null });
  }
  async findPasswordResetByTokenHash(tokenHash: string): Promise<PasswordResetRow | null> {
    for (const [userId, r] of this.resets) {
      if (r.tokenHash !== tokenHash) continue;
      const u = this.users.get(userId)!;
      return { ...r, userId, brandId: u.brandId, userStatus: u.status };
    }
    return null;
  }
  async consumePasswordResetToken(id: string, now: Date) {
    const r = [...this.resets.values()].find((x) => x.id === id);
    if (!r || r.usedAt !== null || r.expiresAt <= now) return false;
    r.usedAt = now;
    return true;
  }
}

/** Audit giả: ghi lại mục và nuôi nhật ký đăng nhập mà FakeQueries dùng để tính khóa. */
class FakeAudit {
  entries: AuditEntry[] = [];
  constructor(
    private readonly queries: FakeQueries,
    private readonly clock: FakeClock,
  ) {}
  async log(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
    if (entry.targetType === 'user' && entry.targetId) {
      this.queries.loginLog.push({
        userId: entry.targetId,
        action: entry.action,
        at: this.clock.now(),
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Dựng hệ thống cần test
// ---------------------------------------------------------------------------------------------

let passwordHash: string;
let clock: FakeClock;
let queries: FakeQueries;
let audit: FakeAudit;
let config: AppConfig;
let tokens: TokenService;
let loader: PrincipalLoader;
let auth: AuthService;

const origin = { ip: '127.0.0.1', userAgent: 'vitest' };

function addUser(overrides: Partial<FakeUser> = {}): FakeUser {
  const user: FakeUser = {
    id: `user-${queries.users.size + 1}`,
    brandId: null,
    email: `user${queries.users.size + 1}@scentstation.local`,
    fullName: 'Người dùng thử',
    passwordHash,
    status: 'ACTIVE',
    permissionVersion: 1,
    roles: ['OPERATIONS_STAFF'],
    permissions: ['alert.handle'],
    ...overrides,
  };
  queries.users.set(user.id, user);
  return user;
}

async function expectAppError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await expect(promise).rejects.toMatchObject({ code });
}

beforeAll(async () => {
  passwordHash = await hash(PASSWORD);
});

beforeEach(() => {
  clock = new FakeClock();
  queries = new FakeQueries(clock);
  audit = new FakeAudit(queries, clock);
  config = loadConfig({ DATABASE_URL: 'postgres://unused', JWT_SECRET: 'unit-test-secret' });
  tokens = new TokenService(
    config.jwtSecret,
    config.constraint('ACCESS_TOKEN_TTL_MIN') * 60,
    config.constraint('REAUTH_TOKEN_TTL_SEC'),
  );
  loader = new PrincipalLoader(queries, config, clock);
  auth = new AuthService(queries, audit, loader, tokens, config, clock);
});

// ---------------------------------------------------------------------------------------------

describe('FR-AUTH-01 — đăng nhập', () => {
  it('test_FR_AUTH_01_login_with_email_password', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);

    expect(pair.user.id).toBe(user.id);
    expect(pair.accessToken).toBeTruthy();
    expect(audit.entries.at(-1)?.action).toBe(LOGIN_SUCCEEDED);
  });

  it('test_FR_AUTH_01_unknown_email_and_wrong_password_same_response', async () => {
    addUser({ email: 'ops@scentstation.local' });

    const unknown = await auth.login('nobody@x.local', PASSWORD, origin).catch((e: AppError) => e);
    const wrong = await auth
      .login('ops@scentstation.local', 'wrong-password', origin)
      .catch((e: AppError) => e);

    // AC2: không phân biệt được email tồn tại hay không.
    expect(unknown).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(wrong).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect((unknown as AppError).message).toBe((wrong as AppError).message);
  });

  it('test_FR_AUTH_01_disabled_account_rejected_even_with_correct_password', async () => {
    addUser({ email: 'gone@scentstation.local', status: 'DISABLED' });
    await expectAppError(
      auth.login('gone@scentstation.local', PASSWORD, origin),
      'INVALID_CREDENTIALS',
    );
    // AC3: không cấp token — không có phiên nào được tạo.
    expect(queries.sessions.size).toBe(0);
  });

  it('test_FR_AUTH_01_failed_login_is_audited', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await auth.login('ops@scentstation.local', 'wrong-password', origin).catch(() => undefined);
    // AC5 + FR-AUD-01
    expect(audit.entries.at(-1)).toMatchObject({ action: LOGIN_FAILED, sourceIp: '127.0.0.1' });
  });
});

describe('FR-AUTH-02 — access token và refresh token', () => {
  it('test_FR_AUTH_02_token_ttl_read_from_spec_constraints', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    // ACCESS_TOKEN_TTL_MIN đọc từ spec/constraints.md, không hardcode.
    expect(pair.expiresIn).toBe(config.constraint('ACCESS_TOKEN_TTL_MIN') * 60);
  });

  it('test_FR_AUTH_02_expired_access_token_returns_token_expired', async () => {
    const shortLived = new TokenService('unit-test-secret', 1, 300);
    const token = shortLived.signAccess({ sub: 'u', sid: 's', pv: 1 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(() => shortLived.verifyAccess(token)).toThrowError(
      expect.objectContaining({ code: 'TOKEN_EXPIRED' }),
    );
  });

  it('test_FR_AUTH_02_forged_access_token_is_unauthenticated', () => {
    const other = new TokenService('some-other-secret', 3600, 300);
    const forged = other.signAccess({ sub: 'u', sid: 's', pv: 1 });
    expect(() => tokens.verifyAccess(forged)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHENTICATED' }),
    );
  });

  it('test_FR_AUTH_02_refresh_rotates_and_old_token_is_rejected', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const first = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const second = await auth.refresh(first.refreshToken);

    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expectAppError(auth.refresh(first.refreshToken), 'UNAUTHENTICATED');
  });

  it('test_FR_AUTH_02_refresh_token_stored_only_as_hash', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const stored = [...queries.sessions.values()][0];
    // AC5 + NFR-SEC-05
    expect(stored?.tokenHash).toBe(hashRefreshToken(pair.refreshToken));
    expect(stored?.tokenHash).not.toBe(pair.refreshToken);
  });

  it('test_FR_AUTH_02_refresh_rejected_for_disabled_account_without_rotating', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const hashBefore = [...queries.sessions.values()][0]?.tokenHash;

    user.status = 'DISABLED';
    await expectAppError(auth.refresh(pair.refreshToken), 'UNAUTHENTICATED');
    // Yêu cầu bị từ chối thì không được làm thay đổi phiên.
    expect([...queries.sessions.values()][0]?.tokenHash).toBe(hashBefore);
  });
});

describe('FR-AUTH-03 — khóa tài khoản', () => {
  const attempts = () => config.constraint('LOGIN_LOCKOUT_ATTEMPTS');

  async function failTimes(email: string, n: number): Promise<void> {
    for (let i = 0; i < n; i++) {
      await auth.login(email, 'wrong-password', origin).catch(() => undefined);
    }
  }

  it('test_FR_AUTH_03_lock_after_consecutive_failures', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await failTimes('ops@scentstation.local', attempts());
    await expectAppError(
      auth.login('ops@scentstation.local', 'wrong-password', origin),
      'ACCOUNT_LOCKED',
    );
  });

  it('test_FR_AUTH_03_locked_even_with_correct_password', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await failTimes('ops@scentstation.local', attempts());
    // AC1: kể cả mật khẩu đúng.
    await expectAppError(auth.login('ops@scentstation.local', PASSWORD, origin), 'ACCOUNT_LOCKED');
  });

  it('test_FR_AUTH_03_unlocks_after_lockout_window', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await failTimes('ops@scentstation.local', attempts());
    clock.advanceMinutes(config.constraint('LOGIN_LOCKOUT_MIN') + 1);
    // AC2
    await expect(auth.login('ops@scentstation.local', PASSWORD, origin)).resolves.toBeTruthy();
  });

  it('test_FR_AUTH_03_success_resets_consecutive_count', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await failTimes('ops@scentstation.local', attempts() - 2);
    await auth.login('ops@scentstation.local', PASSWORD, origin);
    await failTimes('ops@scentstation.local', 2);
    // AC3: tổng số lần sai = attempts nhưng không liên tiếp -> không khóa.
    await expect(auth.login('ops@scentstation.local', PASSWORD, origin)).resolves.toBeTruthy();
  });

  it('test_FR_AUTH_03_attempts_during_lock_do_not_extend_it', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await failTimes('ops@scentstation.local', attempts());
    // Cố đăng nhập liên tục trong lúc bị khóa...
    for (let i = 0; i < 3; i++) {
      clock.advanceMinutes(1);
      await auth.login('ops@scentstation.local', PASSWORD, origin).catch(() => undefined);
    }
    // ...không kéo dài thời gian khóa: hết LOGIN_LOCKOUT_MIN tính từ lần sai cuối là mở.
    clock.advanceMinutes(config.constraint('LOGIN_LOCKOUT_MIN') - 3 + 1);
    await expect(auth.login('ops@scentstation.local', PASSWORD, origin)).resolves.toBeTruthy();
  });
});

describe('FR-AUTH-04 — đăng xuất', () => {
  it('test_FR_AUTH_04_logout_revokes_only_current_session', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const a = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const b = await auth.login('ops@scentstation.local', PASSWORD, origin);

    const userA = await loader.load(tokens.verifyAccess(a.accessToken));
    await auth.logout(userA, origin);

    // AC1 + AC3: phiên A chết cả access lẫn refresh.
    await expectAppError(loader.load(tokens.verifyAccess(a.accessToken)), 'UNAUTHENTICATED');
    await expectAppError(auth.refresh(a.refreshToken), 'UNAUTHENTICATED');
    // AC2: phiên B còn sống.
    await expect(loader.load(tokens.verifyAccess(b.accessToken))).resolves.toBeTruthy();
  });
});

describe('FR-AUTH-05, FR-AUTH-06 — liên kết thương hiệu và quyền', () => {
  it('test_FR_AUTH_05_brand_admin_scope_is_its_brand', async () => {
    addUser({
      email: 'admin@aurore.local',
      brandId: BRAND_A,
      roles: ['BRAND_ADMIN'],
      permissions: ['report.brand'],
    });
    const pair = await auth.login('admin@aurore.local', PASSWORD, origin);
    const user = await loader.load(tokens.verifyAccess(pair.accessToken));

    expect(user.brandId).toBe(BRAND_A);
    expect(user.scope).toEqual({ type: 'BRAND', brandId: BRAND_A });
  });

  it('test_FR_AUTH_06_permissions_come_from_role_data', async () => {
    addUser({
      email: 'ops@scentstation.local',
      permissions: ['alert.handle', 'maintenance.handle'],
    });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    expect(pair.user.permissions).toEqual(['alert.handle', 'maintenance.handle']);
  });
});

describe('FR-AUTH-09 — xác thực lại', () => {
  it('test_FR_AUTH_09_reauth_token_bound_to_user', async () => {
    const owner = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const user = await loader.load(tokens.verifyAccess(pair.accessToken));
    const { reauthToken, expiresIn } = await auth.reauthenticate(user, PASSWORD, origin);

    expect(expiresIn).toBe(config.constraint('REAUTH_TOKEN_TTL_SEC'));
    expect(() => tokens.verifyReauth(reauthToken, owner.id)).not.toThrow();
    // Không dùng được reauth token của người khác.
    expect(() => tokens.verifyReauth(reauthToken, 'someone-else')).toThrowError(
      expect.objectContaining({ code: 'REAUTH_REQUIRED' }),
    );
  });

  it('test_FR_AUTH_09_wrong_password_issues_no_reauth_token', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const user = await loader.load(tokens.verifyAccess(pair.accessToken));
    // AC3
    await expectAppError(
      auth.reauthenticate(user, 'wrong-password', origin),
      'INVALID_CREDENTIALS',
    );
  });

  it('test_FR_AUTH_09_access_token_cannot_be_used_as_reauth_token', async () => {
    const owner = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    expect(() => tokens.verifyReauth(pair.accessToken, owner.id)).toThrowError(
      expect.objectContaining({ code: 'REAUTH_REQUIRED' }),
    );
  });
});

describe('FR-AUTH-10 — thu hồi phiên khi vô hiệu hóa tài khoản', () => {
  it('test_FR_AUTH_10_revoke_all_kills_every_session', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const a = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const b = await auth.login('ops@scentstation.local', PASSWORD, origin);

    await auth.revokeAllAccess(user.id);

    // AC1: mọi refresh session bị thu hồi, mọi access token mất hiệu lực.
    for (const pair of [a, b]) {
      await expectAppError(auth.refresh(pair.refreshToken), 'UNAUTHENTICATED');
      await expectAppError(loader.load(tokens.verifyAccess(pair.accessToken)), 'UNAUTHENTICATED');
    }
  });

  it('test_FR_AUTH_10_stale_permission_version_rejected', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    user.permissionVersion += 1;
    // AC2: token mang permission_version cũ bị từ chối.
    await expectAppError(loader.load(tokens.verifyAccess(pair.accessToken)), 'UNAUTHENTICATED');
  });

  it('test_FR_AUTH_10_cache_never_outlives_session_revoke_max_sec', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    const claims = tokens.verifyAccess(pair.accessToken);
    await loader.load(claims); // nạp vào bộ nhớ đệm

    // Vô hiệu hóa ở tầng dữ liệu, KHÔNG gọi invalidateUser — mô phỏng một tiến trình khác làm việc đó.
    user.status = 'DISABLED';
    const revokeMaxMinutes = config.constraint('SESSION_REVOKE_MAX_SEC') / 60;
    clock.advanceMinutes(revokeMaxMinutes + 0.1);

    await expectAppError(loader.load(claims), 'UNAUTHENTICATED');
  });
});

describe('FR-AUTH-13 — quên mật khẩu qua email (ADR-0030)', () => {
  const NEW_PASSWORD = 'brand-new-password-9';
  let sent: { email: string; token: string }[];
  let resetAuth: AuthService;

  beforeEach(() => {
    sent = [];
    const sender = {
      sendPasswordResetEmail: async (email: string, token: string) => {
        sent.push({ email, token });
      },
    };
    resetAuth = new AuthService(
      queries,
      audit,
      loader,
      tokens,
      config,
      clock,
      undefined,
      undefined,
      sender,
    );
  });

  /** Gửi email là việc nền (không chờ) — đợi một nhịp cho test double nhận được. */
  async function requestReset(email: string, ip = origin.ip): Promise<void> {
    await resetAuth.requestPasswordReset(email, { ...origin, ip });
    await new Promise((resolve) => setImmediate(resolve));
  }

  it('test_FR_AUTH_13_reset_password_with_emailed_token', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const pair = await resetAuth.login('ops@scentstation.local', PASSWORD, origin);

    await requestReset('OPS@scentstation.local');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.email).toBe('ops@scentstation.local');

    await resetAuth.resetPassword(sent[0]!.token, NEW_PASSWORD, origin);

    // Mật khẩu cũ hết dùng được, mật khẩu mới đăng nhập được, mọi phiên cũ bị thu hồi.
    await expectAppError(
      resetAuth.login('ops@scentstation.local', PASSWORD, origin),
      'INVALID_CREDENTIALS',
    );
    await expect(
      resetAuth.login('ops@scentstation.local', NEW_PASSWORD, origin),
    ).resolves.toBeTruthy();
    await expectAppError(resetAuth.refresh(pair.refreshToken), 'UNAUTHENTICATED');
    expect(audit.entries.some((e) => e.action === PASSWORD_RESET && e.targetId === user.id)).toBe(
      true,
    );
  });

  it('test_FR_AUTH_13_unknown_or_disabled_email_same_response', async () => {
    addUser({ email: 'gone@scentstation.local', status: 'DISABLED' });
    addUser({ email: 'locked@scentstation.local', status: 'LOCKED' });

    // AC: không lộ email nào có tài khoản — cùng kết quả, không gửi thư.
    await expect(requestReset('nobody@scentstation.local')).resolves.toBeUndefined();
    await expect(requestReset('gone@scentstation.local')).resolves.toBeUndefined();
    await expect(requestReset('locked@scentstation.local')).resolves.toBeUndefined();
    expect(sent).toEqual([]);
  });

  it('test_FR_AUTH_13_token_single_use_and_expires', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await requestReset('ops@scentstation.local');
    const token = sent[0]!.token;

    await resetAuth.resetPassword(token, NEW_PASSWORD, origin);
    await expectAppError(
      resetAuth.resetPassword(token, 'another-pass-1', origin),
      'VALIDATION_ERROR',
    );

    await requestReset('ops@scentstation.local');
    clock.advanceMinutes(config.constraint('PASSWORD_RESET_TOKEN_TTL_MIN') + 1);
    await expectAppError(
      resetAuth.resetPassword(sent[1]!.token, 'another-pass-1', origin),
      'VALIDATION_ERROR',
    );
    await expectAppError(
      resetAuth.resetPassword('not-a-real-token-at-all', 'another-pass-1', origin),
      'VALIDATION_ERROR',
    );
  });

  it('test_FR_AUTH_13_new_request_replaces_old_token', async () => {
    addUser({ email: 'ops@scentstation.local' });
    await requestReset('ops@scentstation.local');
    await requestReset('ops@scentstation.local');

    await expectAppError(
      resetAuth.resetPassword(sent[0]!.token, NEW_PASSWORD, origin),
      'VALIDATION_ERROR',
    );
    await expect(resetAuth.resetPassword(sent[1]!.token, NEW_PASSWORD, origin)).resolves.toBe(
      undefined,
    );
  });

  it('test_FR_AUTH_13_invited_becomes_active_and_disabled_cannot_reset', async () => {
    const invited = addUser({ email: 'new@scentstation.local', status: 'INVITED' });
    await requestReset('new@scentstation.local');
    await resetAuth.resetPassword(sent[0]!.token, NEW_PASSWORD, origin);
    expect(queries.users.get(invited.id)!.status).toBe('ACTIVE');

    // Mã còn hạn nhưng tài khoản bị vô hiệu hóa sau khi gửi → không dùng được.
    const ops = addUser({ email: 'ops@scentstation.local' });
    await requestReset('ops@scentstation.local');
    queries.users.get(ops.id)!.status = 'DISABLED';
    await expectAppError(
      resetAuth.resetPassword(sent[1]!.token, NEW_PASSWORD, origin),
      'VALIDATION_ERROR',
    );
  });

  it('test_FR_AUTH_13_reset_breaks_login_lockout', async () => {
    addUser({ email: 'ops@scentstation.local' });
    for (let i = 0; i < config.constraint('LOGIN_LOCKOUT_ATTEMPTS'); i++) {
      await resetAuth.login('ops@scentstation.local', 'wrong-password', origin).catch(() => {});
    }
    await expectAppError(
      resetAuth.login('ops@scentstation.local', PASSWORD, origin),
      'ACCOUNT_LOCKED',
    );

    // Đặt lại mật khẩu xảy ra sau các lần sai — vẫn còn trong cửa sổ khóa LOGIN_LOCKOUT_MIN.
    clock.advanceMinutes(1);
    await requestReset('ops@scentstation.local');
    await resetAuth.resetPassword(sent[0]!.token, NEW_PASSWORD, origin);
    await expect(
      resetAuth.login('ops@scentstation.local', NEW_PASSWORD, origin),
    ).resolves.toBeTruthy();
  });

  it('test_FR_AUTH_13_rate_limited_per_ip_and_per_email', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const limit = config.constraint('PASSWORD_RESET_RATE_LIMIT_PER_MIN');

    // Theo email: đổi IP mỗi lần vẫn bị chặn.
    for (let i = 0; i < limit; i++) await requestReset('ops@scentstation.local', `10.0.0.${i}`);
    await expectAppError(
      resetAuth.requestPasswordReset('ops@scentstation.local', { ...origin, ip: '10.0.1.1' }),
      'RATE_LIMITED',
    );

    // Theo IP: đổi email mỗi lần vẫn bị chặn.
    for (let i = 0; i < limit; i++) await requestReset(`probe${i}@x.local`, '10.9.9.9');
    await expectAppError(
      resetAuth.requestPasswordReset('another@x.local', { ...origin, ip: '10.9.9.9' }),
      'RATE_LIMITED',
    );
  });
});

describe('ADR-0004 — tài khoản INVITED và đổi mật khẩu', () => {
  it('test_FR_AUTH_01_invited_account_can_login_but_must_change_password', async () => {
    addUser({ email: 'new@scentstation.local', status: 'INVITED' });
    const pair = await auth.login('new@scentstation.local', PASSWORD, origin);
    // AC3 (đã sửa theo ADR-0004): INVITED đăng nhập được nhưng bị đánh dấu phải đổi mật khẩu.
    expect(pair.user.mustChangePassword).toBe(true);
  });

  it('test_FR_AUTH_01_active_account_does_not_need_password_change', async () => {
    addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);
    expect(pair.user.mustChangePassword).toBe(false);
  });

  it('test_FR_USR_04_change_password_activates_and_revokes_every_session', async () => {
    const user = addUser({ email: 'new@scentstation.local', status: 'INVITED' });
    const a = await auth.login('new@scentstation.local', PASSWORD, origin);
    const b = await auth.login('new@scentstation.local', PASSWORD, origin);
    const current = await loader.load(tokens.verifyAccess(a.accessToken));

    await auth.changePassword(current, PASSWORD, 'brand-new-password', origin);

    expect(user.status).toBe('ACTIVE');
    // Mọi phiên chết, kể cả phiên vừa gọi đổi mật khẩu.
    for (const pair of [a, b]) {
      await expectAppError(auth.refresh(pair.refreshToken), 'UNAUTHENTICATED');
    }
    await expectAppError(
      auth.login('new@scentstation.local', PASSWORD, origin),
      'INVALID_CREDENTIALS',
    );
    await expect(
      auth.login('new@scentstation.local', 'brand-new-password', origin),
    ).resolves.toBeTruthy();
  });

  it('test_FR_USR_04_change_password_rejects_wrong_current_password', async () => {
    addUser({ email: 'new@scentstation.local', status: 'INVITED' });
    const pair = await auth.login('new@scentstation.local', PASSWORD, origin);
    const current = await loader.load(tokens.verifyAccess(pair.accessToken));
    await expectAppError(
      auth.changePassword(current, 'not-the-password', 'brand-new-password', origin),
      'INVALID_CREDENTIALS',
    );
  });

  it('test_FR_USR_04_change_password_rejects_reusing_same_password', async () => {
    addUser({ email: 'new@scentstation.local', status: 'INVITED' });
    const pair = await auth.login('new@scentstation.local', PASSWORD, origin);
    const current = await loader.load(tokens.verifyAccess(pair.accessToken));
    await expectAppError(
      auth.changePassword(current, PASSWORD, PASSWORD, origin),
      'VALIDATION_ERROR',
    );
  });

  it('test_FR_USR_04_reset_to_temporary_password_revokes_access', async () => {
    const user = addUser({ email: 'ops@scentstation.local' });
    const pair = await auth.login('ops@scentstation.local', PASSWORD, origin);

    const temporary = await auth.resetToTemporaryPassword(user.id);

    expect(user.status).toBe('INVITED');
    expect(temporary.length).toBeGreaterThanOrEqual(12);
    await expectAppError(loader.load(tokens.verifyAccess(pair.accessToken)), 'UNAUTHENTICATED');
    await expect(auth.login('ops@scentstation.local', temporary, origin)).resolves.toMatchObject({
      user: { mustChangePassword: true },
    });
  });

  describe('FR-USR-06, FR-USR-07 — Thương hiệu tự đăng ký và xác minh email (ADR-0013)', () => {
    const registration = (i: number | string) => ({
      brandName: `Brand ${i}`,
      fullName: `Người đại diện ${i}`,
      email: `brand${i}@test.local`,
      password: 'Password123!',
    });
    const actorOf = (userId: string) => ({ userId }) as AuthenticatedUser;

    it('test_FR_USR_06_brand_self_registration_success', async () => {
      const res = await auth.registerBrand(
        { ...registration('Test'), email: 'brand@test.local' },
        { ip: '10.0.0.1', userAgent: 'vitest' },
      );
      expect(res.email).toBe('brand@test.local');
      const user = queries.users.get(res.userId)!;
      expect(user.brandId).toBe(res.brandId);
      expect(user.status).toBe('ACTIVE');
      expect(user.fullName).toBe('Người đại diện Test');
      expect(user.roles).toContain('BRAND_ADMIN');
      const verification = queries.verifications.get(res.userId)!;
      expect(verification.email).toBe('brand@test.local');
      expect(verification.verifiedAt).toBeNull();
      expect(verification.tokenHash).toBeNull();
      expect(verification.codeHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('test_FR_USR_07_verification_code_format_and_salted_hash', () => {
      for (let i = 0; i < 30; i++) {
        expect(newVerificationCode()).toMatch(/^[0-9]{6}$/);
      }
      expect(hashVerificationCode('id-1', '123456')).not.toBe(
        hashVerificationCode('id-2', '123456'),
      );
    });

    it('test_FR_USR_06_brand_registration_rate_limiting', async () => {
      const ip = '10.0.0.99';
      for (let i = 0; i < 5; i++) {
        await auth.registerBrand(registration(i), { ip, userAgent: 'vitest' });
      }
      // Lần thứ 6 trong cùng phút bị từ chối RATE_LIMITED
      await expectAppError(
        auth.registerBrand(registration(6), { ip, userAgent: 'vitest' }),
        'RATE_LIMITED',
      );
    });

    it('test_FR_USR_06_duplicate_email_rejected', async () => {
      await auth.registerBrand(
        { ...registration('Original'), email: 'dup@test.local' },
        { ip: '10.0.0.2', userAgent: 'vitest' },
      );
      await expectAppError(
        auth.registerBrand(
          { ...registration('Dup'), email: 'dup@test.local' },
          { ip: '10.0.0.2', userAgent: 'vitest' },
        ),
        'VALIDATION_ERROR',
      );
    });

    it('test_FR_USR_07_verify_email_success_and_idempotent', async () => {
      const rawToken = 'my-secret-verification-token';
      queries.addVerification(
        'usr-test-verify',
        'verify@test.local',
        hashVerificationToken(rawToken),
        new Date(clock.now().getTime() + 24 * 3600_000),
      );

      await auth.verifyEmail(rawToken);
      expect(queries.verifications.get('usr-test-verify')!.verifiedAt).not.toBeNull();

      // Gọi lại với mã đã dùng của email đã xác minh vẫn thành công
      await expect(auth.verifyEmail(rawToken)).resolves.toBeUndefined();
    });

    it('test_FR_USR_07_verify_email_notifies_signup_listener_once — báo thương hiệu mới một lần', async () => {
      const rawToken = 'listener-verification-token';
      queries.addVerification(
        'usr-listener',
        'listener@test.local',
        hashVerificationToken(rawToken),
        new Date(clock.now().getTime() + 24 * 3600_000),
      );
      const calls: string[] = [];
      const listener = {
        onBrandEmailVerified: async (userId: string) => {
          calls.push(userId);
        },
      };
      const withListener = new AuthService(
        queries,
        audit,
        loader,
        tokens,
        config,
        clock,
        undefined,
        listener,
      );

      await withListener.verifyEmail(rawToken);
      await withListener.verifyEmail(rawToken);

      expect(calls).toEqual(['usr-listener']);
    });

    it('test_FR_USR_07_verify_email_survives_listener_failure — lỗi báo tin không hỏng xác minh', async () => {
      const rawToken = 'failing-listener-token';
      queries.addVerification(
        'usr-failing-listener',
        'failing@test.local',
        hashVerificationToken(rawToken),
        new Date(clock.now().getTime() + 24 * 3600_000),
      );
      const failing = {
        onBrandEmailVerified: async () => {
          throw new Error('db down');
        },
      };
      const withListener = new AuthService(
        queries,
        audit,
        loader,
        tokens,
        config,
        clock,
        undefined,
        failing,
      );

      await expect(withListener.verifyEmail(rawToken)).resolves.toBeUndefined();
      expect(queries.verifications.get('usr-failing-listener')!.verifiedAt).not.toBeNull();
    });

    it('test_FR_USR_07_current_user_reports_pending_verification_until_verified', async () => {
      // ADR-0021 + ADR-0040: phiên đã mở trước khi có dòng xác minh vẫn báo pending tới khi xác minh xong.
      const user = addUser({ email: 'pending@test.local', roles: ['BRAND_ADMIN'] });
      const pair = await auth.login('pending@test.local', PASSWORD, origin);

      queries.addCodeVerification(
        user.id,
        'pending@test.local',
        '123456',
        new Date(clock.now().getTime() + 15 * MS_PER_MINUTE),
      );
      const claims = tokens.verifyAccess(pair.accessToken);
      expect(auth.toCurrentUser(await loader.load(claims)).emailVerificationPending).toBe(true);

      await auth.verifyEmailCode('pending@test.local', '123456', origin);
      // Không đợi hết SESSION_REVOKE_MAX_SEC: xác minh xong là xóa nhớ đệm của tài khoản.
      expect(auth.toCurrentUser(await loader.load(claims)).emailVerificationPending).toBe(false);
    });

    it('test_FR_USR_07_login_blocked_when_unverified_but_wrong_password_still_invalid_credentials', async () => {
      const user = addUser({ email: 'blocked@test.local', roles: ['BRAND_ADMIN'] });
      queries.addCodeVerification(
        user.id,
        'blocked@test.local',
        '654321',
        new Date(clock.now().getTime() + 15 * MS_PER_MINUTE),
      );

      // Sai mật khẩu phải trả INVALID_CREDENTIALS như bình thường, không lộ trạng thái chờ xác minh.
      await expectAppError(
        auth.login('blocked@test.local', 'wrong-password-1', origin),
        'INVALID_CREDENTIALS',
      );
      // Đúng mật khẩu khi chưa xác minh trả EMAIL_NOT_VERIFIED.
      await expectAppError(
        auth.login('blocked@test.local', PASSWORD, origin),
        'EMAIL_NOT_VERIFIED',
      );

      await auth.verifyEmailCode('blocked@test.local', '654321', origin);
      await expect(auth.login('blocked@test.local', PASSWORD, origin)).resolves.toMatchObject({
        user: { emailVerificationPending: false },
      });
    });

    it('test_FR_USR_07_current_user_not_pending_without_verification_record', async () => {
      // Tài khoản do Super Admin tạo không có dòng xác minh, nên không cần xác minh.
      addUser({ email: 'created-by-admin@test.local', roles: ['BRAND_ADMIN'] });
      const pair = await auth.login('created-by-admin@test.local', PASSWORD, origin);
      expect(pair.user.emailVerificationPending).toBe(false);
    });

    it('test_FR_USR_07_verify_email_invalid_token_rejected', async () => {
      await expectAppError(auth.verifyEmail('invalid-token-123'), 'VALIDATION_ERROR');
    });

    it('test_FR_USR_07_verify_email_expired_token_rejected', async () => {
      const rawToken = 'expired-token-123456';
      queries.addVerification(
        'usr-test-expired',
        'expired@test.local',
        hashVerificationToken(rawToken),
        new Date(clock.now().getTime() - 1000),
      );

      await expectAppError(auth.verifyEmail(rawToken), 'VALIDATION_ERROR');
    });

    it('test_FR_USR_07_resend_replaces_code_and_old_code_stops_working', async () => {
      const oldCode = '111222';
      const row = queries.addCodeVerification(
        'usr-resend',
        'resend@test.local',
        oldCode,
        new Date(clock.now().getTime() + 1000),
      );
      const oldHash = row.codeHash;

      await auth.resendVerification(actorOf('usr-resend'), origin);

      expect(row.codeHash).not.toBe(oldHash);
      expect(row.codeExpiresAt?.getTime()).toBe(clock.now().getTime() + 15 * MS_PER_MINUTE);
      await expectAppError(
        auth.verifyEmailCode('resend@test.local', oldCode, origin),
        'VALIDATION_ERROR',
      );
    });

    it('test_FR_USR_07_resend_noop_when_not_required_or_already_verified', async () => {
      // Tài khoản do Super Admin tạo: không có dòng xác minh
      await auth.resendVerification(actorOf('usr-admin-created'), origin);
      expect(queries.verifications.has('usr-admin-created')).toBe(false);

      const row = queries.addCodeVerification(
        'usr-verified',
        'verified@test.local',
        '999888',
        new Date(clock.now().getTime() + 1000),
      );
      row.verifiedAt = clock.now();
      const before = row.codeHash;
      await auth.resendVerification(actorOf('usr-verified'), origin);
      expect(row.codeHash).toBe(before);
    });

    it('test_FR_USR_07_resend_rate_limited_per_account', async () => {
      for (let i = 0; i < 5; i++) {
        await auth.resendVerification(actorOf('usr-spam'), origin);
      }
      await expectAppError(auth.resendVerification(actorOf('usr-spam'), origin), 'RATE_LIMITED');
    });

    it('test_FR_USR_07_dev_flag_disabled_by_default_and_no_token_leaked', async () => {
      const capturedTokens: string[] = [];
      const testSender = {
        sendVerificationEmail: async (_email: string, rawToken: string) => {
          capturedTokens.push(rawToken);
        },
      };

      const customAuth = new AuthService(queries, audit, loader, tokens, config, clock, testSender);
      const res = await customAuth.registerBrand(
        { ...registration('NoLeak'), email: 'noleak@test.local' },
        origin,
      );

      // Token KHÔNG bao giờ trả về trong response API
      expect((res as Record<string, unknown>).token).toBeUndefined();
      expect((res as Record<string, unknown>).rawToken).toBeUndefined();

      // Token KHÔNG bao giờ nằm trong audit log
      const auditEntries = audit.entries.filter((e) => e.action === 'auth.brand.registered');
      expect(auditEntries.length).toBeGreaterThan(0);
      const latestAudit = auditEntries[auditEntries.length - 1]!;
      expect(JSON.stringify(latestAudit.metadata)).not.toContain(capturedTokens[0]);

      // Cờ devLogEmailVerificationToken mặc định là false
      expect(config.devLogEmailVerificationToken).toBe(false);
    });

    it('test_FR_USR_07_dev_flag_in_production_fails_to_start', () => {
      const valid32ByteBase64 = Buffer.alloc(32, 1).toString('base64');
      expect(() => {
        loadConfig({
          APP_ENV: 'production',
          DATABASE_URL: 'postgresql://scent:scent_dev@localhost:5432/scentstation',
          JWT_SECRET: 'production-jwt-secret-minimum-32-characters-long',
          PAYMENT_PROVIDER: 'payos',
          PAYOS_CLIENT_ID: 'client_id',
          PAYOS_API_KEY: 'api_key',
          PAYOS_CHECKSUM_KEY: 'checksum_key',
          PAYOS_RETURN_URL: 'https://example.com/return',
          PAYOS_CANCEL_URL: 'https://example.com/cancel',
          DISPENSE_SIGNING_KEY:
            '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC...\n-----END PRIVATE KEY-----',
          REFUND_ACCOUNT_ENC_KEY: valid32ByteBase64,
          REFUND_CLAIM_TOKEN_SECRET: 'refund-claim-secret-minimum-32-chars-length',
          DEV_LOG_EMAIL_VERIFICATION_TOKEN: 'true',
        });
      }).toThrow(/DEV_LOG_EMAIL_VERIFICATION_TOKEN không được bật ở production/);
    });
  });
});
