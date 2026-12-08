/**
 * Integration test cho xác minh email bằng mã 6 số & chặn đăng nhập khi chưa xác minh (FR-USR-07, ADR-0040).
 *
 * Chạy trên Postgres thật, cắm test double cho EMAIL_VERIFICATION_SENDER để lấy mã 6 số như
 * test_slt_golden_path.test.ts.
 */

import { createHash, randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../../apps/api/src/modules/auth/auth.service.js';
import type { EmailVerificationSender } from '../../apps/api/src/modules/auth/email-verification-sender.js';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';
import { createTestApp } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

class CapturingEmailSender implements EmailVerificationSender {
  sent: { email: string; code: string }[] = [];

  async sendVerificationEmail(email: string, code: string): Promise<void> {
    this.sent.push({ email, code });
  }

  lastFor(email: string): string | undefined {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      if (this.sent[i]!.email.toLowerCase() === email.toLowerCase()) {
        return this.sent[i]!.code;
      }
    }
    return undefined;
  }

  countFor(email: string): number {
    return this.sent.filter((s) => s.email.toLowerCase() === email.toLowerCase()).length;
  }
}

describe('FR-USR-07 — Xác minh email bằng mã 6 số (ADR-0040)', () => {
  let app: NestFastifyApplication;
  let raw: pg.Client;
  let fx: IsolationFixture;
  let sender: CapturingEmailSender;
  const createdBrandIds: string[] = [];
  const createdEmails: string[] = [];

  beforeAll(async () => {
    raw = await openRawClient();
    fx = await seedIsolationFixture(raw);
    app = await createTestApp();

    sender = new CapturingEmailSender();
    app.get(AuthService).setEmailSender(sender);
  }, 120_000);

  afterAll(async () => {
    await raw.query("SET session_replication_role = 'replica'");
    for (const email of createdEmails) {
      await raw.query(`DELETE FROM email_verifications WHERE email = $1`, [email]);
    }
    for (const brandId of createdBrandIds) {
      await raw.query(`DELETE FROM notifications WHERE brand_id = $1`, [brandId]);
      await raw.query(
        `DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE brand_id = $1) OR scope_id = $1`,
        [brandId],
      );
      await raw.query(
        `DELETE FROM refresh_sessions WHERE user_id IN (SELECT id FROM users WHERE brand_id = $1)`,
        [brandId],
      );
      await raw.query(
        `DELETE FROM audit_logs WHERE brand_id = $1 OR actor_id IN (SELECT id FROM users WHERE brand_id = $1)`,
        [brandId],
      );
      await raw.query(`DELETE FROM users WHERE brand_id = $1`, [brandId]);
      await raw.query(`DELETE FROM brands WHERE id = $1`, [brandId]);
    }
    await raw.query("SET session_replication_role = 'origin'");

    await cleanupIsolationFixture(raw, fx);
    await app?.close();
    await raw?.end();
  });

  async function registerBrand(tag: string, ip: string) {
    const email = `code.${tag}.${fx.runId}@test.local`;
    createdEmails.push(email);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register-brand',
      remoteAddress: ip,
      payload: {
        brandName: `Brand ${tag} ${fx.runId}`,
        fullName: `Người đại diện ${tag}`,
        email,
        password: TEST_PASSWORD,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ brandId: string; userId: string; email: string }>();
    createdBrandIds.push(body.brandId);
    const code = sender.lastFor(email)!;
    return { ...body, code };
  }

  it('test_FR_USR_07_register_sends_6_digit_code', async () => {
    const { email, code } = await registerBrand('reg', '10.40.0.1');
    expect(code).toMatch(/^[0-9]{6}$/);

    const row = await raw.query<{
      token_hash: string | null;
      code_hash: string | null;
      code_expires_at: Date | null;
      code_failed_attempts: number;
      verified_at: Date | null;
    }>(
      `SELECT token_hash, code_hash, code_expires_at, code_failed_attempts, verified_at
         FROM email_verifications WHERE email = $1`,
      [email],
    );
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0]!.token_hash).toBeNull();
    expect(row.rows[0]!.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.rows[0]!.code_expires_at).not.toBeNull();
    expect(row.rows[0]!.code_failed_attempts).toBe(0);
    expect(row.rows[0]!.verified_at).toBeNull();
  });

  it('test_FR_USR_07_verify_code_ok', async () => {
    const { brandId, email, code } = await registerBrand('ok', '10.40.0.2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.0.2',
      payload: { email, code },
    });
    expect(res.statusCode).toBe(204);

    const row = await raw.query<{ verified_at: Date | null; code_hash: string | null }>(
      `SELECT verified_at, code_hash FROM email_verifications WHERE email = $1`,
      [email],
    );
    expect(row.rows[0]!.verified_at).not.toBeNull();
    expect(row.rows[0]!.code_hash).toBeNull();

    const notif = await raw.query<{ id: string }>(
      `SELECT id FROM notifications WHERE type = 'BRAND_REGISTERED' AND brand_id = $1`,
      [brandId],
    );
    expect(notif.rows.length).toBeGreaterThanOrEqual(1);
  });

  it('test_FR_USR_07_verify_code_idempotent', async () => {
    const { email, code } = await registerBrand('idem', '10.40.0.3');

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.0.3',
      payload: { email, code },
    });
    expect(first.statusCode).toBe(204);

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.0.3',
      payload: { email, code: '000000' },
    });
    expect(second.statusCode).toBe(204);
  });

  it('test_FR_USR_07_wrong_code_counts_and_locks_after_max', async () => {
    const { email, code } = await registerBrand('lock', '10.40.0.4');
    const wrongCode = code === '000000' ? '999999' : '000000';
    const max = SPEC_CONSTRAINTS.EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS;

    for (let i = 1; i <= max; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify-email/code',
        remoteAddress: `10.40.1.${i}`,
        payload: { email, code: wrongCode },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }

    const row = await raw.query<{ code_hash: string | null; code_failed_attempts: number }>(
      `SELECT code_hash, code_failed_attempts FROM email_verifications WHERE email = $1`,
      [email],
    );
    expect(row.rows[0]!.code_failed_attempts).toBe(max);
    expect(row.rows[0]!.code_hash).toBeNull();

    // Kể cả mã đúng ban đầu cũng bị từ chối sau khi khóa
    const afterLock = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.1.99',
      payload: { email, code },
    });
    expect(afterLock.statusCode).toBe(400);
    expect(afterLock.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('test_FR_USR_07_parallel_guesses_never_exceed_max_attempts', async () => {
    const { email, code } = await registerBrand('race', '10.40.0.9');
    const wrongCode = code === '000000' ? '999999' : '000000';
    const max = SPEC_CONSTRAINTS.EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS;

    // Đoán song song từ nhiều IP, mã đúng gửi cuối cùng. Mỗi lần thử phải xếp hàng sau khóa dòng:
    // mã chỉ còn được chấp nhận khi chưa bị hủy, tức là khi số lần sai còn dưới ngưỡng.
    const guesses = [...Array.from({ length: max * 3 }, () => wrongCode), code];
    const results = await Promise.all(
      guesses.map((guess, i) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/auth/verify-email/code',
          remoteAddress: `10.40.2.${i + 1}`,
          payload: { email, code: guess },
        }),
      ),
    );

    const row = await raw.query<{ verified_at: Date | null; code_failed_attempts: number }>(
      `SELECT verified_at, code_failed_attempts FROM email_verifications WHERE email = $1`,
      [email],
    );
    const { verified_at: verifiedAt, code_failed_attempts: attempts } = row.rows[0]!;
    expect(attempts).toBeLessThanOrEqual(max);
    if (verifiedAt !== null) expect(attempts).toBeLessThan(max);
    expect(results.at(-1)!.statusCode).toBe(verifiedAt !== null ? 204 : 400);
  });

  it('test_FR_USR_07_expired_code_rejected', async () => {
    const { email, code } = await registerBrand('exp', '10.40.0.5');
    await raw.query(
      `UPDATE email_verifications SET code_expires_at = now() - interval '1 minute' WHERE email = $1`,
      [email],
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.0.5',
      payload: { email, code },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('test_FR_USR_07_unknown_email_same_error_as_wrong_code', async () => {
    const { email, code } = await registerBrand('enum', '10.40.0.6');
    const wrongCode = code === '111111' ? '222222' : '111111';

    const wrongRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.2.1',
      payload: { email, code: wrongCode },
    });
    const unknownRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.2.2',
      payload: { email: `missing.${fx.runId}@test.local`, code: wrongCode },
    });

    expect(wrongRes.statusCode).toBe(400);
    expect(unknownRes.statusCode).toBe(400);
    expect(unknownRes.json()).toEqual(wrongRes.json());
  });

  it('test_FR_USR_07_resend_code_cooldown', async () => {
    const { email, code: firstCode } = await registerBrand('cooldown', '10.40.0.7');
    expect(sender.countFor(email)).toBe(1);

    // Trong thời gian cooldown (60s): trả 204 nhưng không gửi thêm email
    const withinCooldown = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/resend-code',
      remoteAddress: '10.40.3.1',
      payload: { email },
    });
    expect(withinCooldown.statusCode).toBe(204);
    expect(sender.countFor(email)).toBe(1);

    // Đẩy last_sent_at lùi quá cooldown
    await raw.query(
      `UPDATE email_verifications
          SET last_sent_at = now() - ($2 || ' seconds')::interval
        WHERE email = $1`,
      [email, String(SPEC_CONSTRAINTS.EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC + 5)],
    );

    const afterCooldown = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/resend-code',
      remoteAddress: '10.40.3.2',
      payload: { email },
    });
    expect(afterCooldown.statusCode).toBe(204);
    expect(sender.countFor(email)).toBe(2);

    const nextCode = sender.lastFor(email)!;
    // Mã mới xác minh được
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.3.3',
      payload: { email, code: nextCode },
    });
    expect(verifyRes.statusCode).toBe(204);
    expect(firstCode).toMatch(/^[0-9]{6}$/);
  });

  it('test_FR_USR_07_resend_code_unknown_email_204', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/resend-code',
      remoteAddress: '10.40.3.4',
      payload: { email: `nobody.${fx.runId}@test.local` },
    });
    expect(res.statusCode).toBe(204);
  });

  it('test_FR_USR_07_login_blocked_until_verified', async () => {
    const { email, code } = await registerBrand('loginblock', '10.40.0.8');

    // Sai mật khẩu vẫn là INVALID_CREDENTIALS (không lộ trạng thái chờ xác minh)
    const wrongPass = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '10.40.4.1',
      payload: { email, password: 'WrongPassword1!' },
    });
    expect(wrongPass.statusCode).toBe(401);
    expect(wrongPass.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });

    // Đúng mật khẩu khi chưa xác minh -> 403 EMAIL_NOT_VERIFIED
    const unverifiedLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '10.40.4.2',
      payload: { email, password: TEST_PASSWORD },
    });
    expect(unverifiedLogin.statusCode).toBe(403);
    expect(unverifiedLogin.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });

    // Xác minh mã -> đăng nhập thành công
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email/code',
      remoteAddress: '10.40.4.3',
      payload: { email, code },
    });
    expect(verifyRes.statusCode).toBe(204);

    const okLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '10.40.4.4',
      payload: { email, password: TEST_PASSWORD },
    });
    expect(okLogin.statusCode).toBe(200);
    expect(okLogin.json<{ accessToken: string }>().accessToken).toBeTruthy();
  });

  it('test_FR_USR_07_legacy_token_still_verifies', async () => {
    const legacyEmail = `legacy.${fx.runId}@test.local`;
    createdEmails.push(legacyEmail);
    const brandId = randomUUID();
    const userId = randomUUID();
    createdBrandIds.push(brandId);

    const pwdRow = await raw.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [fx.superAdminId],
    );
    await raw.query(`INSERT INTO brands (id, code, name, status) VALUES ($1, $2, $3, 'ACTIVE')`, [
      brandId,
      `LEG_${fx.runId.slice(0, 12)}`,
      `Legacy Brand ${fx.runId}`,
    ]);
    await raw.query(
      `INSERT INTO users (id, brand_id, email, password_hash, full_name, status)
       VALUES ($1, $2, $3, $4, 'Legacy Admin', 'ACTIVE')`,
      [userId, brandId, legacyEmail, pwdRow.rows[0]!.password_hash],
    );
    const rawToken = `legacy-verification-token-${randomUUID()}`;
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    await raw.query(
      `INSERT INTO email_verifications (user_id, email, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '24 hours')`,
      [userId, legacyEmail, tokenHash],
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      remoteAddress: '10.40.5.1',
      payload: { token: rawToken },
    });
    expect(res.statusCode).toBe(204);
  });

  it('test_FR_USR_07_super_admin_created_user_not_blocked', async () => {
    // fx.brandAdminAEmail được seed trực tiếp như tài khoản do Super Admin tạo (không có email_verifications)
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '10.40.6.1',
      payload: { email: fx.brandAdminAEmail, password: TEST_PASSWORD },
    });
    expect(loginRes.statusCode).toBe(200);
  });
});
