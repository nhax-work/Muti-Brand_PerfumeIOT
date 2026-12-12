/**
 * Hàng trả bị hỏng khi vận chuyển (FR-EXP-29 ÷ 31, FR-SLT-44, ADR-0037 mục 8) trên PostgreSQL thật.
 *
 * Fixture: chai 0, 1 của thương hiệu A; chai 2 của thương hiệu B. Mỗi test dùng một phiếu trả hàng của A
 * có chai 0 và 1, trên hóa đơn 0.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ReturnShipmentService } from '../../apps/api/src/modules/exp/index.js';
import { asUser, createTestApp, login, reauth, TEST_MEDIA_PUBLIC_BASE_URL } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let staff: PlatformStaff;
let shipments: ReturnShipmentService;
let adminToken: string;
let staffToken: string;
let admin: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;
let inventory: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  staff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', [
    'inventory.manage',
    'inventory.adjust',
  ]);
  app = await createTestApp();
  shipments = app.get(ReturnShipmentService);
  adminToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  staffToken = (await login(app, staff.email, TEST_PASSWORD)).accessToken;
  admin = asUser(app, adminToken);
  inventory = asUser(app, staffToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

const ago = (ms: number) => new Date(Date.now() - ms);

async function reset(): Promise<void> {
  const own = [[fx.brandA]];
  await client.query(`DELETE FROM storage_compensations WHERE brand_id = ANY($1::uuid[])`, own);
  await client.query(
    `DELETE FROM bottle_return_damage_reports WHERE brand_id = ANY($1::uuid[])`,
    own,
  );
  await client.query(
    `UPDATE bottles SET status = 'IN_STOCK', bottle_return_id = NULL, damaged_at = NULL,
                        damage_reason = NULL, expires_at = now() + interval '1 year'
      WHERE id = ANY($1::uuid[])`,
    [[fx.bottles[0], fx.bottles[1]]],
  );
  await client.query(`DELETE FROM bottle_returns WHERE brand_id = ANY($1::uuid[])`, own);
  await client.query(`UPDATE brands SET status = 'ACTIVE', suspended_at = NULL WHERE id = $1`, [
    fx.brandA,
  ]);
  await client.query(
    `UPDATE machine_slots SET active_bottle_id = NULL WHERE id = ANY($1::uuid[])`,
    [[fx.slots[0], fx.slots[1]]],
  );
  await client.query(
    `UPDATE fragrance_products SET full_bottle_retail_price = 1000000 WHERE brand_id = $1`,
    [fx.brandA],
  );
  // Giá trị hàng tính theo ml còn trong chai (ADR-0038 mục 5.5): chai đầy 50/50 ml đáng đúng giá bán lẻ.
  await client.query(
    `UPDATE bottles SET current_estimated_ml = initial_volume_ml WHERE id = ANY($1::uuid[])`,
    [[fx.bottles[0], fx.bottles[1]]],
  );
  // Gói bồi thường 60%, hạn mức 1.000.000 đ: đủ một chai (600.000) và một phần chai thứ hai.
  await client.query(
    `UPDATE slot_rentals SET storage_coverage_percent = 60, storage_coverage_cap = 1000000
      WHERE id = $1`,
    [fx.rentals[0]],
  );
}

beforeEach(reset);

afterAll(async () => {
  await reset();
  await cleanupIsolationFixture(client, fx);
  await staff.cleanup();
  await app.close();
  await client.end();
});

interface ReturnSetup {
  readonly method?: 'SHIP_TO_BRAND' | 'WAREHOUSE_PICKUP';
  readonly photos?: readonly string[];
  readonly handedOverAt?: Date | null;
  readonly handedOverBy?: string;
  readonly receivedAt?: Date | null;
}

/** Phiếu trả hàng có chai 0 và 1 của thương hiệu A. */
async function createReturn(setup: ReturnSetup = {}): Promise<string> {
  const id = randomUUID();
  const method = setup.method ?? 'SHIP_TO_BRAND';
  const handedOver = setup.handedOverAt ?? null;
  await client.query(
    `INSERT INTO bottle_returns (id, slot_rental_id, brand_id, return_method, shipping_address,
                                 ready_at, pickup_deadline, created_by, handed_over_at,
                                 handed_over_by, recipient_name, tracking_number, packing_photos,
                                 received_at)
     VALUES ($1, $2, $3, $4::bottle_return_method, $5, $6, now() + interval '10 days', $7, $8,
             $9, $10, $11, $12::jsonb, $13)`,
    [
      id,
      fx.rentals[0],
      fx.brandA,
      method,
      method === 'SHIP_TO_BRAND' ? '12 Nguyễn Huệ' : null,
      ago(30 * DAY_MS),
      fx.superAdminId,
      handedOver,
      handedOver ? (setup.handedOverBy ?? staff.userId) : null,
      handedOver ? 'Bưu tá' : null,
      handedOver ? 'VN123' : null,
      JSON.stringify(setup.photos ?? ['returns/a.webp']),
      setup.receivedAt ?? null,
    ],
  );
  await client.query(
    `UPDATE bottles SET status = 'RETURNED_TO_BRAND', bottle_return_id = $2
      WHERE id = ANY($1::uuid[])`,
    [[fx.bottles[0], fx.bottles[1]], id],
  );
  return id;
}

/** Phiếu đã nhận hàng `hoursAgo` giờ trước. */
const receivedReturn = (hoursAgo = 1, setup: ReturnSetup = {}) =>
  createReturn({ handedOverAt: ago(3 * DAY_MS), receivedAt: ago(hoursAgo * HOUR_MS), ...setup });

async function upload(returnId: string, file: Buffer, token = staffToken) {
  const boundary = '----packing-photo';
  return app.inject({
    method: 'POST',
    url: `/api/v1/bottle-returns/${returnId}/packing-photos`,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n` +
          'Content-Type: image/jpeg\r\n\r\n',
      ),
      file,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}

const photo = (red: number) =>
  sharp({ create: { width: 20, height: 20, channels: 3, background: { r: red, g: 0, b: 0 } } })
    .jpeg()
    .toBuffer();

interface ReturnBody {
  id: string;
  packingPhotoUrls: string[];
  awaitingReceipt: boolean;
  receivedAt: string | null;
  autoReceived: boolean;
  damageReportUntil: string | null;
  hasPendingDamageReport: boolean;
}

interface ReportBody {
  id: string;
  status: string;
  compensationAmount: string | null;
  noCompensationReason: string | null;
  decisionNote: string | null;
}

const codeOf = (res: { json: <T>() => T }) => res.json<{ code: string }>().code;

const report = (user: typeof brandA, returnId: string, body: Record<string, unknown> = {}) =>
  user('POST', `/bottle-returns/${returnId}/damage-reports`, {
    payload: {
      bottleId: fx.bottles[0],
      description: 'Chai vỡ nắp',
      evidenceUrl: 'https://example.com/video',
      ...body,
    },
  });

async function reported(returnId: string, body: Record<string, unknown> = {}): Promise<string> {
  const res = await report(brandA, returnId, body);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<ReportBody>().id;
}

async function decide(id: string, action: 'approve' | 'reject', payload: object = {}) {
  return admin('POST', `/bottle-return-damage-reports/${id}/${action}`, {
    payload: payload as Record<string, unknown>,
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });
}

const handover = (returnId: string, body: Record<string, unknown> = {}) =>
  inventory('POST', `/bottle-returns/${returnId}/handover`, {
    payload: { recipientName: 'Bưu tá', trackingNumber: 'VN123', ...body },
  });

describe('FR-EXP-29 — ảnh đóng gói', () => {
  it('test_FR_EXP_29_photo_required_before_handover — thiếu ảnh thì không bàn giao; nhận tại kho không cần ảnh', async () => {
    const id = await createReturn({ photos: [] });
    expect(codeOf(await handover(id))).toBe('RETURN_PACKING_PHOTO_REQUIRED');

    const uploaded = await upload(id, await photo(10));
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    const urls = uploaded.json<ReturnBody>().packingPhotoUrls;
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatch(
      new RegExp(`^${TEST_MEDIA_PUBLIC_BASE_URL}/returns/${id}-[0-9a-f]+\\.webp$`),
    );
    const done = await handover(id);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json()).toMatchObject({ awaitingReceipt: true, receivedAt: null });
    // Sau bàn giao không thêm ảnh nữa.
    expect(codeOf(await upload(id, await photo(20)))).toBe('RENTAL_NOT_ACTIVE');

    await reset();
    const pickup = await createReturn({ method: 'WAREHOUSE_PICKUP', photos: [] });
    expect(codeOf(await upload(pickup, await photo(10)))).toBe('RENTAL_NOT_ACTIVE');
    const picked = await inventory('POST', `/bottle-returns/${pickup}/handover`, {
      payload: { recipientName: 'Nguyễn Văn A' },
    });
    expect(picked.statusCode, picked.body).toBe(200);
    expect(picked.json()).toMatchObject({ awaitingReceipt: false });
  });

  it('test_FR_EXP_29_photo_rules — kiểm nội dung tệp, không lưu trùng, tối đa theo cấu hình kể cả khi tải song song', async () => {
    const id = await createReturn({ photos: [] });
    expect((await upload(id, Buffer.from('không phải ảnh'))).statusCode).toBe(415);
    await upload(id, await photo(10));
    const same = await upload(id, await photo(10));
    expect(same.json<ReturnBody>().packingPhotoUrls).toHaveLength(1);

    const codes = (
      await Promise.all([60, 110, 160, 210].map(async (c) => upload(id, await photo(c))))
    ).map((r) => r.statusCode);
    expect(codes.filter((c) => c === 200)).toHaveLength(2);
    expect(codes.filter((c) => c === 400)).toHaveLength(2);
    const row = await client.query<{ n: number }>(
      `SELECT jsonb_array_length(packing_photos) AS n FROM bottle_returns WHERE id = $1`,
      [id],
    );
    expect(row.rows[0]!.n).toBe(3);

    const brandToken = (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken;
    expect((await upload(id, await photo(1), brandToken)).statusCode).toBe(403);
  });

  it('test_FR_EXP_29_handover_time_not_in_future — thời điểm bàn giao ở tương lai được ghi là hiện tại', async () => {
    const id = await createReturn();
    const res = await handover(id, {
      handedOverAt: new Date(Date.now() + 5 * DAY_MS).toISOString(),
    });
    expect(res.statusCode, res.body).toBe(200);
    const at = new Date(res.json<{ handedOverAt: string }>().handedOverAt).getTime();
    expect(at).toBeLessThanOrEqual(Date.now());
  });
});

describe('FR-EXP-30 — xác nhận đã nhận hàng', () => {
  it('test_FR_EXP_30_brand_confirms_once — chỉ Brand Admin của phiếu, một lần, sau khi đã bàn giao', async () => {
    const id = await createReturn();
    const receive = (user: typeof brandA) => user('POST', `/bottle-returns/${id}/receive`);
    expect(codeOf(await receive(brandA))).toBe('RENTAL_NOT_ACTIVE');
    expect((await handover(id)).statusCode).toBe(200);
    expect((await receive(brandB)).statusCode).toBe(403);
    expect((await receive(admin)).statusCode).toBe(403);

    const res = await receive(brandA);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<ReturnBody>();
    expect(body).toMatchObject({ awaitingReceipt: false, autoReceived: false });
    expect(new Date(body.damageReportUntil!).getTime() - new Date(body.receivedAt!).getTime()).toBe(
      48 * HOUR_MS,
    );
    expect(codeOf(await receive(brandA))).toBe('RENTAL_NOT_ACTIVE');
  });

  it('test_FR_EXP_30_auto_receive_at_exact_deadline — job chạy trễ vẫn ghi đúng mốc 7 ngày; chưa tới hạn thì không', async () => {
    const handedOverAt = ago(8 * DAY_MS);
    const id = await createReturn({ handedOverAt });
    expect(await shipments.autoReceive()).toBe(1);
    const body = (await brandA('GET', `/bottle-returns/${id}`)).json<ReturnBody>();
    expect(body.autoReceived).toBe(true);
    expect(new Date(body.receivedAt!).getTime()).toBe(handedOverAt.getTime() + 7 * DAY_MS);
    expect(await shipments.autoReceive()).toBe(0);

    await reset();
    await createReturn({ handedOverAt: ago(6 * DAY_MS) });
    expect(await shipments.autoReceive()).toBe(0);
  });

  it('test_FR_EXP_30_ignores_returns_before_rollout — phiếu bàn giao trước khi triển khai không áp dụng', async () => {
    const id = await createReturn({ photos: [], handedOverAt: ago(30 * DAY_MS) });
    expect(await shipments.autoReceive()).toBe(0);
    expect(codeOf(await brandA('POST', `/bottle-returns/${id}/receive`))).toBe('RENTAL_NOT_ACTIVE');
    expect(codeOf(await report(brandA, id))).toBe('RENTAL_NOT_ACTIVE');
  });
});

describe('FR-EXP-31 — báo hỏng', () => {
  it('test_FR_EXP_31_window — chưa nhận thì chưa báo được; còn hạn 48 giờ thì được, quá hạn thì không', async () => {
    const notReceived = await createReturn({ handedOverAt: ago(DAY_MS) });
    expect(codeOf(await report(brandA, notReceived))).toBe('RENTAL_NOT_ACTIVE');

    await reset();
    const inside = await receivedReturn(47.9);
    await reported(inside);
    expect(
      (await admin('GET', `/bottle-returns/${inside}`)).json<ReturnBody>().hasPendingDamageReport,
    ).toBe(true);

    await reset();
    const outside = await receivedReturn(48.01);
    expect(codeOf(await report(brandA, outside))).toBe('RETURN_DAMAGE_WINDOW_CLOSED');
  });

  it('test_FR_EXP_31_input_rules — link không hợp lệ, chai ngoài phiếu, báo lần hai', async () => {
    const id = await receivedReturn();
    for (const evidenceUrl of ['http://example.com/a', 'https://a:b@example.com', 'abc']) {
      expect((await report(brandA, id, { evidenceUrl })).statusCode).toBe(400);
    }
    expect((await report(brandA, id, { description: '  ' })).statusCode).toBe(400);
    expect((await report(brandA, id, { bottleId: fx.bottles[2] })).statusCode).toBe(403);
    expect((await report(brandB, id)).statusCode).toBe(403);
    expect((await report(admin, id)).statusCode).toBe(403);

    const codes = (await Promise.all([report(brandA, id), report(brandA, id)]))
      .map((r) => r.statusCode)
      .sort();
    expect(codes).toEqual([201, 400]);
    await reported(id, { bottleId: fx.bottles[1] });
  });

  it('test_FR_EXP_31_list_scope — Super Admin và Brand Admin của phiếu xem được; bên khác thì không', async () => {
    const id = await receivedReturn();
    await reported(id);
    const url = `/bottle-returns/${id}/damage-reports`;
    for (const user of [admin, brandA]) {
      const res = await user('GET', url);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json<{ items: ReportBody[] }>().items).toHaveLength(1);
    }
    expect((await brandB('GET', url)).statusCode).toBe(403);
    expect((await inventory('GET', url)).statusCode).toBe(403);
    expect((await brandB('GET', `/bottle-returns/${id}`)).statusCode).toBe(403);
  });

  it('test_FR_EXP_31_approve_compensates_once — chai sang DAMAGED và có đúng một khoản đền, kể cả khi duyệt hai lần cùng lúc', async () => {
    const id = await receivedReturn();
    const reportId = await reported(id);
    const results = await Promise.all([decide(reportId, 'approve'), decide(reportId, 'approve')]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(codeOf(results.find((r) => r.statusCode === 409)!)).toBe(
      'RETURN_DAMAGE_ALREADY_DECIDED',
    );
    expect(results.find((r) => r.statusCode === 200)!.json()).toMatchObject({
      status: 'APPROVED',
      compensationAmount: '600000.0000',
      compensationStatus: 'PENDING',
      noCompensationReason: null,
    });
    const rows = await client.query<{ status: string; n: string }>(
      `SELECT b.status, (SELECT count(*) FROM storage_compensations c WHERE c.bottle_id = b.id) AS n
         FROM bottles b WHERE b.id = $1`,
      [fx.bottles[0]],
    );
    expect(rows.rows[0]).toEqual({ status: 'DAMAGED', n: '1' });
    expect(codeOf(await decide(reportId, 'reject', { reason: 'x' }))).toBe(
      'RETURN_DAMAGE_ALREADY_DECIDED',
    );
  });

  it('test_FR_EXP_31_no_compensation_reason — không được đền thì vẫn duyệt và có lý do', async () => {
    const approveFirst = async () => {
      const res = await decide(await reported(await receivedReturn()), 'approve');
      expect(res.statusCode, res.body).toBe(200);
      return res.json<ReportBody>();
    };
    await client.query(`UPDATE slot_rentals SET storage_coverage_cap = 0 WHERE id = $1`, [
      fx.rentals[0],
    ]);
    expect(await approveFirst()).toMatchObject({
      status: 'APPROVED',
      compensationAmount: null,
      noCompensationReason: 'COVERAGE_USED_UP',
    });

    await reset();
    await client.query(
      `UPDATE slot_rentals SET storage_coverage_percent = NULL, storage_coverage_cap = NULL
        WHERE id = $1`,
      [fx.rentals[0]],
    );
    expect(await approveFirst()).toMatchObject({ noCompensationReason: 'NO_COVERAGE' });

    await reset();
    await client.query(
      `UPDATE fragrance_products SET full_bottle_retail_price = NULL WHERE brand_id = $1`,
      [fx.brandA],
    );
    expect(await approveFirst()).toMatchObject({ noCompensationReason: 'NO_RETAIL_PRICE' });

    await reset();
    await client.query(`UPDATE bottles SET expires_at = now() - interval '1 day' WHERE id = $1`, [
      fx.bottles[0],
    ]);
    expect(await approveFirst()).toMatchObject({ noCompensationReason: 'BOTTLE_EXPIRED' });
  });

  it('test_FR_EXP_31_expiry_checked_at_report_time — chai hết hạn trong lúc chờ duyệt vẫn được đền; chai thứ hai chỉ còn phần hạn mức', async () => {
    const id = await receivedReturn();
    const first = await reported(id);
    const second = await reported(id, { bottleId: fx.bottles[1] });
    await client.query(
      `UPDATE bottle_return_damage_reports SET created_at = now() - interval '2 hours' WHERE id = $1`,
      [first],
    );
    await client.query(`UPDATE bottles SET expires_at = now() - interval '1 hour' WHERE id = $1`, [
      fx.bottles[0],
    ]);
    expect((await decide(first, 'approve')).json()).toMatchObject({
      compensationAmount: '600000.0000',
    });
    expect((await decide(second, 'approve', { note: 'Đối chiếu ảnh kho' })).json()).toMatchObject({
      compensationAmount: '400000.0000',
      decisionNote: 'Đối chiếu ảnh kho',
    });
  });

  it('test_FR_EXP_31_reject_needs_reason — từ chối phải có lý do, chai không đổi', async () => {
    const reportId = await reported(await receivedReturn());
    expect((await decide(reportId, 'reject', { reason: ' ' })).statusCode).toBe(400);
    const res = await decide(reportId, 'reject', { reason: 'Ảnh kho cho thấy chai nguyên vẹn' });
    expect(res.json()).toMatchObject({
      status: 'REJECTED',
      decisionNote: 'Ảnh kho cho thấy chai nguyên vẹn',
      noCompensationReason: null,
    });
    const bottle = await client.query(`SELECT status FROM bottles WHERE id = $1`, [fx.bottles[0]]);
    expect(bottle.rows[0]).toEqual({ status: 'RETURNED_TO_BRAND' });
  });

  it('test_FR_EXP_31_no_self_review — người bàn giao không tự xử lý; cần đúng quyền và xác thực lại', async () => {
    const reportId = await reported(await receivedReturn(1, { handedOverBy: fx.superAdminId }));
    for (const action of ['approve', 'reject'] as const) {
      const res = await decide(reportId, action, { reason: 'x' });
      expect(res.statusCode).toBe(403);
      expect(codeOf(res)).toBe('FORBIDDEN_SCOPE');
    }
    const url = `/bottle-return-damage-reports/${reportId}/approve`;
    expect(codeOf(await admin('POST', url, { payload: {} }))).toBe('REAUTH_REQUIRED');
    expect((await brandA('POST', url, { payload: {} })).statusCode).toBe(403);
    expect((await inventory('POST', url, { payload: {} })).statusCode).toBe(403);
  });

  it('test_FR_BND_11_approve_allowed_payout_blocked — thương hiệu bị giữ: duyệt được nhưng chưa chi được khoản đền', async () => {
    const reportId = await reported(await receivedReturn());
    await client.query(
      `UPDATE brands SET status = 'SUSPENDED', suspended_at = now() WHERE id = $1`,
      [fx.brandA],
    );
    const approved = await decide(reportId, 'approve');
    expect(approved.statusCode, approved.body).toBe(200);
    const compensation = await client.query<{ id: string }>(
      `SELECT id FROM storage_compensations WHERE bottle_id = $1`,
      [fx.bottles[0]],
    );
    const payout = await admin(
      'POST',
      `/storage-compensations/${compensation.rows[0]!.id}/payout`,
      {
        payload: { payoutReference: 'FT-1' },
        headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
      },
    );
    expect(codeOf(payout)).toBe('BRAND_SUSPENDED');
  });

  it('test_FR_SLT_44_handed_over_bottle_only_in_this_flow — ghi hỏng thường vẫn từ chối chai đã bàn giao', async () => {
    await receivedReturn();
    const boundary = '----scentstation-exp-damage';
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n` +
          `${JSON.stringify({ reason: 'Vỡ' })}\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="photos"; filename="dmg.jpg"\r\n` +
          'Content-Type: image/jpeg\r\n\r\n',
      ),
      await sampleJpeg(42),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/bottles/${fx.bottles[0]}/mark-damaged`,
      headers: {
        authorization: `Bearer ${staffToken}`,
        'x-reauth-token': await reauth(app, staffToken, TEST_PASSWORD),
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });
    expect(codeOf(res), res.body).toBe('VALIDATION_ERROR');
  });
});
