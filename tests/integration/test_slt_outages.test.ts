/**
 * Bù ngày thuê khi máy ngừng bán (FR-SLT-57, 58, FR-EXP-14, ADR-0037 mục 5) trên PostgreSQL thật.
 *
 * Fixture: slot 0, 1 của thương hiệu A; slot 2, 3 của thương hiệu B; slot 4 đã thanh lý.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OutageService, SltJobs } from '../../apps/api/src/modules/slt/index.js';
import { RevService } from '../../apps/api/src/modules/rev/index.js';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let outages: OutageService;
let jobs: SltJobs;
let adminToken: string;
let admin: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  // Đưa đơn của fixture về tháng chưa chốt, để doanh thu của chúng không trừ vào phí của test.
  await client.query(
    `UPDATE orders SET paid_at = now() WHERE machine_id = $1 AND paid_at IS NOT NULL`,
    [fx.machineId],
  );
  app = await createTestApp();
  outages = app.get(OutageService);
  jobs = app.get(SltJobs);
  adminToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  admin = asUser(app, adminToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

/** Xóa dữ liệu của test trước và đưa hóa đơn về ACTIVE còn dài hạn. */
async function reset(): Promise<void> {
  await client.query(`DELETE FROM rental_extensions WHERE brand_id = ANY($1::uuid[])`, [
    [fx.brandA, fx.brandB],
  ]);
  await client.query(`DELETE FROM machine_outages WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM machine_status_histories WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM brand_payout_grace_fees WHERE brand_id = $1`, [fx.brandA]);
  await client.query(`DELETE FROM rental_grace_fees WHERE brand_id = $1`, [fx.brandA]);
  await client.query(`DELETE FROM brand_payouts WHERE brand_id = $1`, [fx.brandA]);
  await client.query(`DELETE FROM orders WHERE payment_reference LIKE 'OUTAGE-%'`);
  await client.query(
    `DELETE FROM slot_rentals WHERE previous_rental_id = ANY($1::uuid[]) OR id = ANY($2::uuid[])`,
    [fx.rentals, extraRentals.splice(0)],
  );
  await client.query(
    `UPDATE machines SET status = 'ONLINE', operating_mode = 'NORMAL',
                         outage_tracked_since = now() - interval '300 days'
      WHERE id = $1`,
    [fx.machineId],
  );
  // Đưa kỳ ra xa rồi mới đặt lại, để không chồng kỳ trên cùng slot giữa chừng.
  for (const index of [0, 1, 2, 3]) {
    await setPeriod(index, ago(200 * DAY_MS), inFuture(100 * DAY_MS));
  }
  await client.query(
    `UPDATE bottles SET status = 'INSTALLED', owner = 'BRAND', liquidated_at = NULL,
                        source_rental_id = NULL
      WHERE id = ANY($1::uuid[])`,
    [[fx.bottles[0], fx.bottles[1]]],
  );
}

const extraRentals: string[] = [];
beforeEach(reset);

afterAll(async () => {
  await reset();
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});

const ago = (ms: number) => new Date(Date.now() - ms);
const inFuture = (ms: number) => new Date(Date.now() + ms);

async function setPeriod(
  index: number,
  startsAt: Date,
  endsAt: Date,
  status = 'ACTIVE',
  graceEndsAt: Date | null = null,
): Promise<string> {
  await client.query(
    `UPDATE slot_rentals
        SET starts_at = $2, ends_at = $3, status = $4::slot_rental_status, grace_ends_at = $5,
            grace_fee_per_day = 20000
      WHERE id = $1`,
    [fx.rentals[index], startsAt, endsAt, status, graceEndsAt],
  );
  return fx.rentals[index]!;
}

/** Hóa đơn gia hạn nối sau hóa đơn `index`, trên cùng slot. */
async function insertRenewal(index: number, status: string, startsAt: Date, endsAt: Date) {
  const id = randomUUID();
  extraRentals.push(id);
  await client.query(
    `INSERT INTO slot_rentals (id, slot_id, brand_id, fragrance_product_id, previous_rental_id,
                               status, starts_at, ends_at, created_by, paid_at, invoice_number)
     SELECT $1, slot_id, brand_id, fragrance_product_id, id, $3::slot_rental_status, $4, $5,
            created_by, now(), $6
       FROM slot_rentals WHERE id = $2`,
    [id, fx.rentals[index], status, startsAt, endsAt, `HD-OUT-${id.slice(0, 8)}`],
  );
  return id;
}

async function connection(at: Date, from: string, to: string) {
  await client.query(
    `INSERT INTO machine_status_histories
            (machine_id, from_connection_status, to_connection_status, source, occurred_at)
     VALUES ($1, $2::machine_connection_status, $3::machine_connection_status, 'DEVICE', $4)`,
    [fx.machineId, from, to, at],
  );
}

async function mode(at: Date, from: string, to: string) {
  await client.query(
    `INSERT INTO machine_status_histories
            (machine_id, from_operating_mode, to_operating_mode, source, occurred_at, reason)
     VALUES ($1, $2::machine_operating_mode, $3::machine_operating_mode, 'OPERATOR', $4, 'Sửa máy')`,
    [fx.machineId, from, to, at],
  );
}

/** Một lần mất kết nối trọn vẹn. */
async function offline(from: Date, to: Date) {
  await connection(from, 'ONLINE', 'OFFLINE');
  await connection(to, 'OFFLINE', 'ONLINE');
}

interface OutageRow {
  id: string;
  started_at: Date;
  ended_at: Date | null;
  status: string;
}

async function rows(): Promise<OutageRow[]> {
  const res = await client.query<OutageRow>(
    `SELECT id, started_at, ended_at, status FROM machine_outages
      WHERE machine_id = $1 ORDER BY started_at`,
    [fx.machineId],
  );
  return res.rows;
}

/** Ghi thẳng một lần ngừng đã kết thúc, không qua job. */
async function insertOutage(startedAt: Date, endedAt: Date | null): Promise<string> {
  const res = await client.query<{ id: string }>(
    `INSERT INTO machine_outages (machine_id, started_at, ended_at) VALUES ($1, $2, $3)
     RETURNING id`,
    [fx.machineId, startedAt, endedAt],
  );
  return res.rows[0]!.id;
}

async function approve(id: string) {
  return admin('POST', `/machine-outages/${id}/approve`, {
    payload: {},
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });
}

interface Detail {
  status: string;
  causes: { connectionStatus: string | null; operatingMode: string | null }[];
  rentals: {
    rentalId: string;
    brandId: string;
    days: number;
    previousEndsAt: string;
    newEndsAt: string;
    deductedGraceFee: string;
  }[];
}

async function detail(id: string): Promise<Detail> {
  const res = await admin('GET', `/machine-outages/${id}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Detail>();
}

async function rentalRow(id: string) {
  const res = await client.query<{
    status: string;
    starts_at: Date;
    ends_at: Date;
    grace_ends_at: Date | null;
  }>(`SELECT status, starts_at, ends_at, grace_ends_at FROM slot_rentals WHERE id = $1`, [id]);
  return res.rows[0]!;
}

describe('FR-SLT-57 — phát hiện lần ngừng bán', () => {
  it('test_FR_SLT_57_records_only_longer_than_threshold — đúng 24 giờ không ghi, hơn 24 giờ thì ghi', async () => {
    const start = ago(10 * DAY_MS);
    await offline(start, new Date(start.getTime() + DAY_MS));
    await offline(ago(5 * DAY_MS), new Date(ago(4 * DAY_MS).getTime() + 1000));
    await outages.syncOutages();
    const found = await rows();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ status: 'PENDING' });
    expect(found[0]!.ended_at!.getTime() - found[0]!.started_at.getTime()).toBeGreaterThan(DAY_MS);

    // Chạy lại, kể cả song song, không ghi thêm.
    await Promise.all([outages.syncOutages(), outages.syncOutages()]);
    expect(await rows()).toHaveLength(1);
  });

  it('test_FR_SLT_57_merges_causes — mất kết nối rồi chuyển bảo trì là một lần; duyệt thấy đủ nguyên nhân', async () => {
    await connection(ago(60 * HOUR_MS), 'ONLINE', 'OFFLINE');
    await mode(ago(50 * HOUR_MS), 'NORMAL', 'MAINTENANCE');
    await connection(ago(45 * HOUR_MS), 'OFFLINE', 'ONLINE');
    await mode(ago(20 * HOUR_MS), 'MAINTENANCE', 'NORMAL');
    await outages.syncOutages();
    const found = await rows();
    expect(found).toHaveLength(1);
    const body = await detail(found[0]!.id);
    expect(body.causes.map((c) => c.connectionStatus ?? c.operatingMode)).toEqual([
      'OFFLINE',
      'MAINTENANCE',
      'ONLINE',
      'NORMAL',
    ]);
    expect(body.rentals.map((r) => r.days)).toEqual([2, 2, 2, 2]);
  });

  it('test_FR_SLT_57_ongoing_then_ended — ghi khi đang ngừng, ghi lúc kết thúc khi bán lại', async () => {
    await connection(ago(30 * HOUR_MS), 'ONLINE', 'OFFLINE');
    await client.query(`UPDATE machines SET status = 'OFFLINE' WHERE id = $1`, [fx.machineId]);
    await outages.syncOutages();
    const [ongoing] = await rows();
    expect(ongoing).toMatchObject({ ended_at: null, status: 'PENDING' });

    // Máy còn ngừng thì chưa quyết định được.
    expect((await approve(ongoing!.id)).statusCode).toBe(409);

    await connection(ago(1000), 'OFFLINE', 'ONLINE');
    await outages.syncOutages();
    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(ongoing!.id);
    expect(after[0]!.ended_at).not.toBeNull();
  });

  it('test_FR_SLT_57_excludes_periodic_inspection — tách đoạn kiểm tra định kỳ; lần FAIL chưa phải là xong', async () => {
    await client.query(
      `INSERT INTO maintenance_tickets (machine_id, ticket_number, category, severity, priority,
                                        status, started_at, post_tested_at, post_test_result)
       VALUES ($1, $2, 'PERIODIC_INSPECTION', 'INFO', 'MEDIUM', 'IN_PROGRESS', $3, $4, 'FAIL')`,
      [fx.machineId, `T-${randomUUID().slice(0, 8)}`, ago(80 * HOUR_MS), ago(70 * HOUR_MS)],
    );
    await mode(ago(80 * HOUR_MS), 'NORMAL', 'MAINTENANCE');
    await client.query(`UPDATE machines SET operating_mode = 'MAINTENANCE' WHERE id = $1`, [
      fx.machineId,
    ]);
    await outages.syncOutages();
    expect(await rows()).toEqual([]);

    // Đạt PASS nhưng máy vẫn để bảo trì thêm hơn 24 giờ: phần sau mới tính.
    await client.query(
      `UPDATE maintenance_tickets
          SET post_test_result = 'PASS', post_tested_at = $2, status = 'RESOLVED', closed_at = $2
        WHERE machine_id = $1`,
      [fx.machineId, ago(30 * HOUR_MS)],
    );
    await outages.syncOutages();
    const found = await rows();
    expect(found).toHaveLength(1);
    expect(Math.round((Date.now() - found[0]!.started_at.getTime()) / HOUR_MS)).toBe(30);
  });

  it('test_FR_SLT_57_ignores_outage_before_rollout — lần bắt đầu trước khi triển khai không tính', async () => {
    await connection(ago(100 * HOUR_MS), 'ONLINE', 'OFFLINE');
    await client.query(
      `UPDATE machines SET status = 'OFFLINE', outage_tracked_since = now() - interval '90 hours'
        WHERE id = $1`,
      [fx.machineId],
    );
    await outages.syncOutages();
    expect(await rows()).toEqual([]);
  });
});

describe('FR-SLT-58 — duyệt và cộng ngày', () => {
  it('test_FR_SLT_58_extends_by_overlap — mỗi hóa đơn bù theo phần giao của mình', async () => {
    const start = ago(10 * DAY_MS);
    const end = new Date(start.getTime() + 60 * HOUR_MS);
    const full = await setPeriod(0, ago(30 * DAY_MS), inFuture(30 * DAY_MS));
    // Bắt đầu thuê giữa lần ngừng: còn giao 30 giờ → 2 ngày.
    const partial = await setPeriod(
      1,
      new Date(end.getTime() - 30 * HOUR_MS),
      inFuture(30 * DAY_MS),
    );
    // Giao đúng 24 giờ → không bù.
    const exact = await setPeriod(2, new Date(end.getTime() - DAY_MS), inFuture(30 * DAY_MS));
    // Không giao.
    const none = await setPeriod(3, ago(DAY_MS), inFuture(30 * DAY_MS));
    const id = await insertOutage(start, end);
    const before = await rentalRow(full);

    const preview = await detail(id);
    expect(preview.rentals.map((r) => [r.rentalId, r.days])).toEqual([
      [full, 3],
      [partial, 2],
    ]);

    const res = await approve(id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<Detail>()).toMatchObject({ status: 'APPROVED', rentals: preview.rentals });
    expect((await rentalRow(full)).ends_at.getTime()).toBe(before.ends_at.getTime() + 3 * DAY_MS);
    for (const id_ of [exact, none]) {
      const { rowCount } = await client.query(
        `SELECT 1 FROM rental_extensions WHERE slot_rental_id = $1`,
        [id_],
      );
      expect(rowCount).toBe(0);
    }

    // Thương hiệu thấy ngày bù trên hóa đơn của mình và nhận thông báo, chỉ về hóa đơn của mình.
    const invoice = await brandA('GET', `/slot-rentals/${full}/invoice`);
    expect(invoice.json<{ extensions: { days: number }[] }>().extensions).toMatchObject([
      { days: 3, deductedGraceFee: '0.0000' },
    ]);
    const notices = await client.query<{ brand_id: string }>(
      `SELECT DISTINCT brand_id FROM notifications WHERE type = 'RENTAL_EXTENDED' AND reference_id = $1`,
      [id],
    );
    expect(notices.rows.map((r) => r.brand_id)).toEqual([fx.brandA]);
  });

  it('test_FR_SLT_58_recomputes_status — EXPIRING được cộng đủ ngày thì về ACTIVE', async () => {
    const back = await setPeriod(0, ago(30 * DAY_MS), inFuture(6 * DAY_MS), 'EXPIRING');
    const still = await setPeriod(1, ago(30 * DAY_MS), inFuture(2 * DAY_MS), 'EXPIRING');
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS));
    expect((await approve(id)).statusCode).toBe(200);
    expect((await rentalRow(back)).status).toBe('ACTIVE');
    expect((await rentalRow(still)).status).toBe('EXPIRING');
  });

  it('test_FR_SLT_58_moves_draft_renewal_first — hóa đơn gia hạn DRAFT dời theo, giữ nguyên độ dài', async () => {
    const endsAt = inFuture(3 * DAY_MS);
    const h1 = await setPeriod(0, ago(30 * DAY_MS), endsAt, 'EXPIRING');
    const h2 = await insertRenewal(0, 'DRAFT', endsAt, new Date(endsAt.getTime() + 90 * DAY_MS));
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS));
    const res = await approve(id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<Detail>().rentals.map((r) => r.rentalId)).not.toContain(h2);

    const first = await rentalRow(h1);
    const second = await rentalRow(h2);
    expect(first.ends_at.getTime()).toBe(endsAt.getTime() + 2 * DAY_MS);
    expect(second.starts_at.getTime()).toBe(first.ends_at.getTime());
    expect(second.ends_at.getTime() - second.starts_at.getTime()).toBe(90 * DAY_MS);
  });

  it('test_FR_SLT_58_renewed_chain_goes_to_current — đã gia hạn thì cộng vào hóa đơn còn hiệu lực, không bù trùng', async () => {
    // Lần ngừng 60 giờ vắt qua lúc gia hạn: 30 giờ ở H1, 30 giờ ở H2 → tổng 60 giờ = 3 ngày, không phải 4.
    const boundary = ago(5 * DAY_MS);
    await setPeriod(0, ago(60 * DAY_MS), boundary, 'RENEWED');
    const h2 = await insertRenewal(0, 'ACTIVE', boundary, inFuture(60 * DAY_MS));
    const id = await insertOutage(
      new Date(boundary.getTime() - 30 * HOUR_MS),
      new Date(boundary.getTime() + 30 * HOUR_MS),
    );
    const res = await approve(id);
    expect(res.statusCode, res.body).toBe(200);
    const mine = res.json<Detail>().rentals.filter((r) => r.brandId === fx.brandA);
    expect(mine.map((r) => [r.rentalId, r.days])).toContainEqual([h2, 3]);
    expect(mine.map((r) => r.rentalId)).not.toContain(fx.rentals[0]);
  });

  it('test_FR_SLT_58_ended_rentals_not_compensated — DRAFT, đã kết thúc, đã thanh lý không được bù', async () => {
    await setPeriod(0, ago(30 * DAY_MS), ago(5 * DAY_MS), 'LIQUIDATED');
    await setPeriod(1, ago(30 * DAY_MS), ago(5 * DAY_MS), 'CLOSED');
    await setPeriod(2, ago(30 * DAY_MS), inFuture(5 * DAY_MS), 'TERMINATED');
    await setPeriod(3, ago(30 * DAY_MS), inFuture(50 * DAY_MS), 'DRAFT');
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS));
    expect((await detail(id)).rentals).toEqual([]);
    expect((await approve(id)).statusCode).toBe(200);
  });

  it('test_FR_SLT_58_grace_back_to_active — đang ân hạn, hạn mới chưa tới: về EXPIRING, bỏ hạn ân hạn, miễn phí', async () => {
    const id_ = await setPeriod(
      0,
      ago(30 * DAY_MS),
      ago(DAY_MS + HOUR_MS),
      'GRACE',
      inFuture(6 * DAY_MS),
    );
    await jobs.recordGraceFees();
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS));
    expect((await approve(id)).statusCode).toBe(200);
    expect(await rentalRow(id_)).toMatchObject({ status: 'EXPIRING', grace_ends_at: null });
    const fees = await client.query<{ waived_reason: string }>(
      `SELECT waived_reason FROM rental_grace_fees WHERE slot_rental_id = $1`,
      [id_],
    );
    expect(fees.rows.map((r) => r.waived_reason)).toEqual(['COMPENSATED', 'COMPENSATED']);
  });

  it('test_FR_SLT_58_grace_stays_grace — hạn mới vẫn đã qua: giữ GRACE, dời hạn ân hạn, chỉ miễn phần được bù', async () => {
    const graceEndsAt = inFuture(2 * DAY_MS + HOUR_MS);
    const id_ = await setPeriod(
      0,
      ago(30 * DAY_MS),
      ago(4 * DAY_MS + HOUR_MS),
      'GRACE',
      graceEndsAt,
    );
    await jobs.recordGraceFees(); // khoảng 0..4
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS)); // bù 2 ngày
    expect((await approve(id)).statusCode).toBe(200);
    const after = await rentalRow(id_);
    expect(after.status).toBe('GRACE');
    expect(after.grace_ends_at!.getTime()).toBe(graceEndsAt.getTime() + 2 * DAY_MS);

    // Các khoảng sau hạn mới giữ nguyên mốc nên không thu trùng hay thiếu.
    await jobs.recordGraceFees();
    const fees = await client.query<{ day: string; waived_reason: string | null }>(
      `SELECT extract(epoch FROM f.period_start - r.ends_at) / 86400 AS day, f.waived_reason
         FROM rental_grace_fees f JOIN slot_rentals r ON r.id = f.slot_rental_id
        WHERE f.slot_rental_id = $1 ORDER BY f.period_start`,
      [id_],
    );
    expect(fees.rows.map((r) => [Number(r.day), r.waived_reason])).toEqual([
      [-2, 'COMPENSATED'],
      [-1, 'COMPENSATED'],
      [0, null],
      [1, null],
      [2, null],
    ]);
  });

  it('test_FR_SLT_58_keeps_deducted_fee — phần phí đã trừ vào kỳ đã chốt không sửa lùi và được nêu rõ', async () => {
    const endsAt = new Date('2024-01-10T03:00:00Z');
    const id_ = await setPeriod(
      0,
      new Date('2023-12-01T00:00:00Z'),
      endsAt,
      'GRACE',
      inFuture(DAY_MS),
    );
    await client.query(
      `INSERT INTO rental_grace_fees (slot_rental_id, brand_id, period_start, amount)
       SELECT $1, $2, $3::timestamptz + n * interval '24 hours', 20000 FROM generate_series(0, 2) n`,
      [id_, fx.brandA, endsAt],
    );
    await client.query(
      `INSERT INTO orders (id, brand_id, slot_rental_id, revenue_owner, machine_id, slot_id,
                           fragrance_product_id, product_name_snapshot, amount, currency, status,
                           payment_reference, idempotency_key, expires_at, paid_at, dispensed_at,
                           created_at)
       SELECT gen_random_uuid(), r.brand_id, r.id, 'BRAND', s.machine_id, s.id,
              r.fragrance_product_id, 'San pham test', 30000, 'VND', 'DISPENSED', $2, $2, $3, $3,
              $3, $3
         FROM slot_rentals r JOIN machine_slots s ON s.id = r.slot_id WHERE r.id = $1`,
      [id_, `OUTAGE-${randomUUID().slice(0, 8)}`, '2024-01-20T03:00:00Z'],
    );
    await app.get(RevService).refreshPayouts();

    const id = await insertOutage(
      new Date('2024-01-01T00:00:00Z'),
      new Date('2024-01-03T00:00:00Z'),
    );
    const mine = (await detail(id)).rentals.find((r) => r.rentalId === id_);
    expect(mine).toMatchObject({ days: 2, deductedGraceFee: '30000.0000' });
    expect((await approve(id)).statusCode).toBe(200);
    expect((await detail(id)).rentals.find((r) => r.rentalId === id_)).toEqual(mine);
    const payout = await client.query<{ grace_fee_amount: string }>(
      `SELECT grace_fee_amount FROM brand_payouts WHERE brand_id = $1 AND period_month = '2024-01-01'`,
      [fx.brandA],
    );
    expect(payout.rows[0]!.grace_fee_amount).toBe('30000.0000');
  });

  it('test_FR_SLT_58_decided_once — hai người duyệt cùng lúc chỉ cộng một lần; từ chối cần lý do', async () => {
    const target = await setPeriod(0, ago(30 * DAY_MS), inFuture(30 * DAY_MS));
    const before = (await rentalRow(target)).ends_at.getTime();
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS));
    const codes = (await Promise.all([approve(id), approve(id)])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    expect((await rentalRow(target)).ends_at.getTime()).toBe(before + 2 * DAY_MS);

    const again = await admin('POST', `/machine-outages/${id}/reject`, {
      payload: { reason: 'x' },
    });
    expect(again.json<{ code: string }>().code).toBe('OUTAGE_ALREADY_DECIDED');

    const other = await insertOutage(ago(20 * DAY_MS), ago(18 * DAY_MS));
    expect(
      (await admin('POST', `/machine-outages/${other}/reject`, { payload: { reason: '  ' } }))
        .statusCode,
    ).toBe(400);
    const rejected = await admin('POST', `/machine-outages/${other}/reject`, {
      payload: { reason: 'Lỗi do thương hiệu' },
    });
    expect(rejected.statusCode, rejected.body).toBe(200);
    expect(rejected.json()).toMatchObject({
      status: 'REJECTED',
      decisionNote: 'Lỗi do thương hiệu',
      rentals: [],
    });
  });

  it('test_FR_SLT_58_super_admin_only — Brand Admin không xem, không duyệt; duyệt cần xác thực lại', async () => {
    const id = await insertOutage(ago(10 * DAY_MS), ago(8 * DAY_MS));
    expect((await brandA('GET', '/machine-outages')).statusCode).toBe(403);
    expect((await brandA('GET', `/machine-outages/${id}`)).statusCode).toBe(403);
    const noReauth = await admin('POST', `/machine-outages/${id}/approve`, { payload: {} });
    expect(noReauth.json<{ code: string }>().code).toBe('REAUTH_REQUIRED');
  });
});

describe('FR-EXP-14 — chờ duyệt thì chưa thanh lý', () => {
  it('test_FR_EXP_14_waits_for_outage_decision — giữ GRACE tới khi từ chối; phí vẫn ghi', async () => {
    const id_ = await setPeriod(0, ago(40 * DAY_MS), ago(8 * DAY_MS), 'GRACE', ago(DAY_MS));
    const id = await insertOutage(ago(20 * DAY_MS), ago(18 * DAY_MS));
    await jobs.recordGraceFees();
    await jobs.autoTransitionToLiquidated();
    expect((await rentalRow(id_)).status).toBe('GRACE');
    const fees = await client.query(`SELECT 1 FROM rental_grace_fees WHERE slot_rental_id = $1`, [
      id_,
    ]);
    expect(fees.rowCount).toBe(7);

    await admin('POST', `/machine-outages/${id}/reject`, { payload: { reason: 'Không bù' } });
    await jobs.autoTransitionToLiquidated();
    expect((await rentalRow(id_)).status).toBe('LIQUIDATED');
  });

  it('test_FR_EXP_14_unrelated_outage_does_not_block — lần ngừng không bù được cho hóa đơn thì không giữ lại', async () => {
    const id_ = await setPeriod(0, ago(40 * DAY_MS), ago(8 * DAY_MS), 'GRACE', ago(DAY_MS));
    // Xảy ra sau khi hết hạn thuê.
    await insertOutage(ago(5 * DAY_MS), ago(3 * DAY_MS));
    await jobs.autoTransitionToLiquidated();
    expect((await rentalRow(id_)).status).toBe('LIQUIDATED');
  });

  it('test_FR_EXP_14_waits_for_previous_rental_outage — lần ngừng của hóa đơn đã gia hạn cũng giữ hóa đơn sau', async () => {
    await setPeriod(0, ago(90 * DAY_MS), ago(40 * DAY_MS), 'RENEWED');
    const h2 = await insertRenewal(0, 'ACTIVE', ago(40 * DAY_MS), ago(9 * DAY_MS));
    await client.query(
      `UPDATE slot_rentals SET status = 'GRACE', grace_ends_at = $2 WHERE id = $1`,
      [h2, ago(DAY_MS)],
    );
    await insertOutage(ago(60 * DAY_MS), ago(58 * DAY_MS));
    await jobs.autoTransitionToLiquidated();
    expect((await rentalRow(h2)).status).toBe('GRACE');
  });
});
