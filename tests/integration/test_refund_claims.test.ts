/**
 * Phiếu khiếu nại hoàn tiền thủ công (ADR-0012): HTTP thật → guard → service → PostgreSQL thật.
 *
 * Gồm nhóm test trọng yếu "Tài khoản hoàn tiền" (ADR-0012): tài khoản ngân hàng của khách chỉ nằm
 * trong refund_claims dưới dạng mã hóa, chỉ người được phân công xem được, bị xóa khi phiếu đóng, và
 * không lọt sang audit_logs / payment_events / notifications. PR sửa file này cần người review riêng
 * phần test (spec/testing.md).
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  EMAIL_PROVIDER,
  type EmailProvider,
  type EmailSendOptions,
} from '../../apps/api/src/adapters/email/index.js';
import { buildMockWebhook } from '../../apps/api/src/modules/ord/payment/mock-gateway.js';
import { claimTokenFor } from '../../apps/api/src/modules/ord/refund-claims/claimability.js';
import { RefundClaimsService } from '../../apps/api/src/modules/ord/index.js';
import { createTestApp, login, reauth, TEST_REFUND_CLAIM_TOKEN_SECRET } from './helpers/app.js';
import { fakeMp4, uploadEvidence } from './helpers/evidence.js';
import { openRawClient } from './helpers/db.js';
import { kioskFlow } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

/** Số tài khoản dùng để soi rò rỉ — đủ dài và lạ để không trùng dữ liệu khác. */
const ACCOUNT_NUMBER = '9704229988776655';
/** Email liên hệ (ADR-0031) — cũng dùng để soi rò rỉ địa chỉ khách. */
const CONTACT = 'khach.ro-ri.7731@test.local';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let flow: ReturnType<typeof kioskFlow>;
let adminToken: string;
let opsToken: string;
let opsUserId: string;
let opsRoleId: string;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  app = await createTestApp();
  flow = kioskFlow(app, client, fx);
  adminToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;

  // Fixture chưa có Operations Staff — tạo một tài khoản với quyền xử lý hoàn tiền.
  opsRoleId = randomUUID();
  opsUserId = randomUUID();
  const opsEmail = `ops.${fx.runId}@test.local`;
  await client.query(
    `INSERT INTO roles (id, brand_id, code, name, is_system)
     VALUES ($1, NULL, 'OPERATIONS_STAFF', $2, true)`,
    [opsRoleId, `Ops ${fx.runId}`],
  );
  await client.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT $1, p.id FROM permissions p WHERE p.code = ANY($2::varchar[])`,
    [opsRoleId, ['order.view', 'order.refund']],
  );
  await client.query(
    `INSERT INTO users (id, brand_id, email, password_hash, full_name, status)
     SELECT $1, NULL, $2, password_hash, 'Nhan vien van hanh', 'ACTIVE' FROM users WHERE id = $3`,
    [opsUserId, opsEmail, fx.superAdminId],
  );
  await client.query(
    `INSERT INTO user_roles (id, user_id, role_id, scope_type) VALUES ($1, $2, $3, 'PLATFORM')`,
    [randomUUID(), opsUserId, opsRoleId],
  );
  // ADR-0070: nhân viên vận hành chỉ thấy máy mình phụ trách.
  await client.query(`UPDATE machines SET operations_staff_id = $1 WHERE id = $2`, [
    opsUserId,
    fx.machineId,
  ]);
  opsToken = (await login(app, opsEmail, TEST_PASSWORD)).accessToken;
}, 60_000);

afterAll(async () => {
  await client.query(
    `DELETE FROM camera_evidence WHERE refund_claim_id IN (
       SELECT rc.id FROM refund_claims rc JOIN orders o ON o.id = rc.order_id WHERE o.machine_id = $1)`,
    [fx.machineId],
  );
  await client.query(
    `DELETE FROM refund_claims
      WHERE reported_machine_id = $1
         OR order_id IN (SELECT id FROM orders WHERE machine_id = $1)`,
    [fx.machineId],
  );
  // Phiếu tự tạo từ cảnh báo (FR-ALR-13) trỏ tới cảnh báo — xóa trước.
  await client.query(
    `DELETE FROM maintenance_tickets
      WHERE source_alert_id IN (SELECT id FROM alerts WHERE machine_id = $1)`,
    [fx.machineId],
  );
  await client.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM refresh_sessions WHERE user_id = $1`, [opsUserId]);
  await client.query(`DELETE FROM user_roles WHERE user_id = $1`, [opsUserId]);
  // Phiếu mới và phân công báo cho Ops (người có order.refund) — xóa trước khi xóa tài khoản.
  await client.query(`DELETE FROM notifications WHERE recipient_user_id = $1`, [opsUserId]);
  await client.query(
    `UPDATE machines SET operations_staff_id = NULL WHERE operations_staff_id = $1`,
    [opsUserId],
  );
  await client.query(`DELETE FROM users WHERE id = $1`, [opsUserId]);
  await client.query(`DELETE FROM role_permissions WHERE role_id = $1`, [opsRoleId]);
  await client.query(`DELETE FROM roles WHERE id = $1`, [opsRoleId]);
  await flow.cleanup();
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});

// -------------------------------------------------------------------------------------
// Tiện ích
// -------------------------------------------------------------------------------------

/** Đơn khách đã trả tiền mà xịt thất bại (đường thật của FR-ORD-19 do DSP ghi; ở đây đặt thẳng). */
async function failedPaidOrder(slotIndex = 0) {
  const order = await flow.paidOrder(slotIndex);
  await client.query(
    `UPDATE orders SET status = 'FAILED', needs_manual_review = true, failure_code = 'ACTUATOR_FAULT'
      WHERE id = $1`,
    [order.id],
  );
  return order;
}

async function kioskStatus(orderId: string) {
  const res = await app.inject({ method: 'GET', url: `/api/v1/kiosk/orders/${orderId}/status` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ status: string; claimToken: string | null }>();
}

/**
 * Phiếu tự giao cho người phụ trách máy (ADR-0066). Test cần phiếu chưa giao thì gửi lúc máy chưa có người
 * phụ trách, rồi trả lại để ops vẫn xem được máy (ADR-0070).
 */
async function unowned<T>(submit: () => Promise<T>): Promise<T> {
  await client.query(`UPDATE machines SET operations_staff_id = NULL WHERE id = $1`, [
    fx.machineId,
  ]);
  try {
    return await submit();
  } finally {
    await client.query(`UPDATE machines SET operations_staff_id = $1 WHERE id = $2`, [
      opsUserId,
      fx.machineId,
    ]);
  }
}

function submitClaim(orderId: string, overrides: Record<string, unknown> = {}, ip = '10.0.0.1') {
  return app.inject({
    method: 'POST',
    url: '/api/v1/public/refund-claims',
    remoteAddress: ip,
    payload: {
      orderId,
      claimToken: claimTokenFor(TEST_REFUND_CLAIM_TOKEN_SECRET, orderId),
      contact: CONTACT,
      refundAccount: {
        bankBin: '970422',
        accountNumber: ACCOUNT_NUMBER,
        accountName: 'NGUYEN VAN A',
      },
      consent: true,
      ...overrides,
    },
  });
}

async function openClaim(orderId: string, ip?: string): Promise<{ id: string; amount: string }> {
  const res = await submitClaim(orderId, {}, ip);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string; amount: string }>();
}

function asOps(
  method: 'GET' | 'POST',
  url: string,
  payload?: Record<string, unknown>,
  reauthToken?: string,
) {
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${opsToken}`,
      ...(reauthToken ? { 'x-reauth-token': reauthToken } : {}),
    },
    ...(payload === undefined ? {} : { payload }),
  });
}

async function assignToOps(claimId: string) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/refund-claims/${claimId}/assign`,
    // ADR-0066: chỉ tự nhận phiếu chưa có người, không ai giao cho người khác.
    headers: { authorization: `Bearer ${opsToken}` },
    payload: { assigneeId: opsUserId },
  });
  expect(res.statusCode, res.body).toBe(200);
}

/**
 * Gắn một đoạn video camera vào phiếu (ADR-0032) qua HTTP thật — điều kiện để từ chối phiếu khách
 * khai không nhận được lượt xịt (FR-ORD-38). Người gọi phải là Ops đã được phân công.
 */
async function attachEvidence(claimId: string) {
  const window = await asOps('GET', `/refund-claims/${claimId}/evidence-window`);
  expect(window.statusCode, window.body).toBe(200);
  const { from, to } = window.json<{ from: string; to: string }>();
  const res = await uploadEvidence(app, opsToken, `/refund-claims/${claimId}/evidence`, fakeMp4(), {
    recordedFrom: from,
    recordedTo: to,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>();
}

async function claimRow(claimId: string) {
  const res = await client.query<{
    status: string;
    account_ciphertext: Buffer | null;
    contact_ciphertext: Buffer | null;
    account_purged_at: Date | null;
    payout_reference: string | null;
  }>(
    `SELECT status, account_ciphertext, contact_ciphertext, account_purged_at, payout_reference
       FROM refund_claims WHERE id = $1`,
    [claimId],
  );
  return res.rows[0]!;
}

/** Số bảng ngoài refund_claims có chứa chuỗi `needle` (dạng văn bản). */
async function leaksOf(needle: string): Promise<string[]> {
  const checks: [string, string][] = [
    [
      'audit_logs',
      `SELECT 1 FROM audit_logs WHERE coalesce(before_data::text,'') || coalesce(after_data::text,'') || coalesce(metadata::text,'') LIKE $1`,
    ],
    ['payment_events', `SELECT 1 FROM payment_events WHERE payload::text LIKE $1`],
    ['payments', `SELECT 1 FROM payments WHERE coalesce(raw_response::text,'') LIKE $1`],
    ['notifications', `SELECT 1 FROM notifications WHERE coalesce(subject,'') || content LIKE $1`],
    ['alerts', `SELECT 1 FROM alerts WHERE title || coalesce(description,'') LIKE $1`],
  ];
  const leaks: string[] = [];
  for (const [table, query] of checks) {
    const res = await client.query(query, [`%${needle}%`]);
    if ((res.rowCount ?? 0) > 0) leaks.push(table);
  }
  return leaks;
}

// -------------------------------------------------------------------------------------

describe('Phiếu khiếu nại — kiosk và khách (FR-ORD-28, FR-ORD-29)', () => {
  it('test_FR_ORD_28_kiosk_shows_claim_qr_only_for_unserved_paid_orders', async () => {
    const failed = await failedPaidOrder();
    expect((await kioskStatus(failed.id)).claimToken).toBe(
      claimTokenFor(TEST_REFUND_CLAIM_TOKEN_SECRET, failed.id),
    );

    // Đơn khách đã nhận lượt xịt và không chuyển thừa: không có gì để hoàn.
    const served = await flow.paidOrder(1);
    await client.query(
      `UPDATE orders SET status = 'DISPENSED', dispensed_at = now() WHERE id = $1`,
      [served.id],
    );
    expect((await kioskStatus(served.id)).claimToken).toBeNull();

    // Đã gửi khiếu nại thì mã hết hiệu lực — QR không hiện nữa.
    await openClaim(failed.id, '10.0.1.1');
    expect((await kioskStatus(failed.id)).claimToken).toBeNull();
  });

  it('test_FR_ORD_29_customer_submits_refund_claim', async () => {
    const order = await failedPaidOrder();
    const res = await submitClaim(order.id, {}, '10.0.2.1');
    expect(res.statusCode, res.body).toBe(201);
    const receipt = res.json<Record<string, unknown>>();
    expect(receipt).toMatchObject({
      status: 'OPEN',
      amount: order.amount,
      currency: order.currency,
    });
    // Phản hồi cho khách không chứa dữ liệu cá nhân.
    expect(res.body).not.toContain(ACCOUNT_NUMBER);
    expect(res.body).not.toContain(CONTACT);

    // Lưu dạng mã hóa — bản mã không chứa số tài khoản dạng rõ.
    const row = await claimRow(receipt['id'] as string);
    expect(row.account_ciphertext).not.toBeNull();
    expect(row.account_ciphertext!.toString('utf8')).not.toContain(ACCOUNT_NUMBER);
    expect(row.contact_ciphertext!.toString('utf8')).not.toContain(CONTACT);

    // Phiếu mới báo người có order.refund, không báo Brand Admin, không mang dữ liệu cá nhân.
    const notices = await client.query<{ recipient_user_id: string; content: string }>(
      `SELECT recipient_user_id, content FROM notifications
        WHERE type = 'REFUND_CLAIM_SUBMITTED' AND reference_id = $1`,
      [receipt['id']],
    );
    const recipients = notices.rows.map((r) => r.recipient_user_id);
    expect(recipients).toContain(opsUserId);
    const brandRecipients = await client.query(
      `SELECT 1 FROM users WHERE brand_id IS NOT NULL AND id = ANY($1::uuid[])`,
      [recipients],
    );
    expect(brandRecipients.rowCount).toBe(0);
    for (const n of notices.rows) {
      expect(n.content).toContain(order.paymentReference);
      expect(n.content).not.toContain(ACCOUNT_NUMBER);
      expect(n.content).not.toContain(CONTACT);
    }

    // Mã khiếu nại chỉ dùng một lần.
    const again = await submitClaim(order.id, {}, '10.0.2.2');
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'CLAIM_ALREADY_OPEN' });
  });

  it('test_FR_ORD_29_reject_invalid_token_unclaimable_order_and_missing_consent', async () => {
    const order = await failedPaidOrder();
    const badToken = await submitClaim(order.id, { claimToken: 'doan-bua' }, '10.0.3.1');
    expect(badToken.statusCode).toBe(404);
    expect(badToken.json()).toMatchObject({ code: 'NOT_FOUND' });

    const noConsent = await submitClaim(order.id, { consent: false }, '10.0.3.2');
    expect(noConsent.statusCode).toBe(400);

    const served = await flow.paidOrder(1);
    await client.query(
      `UPDATE orders SET status = 'DISPENSED', dispensed_at = now() WHERE id = $1`,
      [served.id],
    );
    const notClaimable = await submitClaim(served.id, {}, '10.0.3.3');
    expect(notClaimable.statusCode).toBe(409);
    expect(notClaimable.json()).toMatchObject({ code: 'ORDER_NOT_CLAIMABLE' });
  });

  it('test_FR_ORD_29_extra_transfer_claim_refunds_only_the_extra_amount', async () => {
    // Khách đã nhận lượt xịt nhưng chuyển khoản hai lần cùng mã QR.
    const order = await flow.paidOrder(2);
    await client.query(
      `UPDATE orders SET status = 'DISPENSED', dispensed_at = now() WHERE id = $1`,
      [order.id],
    );
    const second = buildMockWebhook({
      reference: order.paymentReference,
      amount: order.amount,
      currency: order.currency,
    });
    expect((await flow.sendWebhook(second)).statusCode).toBe(200);

    const claim = await openClaim(order.id, '10.0.4.1');
    expect(claim.amount).toBe(order.amount);
    const row = await client.query<{ refund_order: boolean }>(
      `SELECT refund_order FROM refund_claims WHERE id = $1`,
      [claim.id],
    );
    expect(row.rows[0]!.refund_order).toBe(false);
  });

  it('test_FR_ORD_29_rate_limit_per_ip', async () => {
    const order = await failedPaidOrder();
    const ip = '10.0.5.1';
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push((await submitClaim(order.id, { claimToken: 'sai-ma' }, ip)).statusCode);
    }
    expect(codes.slice(0, 5)).toEqual([404, 404, 404, 404, 404]);
    expect(codes[5]).toBe(429);
    const limited = await submitClaim(order.id, {}, ip);
    expect(limited.json()).toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('Phiếu khiếu nại — Operations Staff (FR-ORD-20, FR-ORD-30)', () => {
  it('test_FR_ORD_30_only_assigned_staff_views_refund_account', async () => {
    const order = await failedPaidOrder();
    const claim = await unowned(() => openClaim(order.id, '10.0.6.1'));

    // Danh sách và chi tiết không bao giờ chứa tài khoản.
    const list = await asOps('GET', '/refund-claims?status=OPEN&pageSize=200');
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(ACCOUNT_NUMBER);
    expect(
      list.json<{ items: { id: string; hasRefundAccount: boolean }[] }>().items,
    ).toContainEqual(expect.objectContaining({ id: claim.id, hasRefundAccount: true }));

    // Chưa được phân công → không xem được, kể cả Super Admin.
    const adminReauth = await reauth(app, adminToken, TEST_PASSWORD);
    const asAdmin = await app.inject({
      method: 'GET',
      url: `/api/v1/refund-claims/${claim.id}/refund-account`,
      headers: { authorization: `Bearer ${adminToken}`, 'x-reauth-token': adminReauth },
    });
    expect(asAdmin.statusCode).toBe(403);
    expect(asAdmin.json()).toMatchObject({ code: 'CLAIM_NOT_ASSIGNED' });

    await assignToOps(claim.id);
    // Tự nhận lại phiếu của chính mình vẫn được; tự nhận thì không tự báo mình (ADR-0066).
    await assignToOps(claim.id);
    const assigned = await client.query(
      `SELECT 1 FROM notifications
        WHERE type = 'REFUND_CLAIM_ASSIGNED' AND reference_id = $1 AND recipient_user_id = $2`,
      [claim.id, opsUserId],
    );
    expect(assigned.rowCount).toBe(0);

    // Được phân công nhưng chưa xác thực lại → REAUTH_REQUIRED.
    const noReauth = await asOps('GET', `/refund-claims/${claim.id}/refund-account`);
    expect(noReauth.statusCode).toBe(403);
    expect(noReauth.json()).toMatchObject({ code: 'REAUTH_REQUIRED' });

    const opsReauth = await reauth(app, opsToken, TEST_PASSWORD);
    const view = await asOps(
      'GET',
      `/refund-claims/${claim.id}/refund-account`,
      undefined,
      opsReauth,
    );
    expect(view.statusCode, view.body).toBe(200);
    expect(view.json()).toEqual({
      bankBin: '970422',
      accountNumber: ACCOUNT_NUMBER,
      accountName: 'NGUYEN VAN A',
      contact: CONTACT,
    });

    // Mỗi lần xem có nhật ký, và nhật ký không chứa dữ liệu tài khoản.
    const audits = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = 'ord.refund_claim.account_viewed' AND target_id = $1
         AND actor_id = $2`,
      [claim.id, opsUserId],
    );
    expect(audits.rowCount).toBe(1);
    expect(await leaksOf(ACCOUNT_NUMBER)).toEqual([]);
  });

  it('test_FR_ORD_20_record_manual_refund_closes_claim_and_order', async () => {
    const order = await failedPaidOrder();
    const claim = await openClaim(order.id, '10.0.7.1');
    await assignToOps(claim.id);

    const payout = await asOps(
      'POST',
      `/refund-claims/${claim.id}/refund`,
      { payoutReference: 'FT26101300001' },
      await reauth(app, opsToken, TEST_PASSWORD),
    );
    expect(payout.statusCode, payout.body).toBe(200);
    expect(payout.json()).toMatchObject({ status: 'REFUNDED', payoutReference: 'FT26101300001' });

    const order2 = await flow.orderRow(order.id);
    expect(order2).toMatchObject({ status: 'REFUNDED', needs_manual_review: false });

    // Phiếu đã đóng thì không thao tác thêm được.
    const again = await asOps(
      'POST',
      `/refund-claims/${claim.id}/refund`,
      { payoutReference: 'FT-LAN-HAI' },
      await reauth(app, opsToken, TEST_PASSWORD),
    );
    expect(again.statusCode).toBe(400);
  });

  it('test_FR_ORD_20_reject_claim_requires_assignee_and_reason', async () => {
    const order = await failedPaidOrder();
    const claim = await unowned(() => openClaim(order.id, '10.0.8.1'));

    const notAssigned = await asOps('POST', `/refund-claims/${claim.id}/reject`, {
      reason: 'Trùng',
    });
    expect(notAssigned.statusCode).toBe(403);
    expect(notAssigned.json()).toMatchObject({ code: 'CLAIM_NOT_ASSIGNED' });

    await assignToOps(claim.id);
    expect(
      (await asOps('POST', `/refund-claims/${claim.id}/reject`, { reason: '' })).statusCode,
    ).toBe(400);
    // FR-ORD-38: khách nói không nhận được lượt xịt — không có hình camera thì không bác được.
    const noEvidence = await asOps('POST', `/refund-claims/${claim.id}/reject`, {
      reason: 'Khách đã được xịt bù tại chỗ',
    });
    expect(noEvidence.statusCode).toBe(409);
    expect(noEvidence.json()).toMatchObject({ code: 'EVIDENCE_REQUIRED' });
    await attachEvidence(claim.id);
    const rejected = await asOps('POST', `/refund-claims/${claim.id}/reject`, {
      reason: 'Khách đã được xịt bù tại chỗ',
    });
    expect(rejected.statusCode, rejected.body).toBe(200);
    expect(rejected.json()).toMatchObject({ status: 'REJECTED' });
    expect((await claimRow(claim.id)).account_ciphertext).toBeNull();
  });
});

describe('Tài khoản hoàn tiền — bất biến dữ liệu (FR-ORD-31, FR-ORD-32, NFR-DAT-04)', () => {
  it('test_FR_ORD_31_account_purged_on_close_and_enforced_by_database', async () => {
    const order = await failedPaidOrder();
    const claim = await openClaim(order.id, '10.0.9.1');
    await assignToOps(claim.id);
    await asOps(
      'POST',
      `/refund-claims/${claim.id}/refund`,
      { payoutReference: 'FT26101300002' },
      await reauth(app, opsToken, TEST_PASSWORD),
    );

    const row = await claimRow(claim.id);
    expect(row.account_ciphertext).toBeNull();
    expect(row.account_purged_at).not.toBeNull();
    // Liên hệ còn giữ thêm REFUND_CLAIM_CONTACT_RETENTION_DAYS ngày.
    expect(row.contact_ciphertext).not.toBeNull();

    // CSDL tự chặn: không thể đóng phiếu mà vẫn còn tài khoản.
    const other = await openClaim((await failedPaidOrder()).id, '10.0.9.2');
    const violation = await client
      .query(
        `UPDATE refund_claims SET status = 'REJECTED', resolution_note = 'x', closed_at = now()
          WHERE id = $1`,
        [other.id],
      )
      .catch((e: { constraint?: string }) => e);
    expect((violation as { constraint?: string }).constraint).toBe(
      'chk_refund_claim_account_purged_on_close',
    );

    expect(await leaksOf(ACCOUNT_NUMBER)).toEqual([]);
    expect(await leaksOf(CONTACT)).toEqual([]);
  });

  it('test_FR_ORD_31_contact_purged_after_retention_with_catch_up', async () => {
    const order = await failedPaidOrder();
    const claim = await openClaim(order.id, '10.0.10.1');
    await assignToOps(claim.id);
    await attachEvidence(claim.id);
    await asOps('POST', `/refund-claims/${claim.id}/reject`, { reason: 'Không đủ điều kiện' });

    // Giả lập dịch vụ tắt qua mốc giữ liên hệ: phiếu đã đóng từ 31 ngày trước.
    await client.query(
      `UPDATE refund_claims SET closed_at = now() - interval '31 days' WHERE id = $1`,
      [claim.id],
    );
    await app.get(RefundClaimsService).runMaintenance();
    expect((await claimRow(claim.id)).contact_ciphertext).toBeNull();
  });

  it('test_FR_ORD_32_expire_stale_claims_and_alert_sla_breach', async () => {
    const stale = await openClaim((await failedPaidOrder()).id, '10.0.11.1');
    const late = await openClaim((await failedPaidOrder()).id, '10.0.11.2');
    await client.query(
      `UPDATE refund_claims SET created_at = now() - interval '31 days' WHERE id = $1`,
      [stale.id],
    );
    await client.query(
      `UPDATE refund_claims SET created_at = now() - interval '25 hours' WHERE id = $1`,
      [late.id],
    );

    const service = app.get(RefundClaimsService);
    await service.runMaintenance();
    // Chạy lại không sinh cảnh báo trùng (FR-ALR-07).
    await service.runMaintenance();

    const staleRow = await claimRow(stale.id);
    expect(staleRow.status).toBe('EXPIRED');
    expect(staleRow.account_ciphertext).toBeNull();
    expect((await claimRow(late.id)).status).toBe('OPEN');

    const alerts = await client.query(
      `SELECT 1 FROM alerts WHERE deduplication_key = $1 AND type = 'REFUND_CLAIM_SLA_BREACHED'`,
      [`REFUND_CLAIM_SLA:${late.id}`],
    );
    expect(alerts.rowCount).toBe(1);
  });
});

// -------------------------------------------------------------------------------------
// ADR-0031 — mã khiếu nại, tra cứu công khai, email cho khách
// -------------------------------------------------------------------------------------

const CODE_FORMAT = /^KN-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;

function track(code: string, ip: string) {
  return app.inject({
    method: 'GET',
    url: `/api/v1/public/refund-claims/${encodeURIComponent(code)}`,
    remoteAddress: ip,
  });
}

/** Ghi lại thư gửi qua EMAIL_PROVIDER — không cần SMTP, đọc được nội dung để soi rò rỉ. */
function captureEmails(result: { success: boolean; error?: string } = { success: true }) {
  const provider = app.get<EmailProvider>(EMAIL_PROVIDER);
  const sent: EmailSendOptions[] = [];
  vi.spyOn(provider, 'send').mockImplementation((options) => {
    sent.push(options);
    return Promise.resolve(result);
  });
  return sent;
}

async function notifiedAudits(claimId: string) {
  const res = await client.query<{ metadata: Record<string, unknown> }>(
    `SELECT metadata FROM audit_logs
      WHERE action = 'ord.refund_claim.customer_notified' AND target_id = $1
      ORDER BY occurred_at`,
    [claimId],
  );
  return res.rows.map((r) => r.metadata);
}

describe('Khách theo dõi phiếu khiếu nại (ADR-0031, FR-ORD-36, FR-ORD-37)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('test_FR_ORD_29_requires_email_and_returns_claim_code', async () => {
    const order = await failedPaidOrder();
    const phone = await submitClaim(order.id, { contact: '0909123456' }, '10.1.0.1');
    expect(phone.statusCode).toBe(400);

    const res = await submitClaim(order.id, { locale: 'en' }, '10.1.0.2');
    expect(res.statusCode, res.body).toBe(201);
    const receipt = res.json<{ id: string; code: string }>();
    expect(receipt.code).toMatch(CODE_FORMAT);

    const row = await client.query<{ public_code: string; locale: string }>(
      `SELECT public_code, locale FROM refund_claims WHERE id = $1`,
      [receipt.id],
    );
    expect(receipt.code.replace(/^KN-|-/g, '')).toBe(row.rows[0]!.public_code);
    expect(row.rows[0]!.locale).toBe('en');
  });

  it('test_FR_ORD_36_track_claim_progress_by_code_without_personal_data', async () => {
    const order = await failedPaidOrder();
    const claim = (await unowned(async () => submitClaim(order.id, {}, '10.1.1.1'))).json<{
      id: string;
      code: string;
    }>();

    const received = await track(claim.code, '10.1.1.2');
    expect(received.statusCode, received.body).toBe(200);
    expect(received.json()).toMatchObject({
      code: claim.code,
      status: 'OPEN',
      stage: 'RECEIVED',
      amount: order.amount,
      currency: order.currency,
      payoutReference: null,
      resolutionNote: null,
    });
    expect(received.json<{ dueAt: string | null }>().dueAt).not.toBeNull();

    // Khách gõ thường, không dấu gạch, nhầm 0 thành O — vẫn ra đúng phiếu.
    const typed = claim.code.replace(/-/g, '').toLowerCase().replace(/0/g, 'o');
    expect((await track(typed, '10.1.1.2')).json()).toMatchObject({ code: claim.code });

    await assignToOps(claim.id);
    expect((await track(claim.code, '10.1.1.2')).json()).toMatchObject({ stage: 'PROCESSING' });

    await attachEvidence(claim.id);
    await asOps('POST', `/refund-claims/${claim.id}/reject`, {
      reason: 'Hình camera cho thấy khách đã nhận lượt xịt',
    });
    const closed = await track(claim.code, '10.1.1.2');
    expect(closed.json()).toMatchObject({
      status: 'REJECTED',
      stage: 'REJECTED',
      dueAt: null,
      resolutionNote: 'Hình camera cho thấy khách đã nhận lượt xịt',
      hasEvidence: true,
    });
    // Không bao giờ lộ tài khoản, email, mã đơn hay người xử lý.
    for (const needle of [ACCOUNT_NUMBER, CONTACT, order.id, opsUserId]) {
      expect(closed.body).not.toContain(needle);
    }

    // Mã sai định dạng và mã đúng định dạng nhưng không tồn tại: cùng câu trả lời.
    for (const wrong of ['khong-phai-ma', 'KN-00000-00000']) {
      const res = await track(wrong, '10.1.1.3');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
    }
  });

  it('test_FR_ORD_36_lookup_rate_limit_per_ip', async () => {
    const ip = '10.1.2.1';
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await track('KN-00000-00000', ip)).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 404)).toBe(true);
    expect(codes[10]).toBe(429);
    // IP khác không bị ảnh hưởng.
    expect((await track('KN-00000-00000', '10.1.2.2')).statusCode).toBe(404);
  });

  it('test_FR_ORD_36_staff_finds_claim_by_code', async () => {
    const order = await failedPaidOrder();
    const claim = (await submitClaim(order.id, {}, '10.1.3.1')).json<{
      id: string;
      code: string;
    }>();
    const spoken = claim.code.toLowerCase();
    const res = await asOps('GET', `/refund-claims?code=${encodeURIComponent(spoken)}`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<{ items: { id: string; code: string }[]; meta: { total: number } }>();
    expect(body.meta.total).toBe(1);
    expect(body.items[0]).toMatchObject({ id: claim.id, code: claim.code });

    const none = await asOps('GET', '/refund-claims?code=khong-hop-le');
    expect(none.json<{ meta: { total: number } }>().meta.total).toBe(0);
  });

  it('test_FR_ORD_37_email_on_create_and_close_without_bank_account', async () => {
    const sent = captureEmails();
    const order = await failedPaidOrder();
    const claim = (await submitClaim(order.id, { locale: 'en' }, '10.1.4.1')).json<{
      id: string;
      code: string;
    }>();

    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(CONTACT);
    expect(sent[0]!.subject).toContain(claim.code);
    // Ngôn ngữ theo trang khiếu nại lúc gửi.
    expect(sent[0]!.subject).toContain('received your claim');
    expect(sent[0]!.text).toContain(`/claim/status?code=${claim.code}&key=`);

    await assignToOps(claim.id);
    await asOps(
      'POST',
      `/refund-claims/${claim.id}/refund`,
      { payoutReference: 'FT26111700001' },
      await reauth(app, opsToken, TEST_PASSWORD),
    );
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain('refunded');

    // Thư chỉ có mã, số tiền, trạng thái, liên kết — không tài khoản, không mã giao dịch.
    for (const mail of sent) {
      expect(mail.subject + mail.text).not.toContain(ACCOUNT_NUMBER);
      expect(mail.subject + mail.text).not.toContain('NGUYEN VAN A');
      expect(mail.subject + mail.text).not.toContain('FT26111700001');
    }

    // Mỗi lần gửi có AuditLog, không kèm địa chỉ email.
    expect(await notifiedAudits(claim.id)).toEqual([
      { kind: 'RECEIPT', status: 'OPEN', delivered: true },
      { kind: 'CLOSED', status: 'REFUNDED', delivered: true },
    ]);
    expect(await leaksOf(CONTACT)).toEqual([]);
  });

  it('test_FR_ORD_37_email_failure_never_blocks_and_is_audited', async () => {
    captureEmails({ success: false, error: 'SMTP down' });
    const order = await failedPaidOrder();
    const res = await submitClaim(order.id, {}, '10.1.5.1');
    expect(res.statusCode, res.body).toBe(201);
    const claim = res.json<{ id: string }>();
    expect(await notifiedAudits(claim.id)).toEqual([
      { kind: 'RECEIPT', status: 'OPEN', delivered: false },
    ]);
  });

  it('test_FR_ORD_37_expired_claim_notifies_customer_once', async () => {
    const sent = captureEmails();
    const claim = (await submitClaim((await failedPaidOrder()).id, {}, '10.1.6.1')).json<{
      id: string;
      code: string;
    }>();
    await client.query(
      `UPDATE refund_claims SET created_at = now() - interval '31 days' WHERE id = $1`,
      [claim.id],
    );
    const service = app.get(RefundClaimsService);
    await service.runMaintenance();
    await service.runMaintenance();

    const closing = sent.filter(
      (m) => m.subject.includes(claim.code) && m.text.includes('hết hạn'),
    );
    expect(closing).toHaveLength(1);
  });
});

// -------------------------------------------------------------------------------------
// ADR-0052 — khiếu nại không cần mã QR sự cố (máy mất điện)
// -------------------------------------------------------------------------------------

/** Email riêng cho từng ca — giới hạn phiếu đang mở tính theo email. */
let manualContactSeq = 0;
const nextContact = () => `mat-dien.${fx.runId}.${++manualContactSeq}@test.local`;

function submitManual(overrides: Record<string, unknown> = {}, ip = '10.2.0.1') {
  return app.inject({
    method: 'POST',
    url: '/api/v1/public/manual-refund-claims',
    remoteAddress: ip,
    payload: {
      machineSerial: fx.machineSerial,
      incident: 'POWER_LOSS',
      paidAt: new Date(Date.now() - 60_000).toISOString(),
      amount: '42000',
      transferContent: 'CT DEN TU NGUYEN VAN A',
      contact: nextContact(),
      refundAccount: {
        bankBin: '970422',
        accountNumber: ACCOUNT_NUMBER,
        accountName: 'NGUYEN VAN A',
      },
      consent: true,
      ...overrides,
    },
  });
}

async function openManual(overrides: Record<string, unknown> = {}, ip?: string) {
  const res = await submitManual(overrides, ip);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string; code: string; amount: string }>();
}

const linkOrder = (claimId: string, orderId: string) =>
  asOps('POST', `/refund-claims/${claimId}/link-order`, { orderId });

interface Declaration {
  transferContent: string | null;
  candidates: {
    orderId: string;
    referenceMatched: boolean;
    claimable: boolean;
    hasClaim: boolean;
  }[];
}

async function declarationOf(claimId: string): Promise<Declaration> {
  const res = await asOps('GET', `/refund-claims/${claimId}/declaration`);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.body).not.toContain(ACCOUNT_NUMBER);
  return res.json<Declaration>();
}

describe('Khiếu nại không cần mã (ADR-0052, FR-ORD-41, FR-ORD-42)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('test_FR_ORD_41_customer_submits_claim_without_code', async () => {
    const sent = captureEmails();
    const contact = nextContact();
    const order = await failedPaidOrder();

    // Có đơn khớp hay không, khách nhận cùng một dạng câu trả lời, không có mã đơn.
    const matched = await unowned(async () =>
      submitManual({ contact, transferContent: order.paymentReference }, '10.2.1.1'),
    );
    const unmatched = await submitManual({ transferContent: 'khong khop don nao' }, '10.2.1.2');
    expect(matched.statusCode, matched.body).toBe(201);
    expect(unmatched.statusCode, unmatched.body).toBe(201);
    const receipt = matched.json<{ id: string; code: string }>();
    expect(Object.keys(receipt)).toEqual(Object.keys(unmatched.json<object>()));
    expect(receipt.code).toMatch(CODE_FORMAT);
    expect(matched.body).not.toContain(order.id);
    expect(matched.body).not.toContain(order.paymentReference);

    expect(sent[0]).toMatchObject({ to: contact });
    expect(sent[0]!.text).toContain(receipt.code);
    expect((await track(receipt.code, '10.2.1.3')).json()).toMatchObject({
      stage: 'RECEIVED',
      amount: '42000.0000',
    });

    // Phiếu chưa có đơn và chưa thuộc thương hiệu nào. Gửi lúc máy chưa có người phụ trách nên chỉ Super
    // Admin được báo (ADR-0070 mục 5).
    const listed = await asOps('GET', `/refund-claims/${receipt.id}`);
    expect(listed.json()).toMatchObject({
      source: 'MANUAL_FORM',
      orderId: null,
      paymentReference: null,
    });
    const notice = await client.query<{ content: string; brand_id: string | null }>(
      `SELECT content, brand_id FROM notifications
        WHERE type = 'REFUND_CLAIM_SUBMITTED' AND reference_id = $1 AND recipient_user_id = $2`,
      [receipt.id, fx.superAdminId],
    );
    expect(notice.rows[0]!.content).toContain('không có mã QR sự cố');
    expect(notice.rows[0]!.brand_id).toBeNull();
  });

  it('test_FR_ORD_41_rejects_unknown_machine_and_bad_declaration', async () => {
    const days = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString();
    const cases: [string, Record<string, unknown>][] = [
      ['machineSerial', { machineSerial: 'KHONG-CO-MAY-NAY' }],
      ['paidAt', { paidAt: days(1) }],
      ['paidAt', { paidAt: days(-31) }],
      ['description', { incident: 'OTHER' }],
      ['amount', { amount: '-5' }],
      ['consent', { consent: false }],
    ];
    for (const [i, [field, overrides]] of cases.entries()) {
      const res = await submitManual(overrides, `10.2.2.${i + 1}`);
      expect(res.statusCode, `${field}: ${res.body}`).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(res.body).toContain(`"path":"${field}"`);
    }
    // Mã máy khách gõ tay không phân biệt hoa thường.
    const typed = await submitManual({ machineSerial: fx.machineSerial.toLowerCase() }, '10.2.2.9');
    expect(typed.statusCode, typed.body).toBe(201);
  });

  it('test_FR_ORD_41_limits_open_claims_per_email', async () => {
    const contact = nextContact();
    const sent = captureEmails();
    for (let i = 1; i <= 3; i++) await openManual({ contact }, `10.2.3.${i}`);
    // Đổi IP và viết hoa email không lách được.
    const fourth = await submitManual({ contact: contact.toUpperCase() }, '10.2.3.4');
    expect(fourth.statusCode).toBe(429);
    expect(fourth.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(sent).toHaveLength(3);

    // Dùng chung giới hạn theo IP với form từ QR.
    const ip = '10.2.3.9';
    for (let i = 0; i < 5; i++) await submitClaim(randomUUID(), { claimToken: 'sai' }, ip);
    expect((await submitManual({}, ip)).statusCode).toBe(429);
  });

  it('test_FR_ORD_41_statement_encrypted_and_purged_with_contact', async () => {
    const secretText = `TRAN THI RO RI ${fx.runId}`;
    const contact = nextContact();
    const claim = await openManual(
      { contact, transferContent: secretText, description: secretText },
      '10.2.4.1',
    );
    const read = async () =>
      (
        await client.query<{ statement_ciphertext: Buffer | null; contact_digest: Buffer | null }>(
          `SELECT statement_ciphertext, contact_digest FROM refund_claims WHERE id = $1`,
          [claim.id],
        )
      ).rows[0]!;
    expect((await read()).statement_ciphertext!.toString('utf8')).not.toContain(secretText);
    expect((await declarationOf(claim.id)).transferContent).toBe(secretText);

    await assignToOps(claim.id);
    await asOps('POST', `/refund-claims/${claim.id}/reject`, { reason: 'Không có giao dịch khớp' });
    for (const needle of [secretText, contact, ACCOUNT_NUMBER]) {
      expect(await leaksOf(needle)).toEqual([]);
    }

    await client.query(
      `UPDATE refund_claims SET closed_at = now() - interval '31 days' WHERE id = $1`,
      [claim.id],
    );
    await app.get(RefundClaimsService).runMaintenance();
    expect(await read()).toEqual({ statement_ciphertext: null, contact_digest: null });
    expect((await declarationOf(claim.id)).transferContent).toBeNull();
  });

  it('test_FR_ORD_42_suggests_matching_orders_first', async () => {
    const byReference = await failedPaidOrder(0);
    const sameMachine = await failedPaidOrder(1);
    const tooFar = await failedPaidOrder(2);
    const served = await flow.paidOrder(3);
    await client.query(
      `UPDATE orders SET status = 'DISPENSED', dispensed_at = now() WHERE id = $1`,
      [served.id],
    );
    await client.query(`UPDATE orders SET paid_at = now() - interval '2 hours' WHERE id = $1`, [
      byReference.id,
    ]);
    await client.query(`UPDATE orders SET paid_at = now() - interval '9 hours' WHERE id = $1`, [
      tooFar.id,
    ]);

    // Ngân hàng chèn thêm chữ, bỏ dấu gạch quanh mã thanh toán.
    const compact = byReference.paymentReference.replace(/-/g, '');
    const claim = await openManual(
      {
        transferContent: `MBVCB.99881 ${compact}-CHUYEN TIEN`,
        paidAt: new Date().toISOString(),
      },
      '10.2.5.1',
    );
    const { candidates } = await declarationOf(claim.id);
    expect(candidates[0]).toMatchObject({
      orderId: byReference.id,
      referenceMatched: true,
      claimable: true,
      hasClaim: false,
    });
    expect(candidates.find((c) => c.orderId === sameMachine.id)).toMatchObject({
      referenceMatched: false,
    });
    expect(candidates.some((c) => c.orderId === tooFar.id)).toBe(false);
    // Đơn đã xịt xong gần giờ nhất vẫn xếp sau đơn cần hoàn, và không chọn được.
    const position = (id: string) => candidates.findIndex((c) => c.orderId === id);
    if (position(served.id) >= 0) {
      expect(position(served.id)).toBeGreaterThan(position(sameMachine.id));
      expect(candidates[position(served.id)]).toMatchObject({ claimable: false });
    }

    // Phiếu từ QR sự cố không có phần khách khai.
    const kiosk = await openClaim((await failedPaidOrder()).id, '10.2.5.2');
    expect((await asOps('GET', `/refund-claims/${kiosk.id}/declaration`)).statusCode).toBe(404);
  });

  it('test_FR_ORD_42_link_order_then_refund', async () => {
    const order = await failedPaidOrder();
    // Khách khai sai số tiền — tiền hoàn phải theo đơn.
    const claim = await unowned(() => openManual({ amount: '999000' }, '10.2.6.1'));

    const notAssigned = await linkOrder(claim.id, order.id);
    expect(notAssigned.statusCode).toBe(403);
    expect(notAssigned.json()).toMatchObject({ code: 'CLAIM_NOT_ASSIGNED' });

    await assignToOps(claim.id);
    const linked = await linkOrder(claim.id, order.id);
    expect(linked.statusCode, linked.body).toBe(200);
    expect(linked.json()).toMatchObject({
      orderId: order.id,
      paymentReference: order.paymentReference,
      amount: order.amount,
      refundOrder: true,
    });
    // Đơn đã có phiếu thì QR sự cố trên máy không còn hiện.
    expect((await kioskStatus(order.id)).claimToken).toBeNull();

    const payout = await asOps(
      'POST',
      `/refund-claims/${claim.id}/refund`,
      { payoutReference: 'FT-MAT-DIEN-1' },
      await reauth(app, opsToken, TEST_PASSWORD),
    );
    expect(payout.statusCode, payout.body).toBe(200);
    expect(await flow.orderRow(order.id)).toMatchObject({
      status: 'REFUNDED',
      needs_manual_review: false,
    });
    expect((await claimRow(claim.id)).account_ciphertext).toBeNull();
    const audit = await client.query(
      `SELECT 1 FROM audit_logs
        WHERE action = 'ord.refund_claim.order_linked' AND target_id = $1 AND actor_id = $2`,
      [claim.id, opsUserId],
    );
    expect(audit.rowCount).toBe(1);
  });

  it('test_FR_ORD_42_link_rejects_unclaimable_claimed_and_kiosk_claims', async () => {
    const claim = await openManual({}, '10.2.7.1');
    await assignToOps(claim.id);

    const served = await flow.paidOrder(1);
    await client.query(
      `UPDATE orders SET status = 'DISPENSED', dispensed_at = now() WHERE id = $1`,
      [served.id],
    );
    expect((await linkOrder(claim.id, served.id)).json()).toMatchObject({
      code: 'ORDER_NOT_CLAIMABLE',
    });

    const taken = await failedPaidOrder();
    const kiosk = await openClaim(taken.id, '10.2.7.2');
    expect((await linkOrder(claim.id, taken.id)).json()).toMatchObject({
      code: 'CLAIM_ALREADY_OPEN',
    });
    expect((await linkOrder(claim.id, randomUUID())).statusCode).toBe(404);

    const free = await failedPaidOrder();
    await assignToOps(kiosk.id);
    expect((await linkOrder(kiosk.id, free.id)).statusCode).toBe(400);

    // Chọn nhầm thì chọn lại được, tới khi đã gắn bằng chứng camera của đơn đang chọn.
    const other = await failedPaidOrder(1);
    expect((await linkOrder(claim.id, free.id)).statusCode).toBe(200);
    expect((await linkOrder(claim.id, other.id)).json()).toMatchObject({ orderId: other.id });
    await attachEvidence(claim.id);
    expect((await linkOrder(claim.id, free.id)).statusCode).toBe(400);
  });

  it('test_FR_ORD_42_unlinked_claim_cannot_be_refunded_but_can_be_rejected', async () => {
    const claim = await openManual({}, '10.2.8.1');
    await assignToOps(claim.id);
    const payout = await asOps(
      'POST',
      `/refund-claims/${claim.id}/refund`,
      { payoutReference: 'FT-KHONG-DON' },
      await reauth(app, opsToken, TEST_PASSWORD),
    );
    expect(payout.statusCode).toBe(400);
    expect((await claimRow(claim.id)).status).toBe('OPEN');

    // CSDL tự chặn, kể cả khi code bỏ sót.
    const violation = await client
      .query(
        `UPDATE refund_claims SET status = 'REFUNDED', payout_reference = 'x', closed_at = now(),
                account_ciphertext = NULL, account_purged_at = now() WHERE id = $1`,
        [claim.id],
      )
      .catch((e: { constraint?: string }) => e);
    expect((violation as { constraint?: string }).constraint).toBe(
      'chk_refund_claim_refunded_has_order',
    );

    // Chưa có đơn thì không có lượt xịt để trích hình — từ chối không cần bằng chứng camera.
    const rejected = await asOps('POST', `/refund-claims/${claim.id}/reject`, {
      reason: 'Không tìm thấy giao dịch khớp thông tin đã khai',
    });
    expect(rejected.statusCode, rejected.body).toBe(200);

    // Đã nối đơn thì vẫn phải có bằng chứng (FR-ORD-38).
    const linked = await openManual({}, '10.2.8.2');
    await assignToOps(linked.id);
    await linkOrder(linked.id, (await failedPaidOrder()).id);
    expect(
      (await asOps('POST', `/refund-claims/${linked.id}/reject`, { reason: 'x' })).json(),
    ).toMatchObject({ code: 'EVIDENCE_REQUIRED' });
  });

  it('test_FR_ORD_42_unlinked_claim_raises_sla_alert', async () => {
    const claim = await openManual({}, '10.2.9.1');
    await client.query(
      `UPDATE refund_claims SET created_at = now() - interval '25 hours' WHERE id = $1`,
      [claim.id],
    );
    await app.get(RefundClaimsService).runMaintenance();
    const alert = await client.query<{ machine_id: string; brand_id: string | null }>(
      `SELECT machine_id, brand_id FROM alerts WHERE deduplication_key = $1`,
      [`REFUND_CLAIM_SLA:${claim.id}`],
    );
    expect(alert.rows).toEqual([{ machine_id: fx.machineId, brand_id: null }]);
  });
});
