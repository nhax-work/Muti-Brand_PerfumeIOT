/**
 * Phí lưu kho ân hạn cố định mỗi ngày, trừ vào kỳ chi trả (FR-EXP-10 ÷ 12, FR-SLT-32, 33, FR-REV-08,
 * ADR-0037 mục 4) trên PostgreSQL thật.
 *
 * Fixture: slot 0, 1 của thương hiệu A; slot 2, 3 của thương hiệu B. Các test trừ phí đặt hóa đơn và đơn
 * hàng ở năm 2024, để không lẫn với đơn gần đây của fixture.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RevService } from '../../apps/api/src/modules/rev/index.js';
import { SltJobs } from '../../apps/api/src/modules/slt/index.js';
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
const FEE = 20_000;

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let jobs: SltJobs;
let rev: RevService;
let adminToken: string;
let admin: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  // Đưa đơn của fixture về tháng hiện tại (chưa chốt). Chạy vào đầu tháng thì đơn vài ngày trước rơi vào
  // tháng đã kết thúc, và doanh thu đó sẽ trừ vào phí của test.
  await client.query(
    `UPDATE orders SET paid_at = now() WHERE machine_id = $1 AND paid_at IS NOT NULL`,
    [fx.machineId],
  );
  app = await createTestApp();
  jobs = app.get(SltJobs);
  rev = app.get(RevService);
  adminToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  admin = asUser(app, adminToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

afterEach(async () => {
  const brands = [[fx.brandA, fx.brandB]];
  await client.query(
    `DELETE FROM orders WHERE payment_reference LIKE 'GRACE-FEE-%' AND machine_id = $1`,
    [fx.machineId],
  );
  await client.query(
    `DELETE FROM brand_payout_grace_fees WHERE brand_id = ANY($1::uuid[])`,
    brands,
  );
  await client.query(`DELETE FROM rental_grace_fees WHERE brand_id = ANY($1::uuid[])`, brands);
  await client.query(`DELETE FROM brand_payouts WHERE brand_id = ANY($1::uuid[])`, brands);
  await client.query(
    `UPDATE brands SET status = 'ACTIVE', suspended_at = NULL WHERE id = ANY($1::uuid[])`,
    brands,
  );
  await client.query(
    `UPDATE slot_rentals
        SET status = 'ACTIVE', starts_at = $2, ends_at = $3, grace_ends_at = NULL,
            grace_fee_per_day = NULL
      WHERE id = ANY($1::uuid[])`,
    [[fx.rentals[0], fx.rentals[1]], fx.rentalStartsAt, fx.rentalEndsAt],
  );
  await client.query(
    `UPDATE bottles SET status = 'INSTALLED', owner = 'BRAND', liquidated_at = NULL,
                        source_rental_id = NULL
      WHERE id = ANY($1::uuid[])`,
    [[fx.bottles[0], fx.bottles[1]]],
  );
});

afterAll(async () => {
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});

const ago = (ms: number) => new Date(Date.now() - ms);

/** Đưa hóa đơn `index` vào ân hạn từ `endsAt`, dài `graceDays` ngày. */
async function enterGrace(
  endsAt: Date,
  { index = 0, graceDays = 7, fee = FEE as number | null } = {},
): Promise<string> {
  const rentalId = fx.rentals[index]!;
  await client.query(
    `UPDATE slot_rentals
        SET status = 'GRACE', starts_at = $2::timestamptz - interval '30 days',
            ends_at = $2::timestamptz,
            grace_ends_at = $2::timestamptz + make_interval(days => $3), grace_fee_per_day = $4
      WHERE id = $1`,
    [rentalId, endsAt, graceDays, fee],
  );
  return rentalId;
}

interface FeeRow {
  readonly day: number;
  readonly amount: number;
  readonly waived: string | null;
}

/** Các khoản phí của hóa đơn, `day` là số ngày tính từ lúc hết hạn. */
async function feesOf(rentalId: string): Promise<FeeRow[]> {
  const { rows } = await client.query<{ day: string; amount: string; waived_reason: string }>(
    `SELECT extract(epoch FROM f.period_start - r.ends_at) / 86400 AS day, f.amount, f.waived_reason
       FROM rental_grace_fees f JOIN slot_rentals r ON r.id = f.slot_rental_id
      WHERE f.slot_rental_id = $1 ORDER BY f.period_start`,
    [rentalId],
  );
  return rows.map((r) => ({
    day: Number(r.day),
    amount: Number(r.amount),
    waived: r.waived_reason,
  }));
}

async function statusOf(rentalId: string): Promise<string> {
  const { rows } = await client.query<{ status: string }>(
    `SELECT status FROM slot_rentals WHERE id = $1`,
    [rentalId],
  );
  return rows[0]!.status;
}

/** Một đơn đã bán của thương hiệu giữ slot `index`. */
async function insertOrder(paidAt: string, amount: number, index = 0): Promise<void> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO orders (id, brand_id, slot_rental_id, revenue_owner, machine_id, slot_id,
                         fragrance_product_id, product_name_snapshot, amount, currency, status,
                         payment_reference, idempotency_key, expires_at, paid_at, dispensed_at,
                         created_at)
     SELECT $1, r.brand_id, r.id, 'BRAND', s.machine_id, s.id, r.fragrance_product_id,
            'San pham test', $3, 'VND', 'DISPENSED', $4, $4, $5::timestamptz, $5::timestamptz,
            $5::timestamptz, $5::timestamptz
       FROM slot_rentals r JOIN machine_slots s ON s.id = r.slot_id
      WHERE r.id = $2`,
    [id, fx.rentals[index], amount, `GRACE-FEE-${id.slice(0, 8)}`, paidAt],
  );
}

/** Ghi thẳng `days` khoản phí bắt đầu từ `from`. */
async function insertFees(from: string, days: number, { index = 0, amount = FEE } = {}) {
  await client.query(
    `INSERT INTO rental_grace_fees (slot_rental_id, brand_id, period_start, amount)
     SELECT r.id, r.brand_id, $2::timestamptz + n * interval '24 hours', $4
       FROM slot_rentals r, generate_series(0, $3 - 1) n
      WHERE r.id = $1`,
    [fx.rentals[index], from, days, amount],
  );
}

interface PayoutBody {
  id: string;
  status: string;
  periodMonth: string;
  amount: string;
  graceFeeAmount: string;
  netAmount: string;
  outstandingGraceFee: string;
  transferReference: string | null;
}

async function payoutOf(month: string, client_ = brandA): Promise<PayoutBody> {
  const res = await client_('GET', '/brand-payouts?pageSize=200');
  expect(res.statusCode, res.body).toBe(200);
  const found = res.json<{ items: PayoutBody[] }>().items.find((p) => p.periodMonth === month);
  if (!found) throw new Error(`Không có kỳ ${month}`);
  return found;
}

/** Số tiền đã phân bổ của từng kỳ — phải luôn khớp `grace_fee_amount` và không vượt khoản phí. */
async function assertAllocationsConsistent(): Promise<void> {
  const { rows } = await client.query<{ bad: string }>(
    `SELECT 'kỳ ' || p.id AS bad
       FROM brand_payouts p
      WHERE p.brand_id = ANY($1::uuid[])
        AND p.grace_fee_amount <> (SELECT coalesce(sum(a.amount), 0)
                                     FROM brand_payout_grace_fees a WHERE a.payout_id = p.id)
     UNION ALL
     SELECT 'phí ' || f.id
       FROM rental_grace_fees f
      WHERE f.brand_id = ANY($1::uuid[])
        AND f.amount < (SELECT coalesce(sum(a.amount), 0)
                          FROM brand_payout_grace_fees a WHERE a.rental_grace_fee_id = f.id)`,
    [[fx.brandA, fx.brandB]],
  );
  expect(rows).toEqual([]);
}

async function pay(id: string, payload: Record<string, unknown>) {
  return admin('POST', `/brand-payouts/${id}/pay`, {
    payload,
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });
}

describe('FR-EXP-10 — ghi phí ân hạn', () => {
  it('test_FR_EXP_10_calculate_grace_storage_fee — mỗi khoảng 24 giờ một khoản cố định, chạy lại không thu trùng', async () => {
    const rentalId = await enterGrace(ago(2 * DAY_MS + HOUR_MS));
    await jobs.recordGraceFees();
    await jobs.recordGraceFees();
    expect(await feesOf(rentalId)).toEqual(
      [0, 1, 2].map((day) => ({ day, amount: FEE, waived: null })),
    );
  });

  it('test_FR_EXP_10_seven_fees_for_seven_days — job bị lỡ thì ghi bù đủ 7 khoản trước khi thanh lý', async () => {
    const rentalId = await enterGrace(ago(10 * DAY_MS));
    await jobs.autoTransitionToLiquidated();
    expect(await statusOf(rentalId)).toBe('LIQUIDATED');
    expect((await feesOf(rentalId)).map((f) => f.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);

    await jobs.recordGraceFees();
    expect(await feesOf(rentalId)).toHaveLength(7);
  });

  it('test_FR_EXP_10_manual_liquidation_records_fees — thanh lý tay cũng ghi đủ các khoản đã bắt đầu', async () => {
    const rentalId = await enterGrace(ago(DAY_MS + HOUR_MS));
    const res = await admin('POST', `/slot-rentals/${rentalId}/liquidate`, {
      headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await feesOf(rentalId)).map((f) => f.day)).toEqual([0, 1]);
  });

  it('test_FR_EXP_10_zero_fee_still_recorded — mức 0 đồng vẫn ghi khoảng để không ghi lại mãi', async () => {
    const rentalId = await enterGrace(ago(HOUR_MS), { fee: 0 });
    expect(await jobs.recordGraceFees()).toBeGreaterThanOrEqual(1);
    expect(await feesOf(rentalId)).toEqual([{ day: 0, amount: 0, waived: null }]);
  });

  it('test_FR_EXP_10_legacy_rental_has_no_fee — hóa đơn không có ảnh chụp phí thì không phát sinh', async () => {
    const rentalId = await enterGrace(ago(3 * DAY_MS), { fee: null });
    await jobs.recordGraceFees();
    expect(await feesOf(rentalId)).toEqual([]);
  });

  it('test_FR_EXP_10_fee_without_bottles — phí tính theo slot, hết chai vẫn phát sinh', async () => {
    const rentalId = await enterGrace(ago(HOUR_MS));
    await client.query(`UPDATE bottles SET status = 'EMPTY' WHERE id = $1`, [fx.bottles[0]]);
    await jobs.recordGraceFees();
    expect(await feesOf(rentalId)).toHaveLength(1);
  });

  it('test_FR_EXP_10_full_rentals_do_not_starve_others — hóa đơn đã ghi đủ không chiếm chỗ trong lô', async () => {
    const older = await enterGrace(ago(5 * DAY_MS + HOUR_MS), { index: 0 });
    while ((await feesOf(older)).length < 6) await jobs.recordGraceFees(1);
    const newer = await enterGrace(ago(HOUR_MS), { index: 1 });
    await jobs.recordGraceFees(1);
    expect(await feesOf(newer)).toHaveLength(1);
  });

  it('test_FR_EXP_10_concurrent_jobs — hai job chạy song song không ghi trùng', async () => {
    const rentalId = await enterGrace(ago(3 * DAY_MS + HOUR_MS));
    await Promise.all([jobs.recordGraceFees(), jobs.recordGraceFees(), jobs.recordGraceFees()]);
    expect((await feesOf(rentalId)).map((f) => f.day)).toEqual([0, 1, 2, 3]);
  });
});

describe('FR-BND-11 — phí ân hạn khi thương hiệu bị giữ', () => {
  async function hold(since: Date) {
    await client.query(`UPDATE brands SET status = 'SUSPENDED', suspended_at = $2 WHERE id = $1`, [
      fx.brandA,
      since,
    ]);
  }

  it('test_FR_BND_11_no_grace_fee_while_held — khoảng bắt đầu lúc bị giữ được ghi và miễn, khoảng trước đó vẫn thu', async () => {
    const rentalId = await enterGrace(ago(3 * DAY_MS + HOUR_MS));
    await hold(ago(DAY_MS + 2 * HOUR_MS));
    await jobs.recordGraceFees();
    expect((await feesOf(rentalId)).map((f) => f.waived)).toEqual([
      null,
      null,
      'SUSPENDED',
      'SUSPENDED',
    ]);
  });

  it('test_FR_BND_11_release_waives_missed_periods — gỡ đình chỉ khi job bị lỡ vẫn miễn đúng các khoảng bị giữ', async () => {
    // Hết hạn 9 ngày trước, bị giữ từ ngày thứ 2,5; job chưa chạy lần nào.
    const rentalId = await enterGrace(ago(9 * DAY_MS + HOUR_MS));
    await hold(ago(6.5 * DAY_MS + HOUR_MS));

    const res = await admin('PUT', `/brands/${fx.brandA}/status`, {
      payload: { status: 'ACTIVE' },
      headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
    });
    expect(res.statusCode, res.body).toBe(200);

    await jobs.recordGraceFees();
    await jobs.autoTransitionToLiquidated();
    expect(await statusOf(rentalId)).toBe('GRACE');
    const fees = await feesOf(rentalId);
    expect(fees.map((f) => f.day)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(fees.filter((f) => f.waived === null).map((f) => f.day)).toEqual([0, 1, 2]);

    // Sau khi gỡ, các khoảng tới hạn mới vẫn thu, dừng đúng ở hạn đã dời (7 + 6,5 ngày).
    await client.query(
      `UPDATE slot_rentals
          SET starts_at = starts_at - interval '10 days', ends_at = ends_at - interval '10 days',
              grace_ends_at = grace_ends_at - interval '10 days'
        WHERE id = $1`,
      [rentalId],
    );
    await client.query(
      `UPDATE rental_grace_fees SET period_start = period_start - interval '10 days'
        WHERE slot_rental_id = $1`,
      [rentalId],
    );
    await jobs.recordGraceFees();
    expect((await feesOf(rentalId)).filter((f) => f.waived === null).map((f) => f.day)).toEqual([
      0, 1, 2, 10, 11, 12, 13,
    ]);
  });

  it('test_FR_BND_11_manual_liquidation_blocked — không thanh lý tay được khi thương hiệu bị giữ', async () => {
    const rentalId = await enterGrace(ago(DAY_MS));
    await hold(ago(HOUR_MS));
    const res = await admin('POST', `/slot-rentals/${rentalId}/liquidate`, {
      headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ code: string }>().code).toBe('BRAND_SUSPENDED');
    expect(await statusOf(rentalId)).toBe('GRACE');
  });
});

describe('FR-REV-08 — trừ phí vào kỳ chi trả', () => {
  it('test_FR_REV_08_partial_across_periods — trừ khoản cũ trước, chia một khoản cho nhiều kỳ, bỏ qua tháng không có đơn', async () => {
    // 3 khoản 20.000 đ của tháng 1; doanh thu tháng 1: 30.000, tháng 2: 0, tháng 3: 100.000.
    await insertFees('2024-01-10T03:00:00Z', 3);
    await insertOrder('2024-01-20T03:00:00Z', 30_000);
    await insertOrder('2024-03-05T03:00:00Z', 100_000);
    await rev.refreshPayouts();

    expect(await payoutOf('2024-01-01')).toMatchObject({
      status: 'CONFIRMED',
      amount: '30000.0000',
      graceFeeAmount: '30000.0000',
      netAmount: '0.0000',
    });
    expect(await payoutOf('2024-03-01')).toMatchObject({
      amount: '100000.0000',
      graceFeeAmount: '30000.0000',
      netAmount: '70000.0000',
      outstandingGraceFee: '0.0000',
    });
    // Khoản thứ hai bị chia: 10.000 ở tháng 1 và 10.000 ở tháng 3.
    const { rows } = await client.query<{ period: string; amount: string }>(
      `SELECT to_char(p.period_month, 'MM') AS period, a.amount
         FROM brand_payout_grace_fees a
         JOIN brand_payouts p ON p.id = a.payout_id
         JOIN rental_grace_fees f ON f.id = a.rental_grace_fee_id
        WHERE a.brand_id = $1
        ORDER BY f.period_start, p.period_month`,
      [fx.brandA],
    );
    expect(rows.map((r) => [r.period, Number(r.amount)])).toEqual([
      ['01', 20_000],
      ['01', 10_000],
      ['03', 10_000],
      ['03', 20_000],
    ]);
    await assertAllocationsConsistent();

    // Chạy lại không trừ thêm.
    await rev.refreshPayouts();
    expect(await payoutOf('2024-03-01')).toMatchObject({ graceFeeAmount: '30000.0000' });
    await assertAllocationsConsistent();
  });

  it('test_FR_REV_08_vietnam_month_boundary — phí bắt đầu từ 0 giờ ngày 1 giờ Việt Nam thuộc tháng sau', async () => {
    await insertFees('2024-01-31T16:59:00Z', 1); // 23:59 ngày 31/01
    await insertFees('2024-01-31T17:00:00Z', 1); // 00:00 ngày 01/02
    await insertOrder('2024-01-20T03:00:00Z', 500_000);
    await rev.refreshPayouts();
    expect(await payoutOf('2024-01-01')).toMatchObject({
      graceFeeAmount: '20000.0000',
      netAmount: '480000.0000',
    });
  });

  it('test_FR_REV_08_shortfall_carried — phần thiếu còn hiện ở kỳ và chuyển sang kỳ sau', async () => {
    await insertFees('2024-01-10T03:00:00Z', 5);
    await insertOrder('2024-01-20T03:00:00Z', 30_000);
    await rev.refreshPayouts();
    expect(await payoutOf('2024-01-01')).toMatchObject({
      graceFeeAmount: '30000.0000',
      outstandingGraceFee: '70000.0000',
    });

    await insertOrder('2024-04-01T03:00:00Z', 200_000);
    await rev.refreshPayouts();
    expect(await payoutOf('2024-04-01')).toMatchObject({
      graceFeeAmount: '70000.0000',
      netAmount: '130000.0000',
      outstandingGraceFee: '0.0000',
    });
    expect(await payoutOf('2024-01-01')).toMatchObject({
      graceFeeAmount: '30000.0000',
      outstandingGraceFee: '0.0000',
    });
    await assertAllocationsConsistent();
  });

  it('test_FR_REV_08_draft_is_estimate_only — kỳ chưa chốt chỉ hiện số dự kiến, chưa phân bổ', async () => {
    const now = new Date().toISOString();
    const { rows } = await client.query<{ month: string; day: string }>(
      `SELECT to_char(date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS month,
              (date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')
                 AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS day`,
    );
    const { month, day } = rows[0]!;
    await insertOrder(now, 10_000);
    await rev.refreshPayouts();
    const revenue = Number((await payoutOf(month)).amount);

    await insertFees(day, 1, { amount: revenue + 5_000 });
    expect(await payoutOf(month)).toMatchObject({
      status: 'DRAFT',
      netAmount: '0.0000',
      outstandingGraceFee: '5000.0000',
    });
    const stored = await client.query<{ n: string; fee: string }>(
      `SELECT (SELECT count(*) FROM brand_payout_grace_fees WHERE brand_id = $1) AS n,
              (SELECT sum(grace_fee_amount) FROM brand_payouts WHERE brand_id = $1) AS fee`,
      [fx.brandA],
    );
    expect([Number(stored.rows[0]!.n), Number(stored.rows[0]!.fee)]).toEqual([0, 0]);
  });

  it('test_FR_REV_08_waives_after_liquidation — chỉ miễn phần dư sau khi chốt tháng hết ân hạn', async () => {
    const rentalId = await enterGrace(new Date('2024-01-28T03:00:00Z'));
    await client.query(`UPDATE slot_rentals SET status = 'LIQUIDATED' WHERE id = $1`, [rentalId]);
    await insertFees('2024-01-28T03:00:00Z', 7);
    // Ân hạn kéo tới 04/02: phí tháng 1 còn dư vẫn phải được trừ vào doanh thu tháng 2.
    await insertOrder('2024-01-29T03:00:00Z', 10_000);
    await insertOrder('2024-02-02T03:00:00Z', 50_000);
    await rev.refreshPayouts();

    expect(await payoutOf('2024-01-01')).toMatchObject({ graceFeeAmount: '10000.0000' });
    expect(await payoutOf('2024-02-01')).toMatchObject({
      graceFeeAmount: '50000.0000',
      outstandingGraceFee: '0.0000',
    });
    const fees = await feesOf(rentalId);
    // 60.000 đã trừ hết ba khoản đầu; bốn khoản còn lại được miễn.
    expect(fees.map((f) => f.waived)).toEqual([
      null,
      null,
      null,
      'LIQUIDATED',
      'LIQUIDATED',
      'LIQUIDATED',
      'LIQUIDATED',
    ]);
    await assertAllocationsConsistent();

    // Phí đã miễn không bị thu ở kỳ sau.
    await insertOrder('2024-05-02T03:00:00Z', 90_000);
    await rev.refreshPayouts();
    expect(await payoutOf('2024-05-01')).toMatchObject({ graceFeeAmount: '0.0000' });
  });

  it('test_FR_REV_08_keeps_debt_until_grace_month_closes — tháng hết ân hạn chưa chốt thì chưa miễn', async () => {
    // Ân hạn kết thúc ở tương lai (thanh lý tay sớm) nên tháng đó chắc chắn chưa chốt.
    const rentalId = await enterGrace(ago(60 * DAY_MS), { graceDays: 100 });
    await client.query(`UPDATE slot_rentals SET status = 'LIQUIDATED' WHERE id = $1`, [rentalId]);
    await insertFees(ago(60 * DAY_MS).toISOString(), 2, { amount: 900_000_000 });
    await rev.refreshPayouts();
    expect((await feesOf(rentalId)).map((f) => f.waived)).toEqual([null, null]);
  });

  it('test_FR_REV_08_waives_without_payout — thương hiệu không có kỳ chi trả vẫn được miễn; hóa đơn chưa thanh lý thì không', async () => {
    const liquidated = await enterGrace(new Date('2024-06-01T03:00:00Z'), { index: 0 });
    const renewed = await enterGrace(new Date('2024-06-01T03:00:00Z'), { index: 1 });
    // Đã đóng sau khi thanh lý, và đã gia hạn.
    await client.query(`UPDATE slot_rentals SET status = 'CLOSED' WHERE id = $1`, [liquidated]);
    await client.query(`UPDATE slot_rentals SET status = 'RENEWED' WHERE id = $1`, [renewed]);
    // Lớn hơn mọi doanh thu của fixture nên luôn còn dư.
    await insertFees('2024-06-01T03:00:00Z', 1, { index: 0, amount: 900_000_000 });
    await insertFees('2024-06-01T03:00:00Z', 1, { index: 1, amount: 900_000_000 });
    await rev.refreshPayouts();
    expect((await feesOf(liquidated)).map((f) => f.waived)).toEqual(['LIQUIDATED']);
    expect((await feesOf(renewed)).map((f) => f.waived)).toEqual([null]);
    await assertAllocationsConsistent();
  });

  it('test_FR_REV_08_concurrent_close — hai job chốt cùng lúc không trừ trùng', async () => {
    await insertFees('2024-01-10T03:00:00Z', 4);
    await insertOrder('2024-01-20T03:00:00Z', 50_000);
    await insertOrder('2024-02-20T03:00:00Z', 50_000);
    await Promise.all([rev.refreshPayouts(), rev.refreshPayouts(), rev.refreshPayouts()]);
    expect(await payoutOf('2024-01-01')).toMatchObject({ graceFeeAmount: '50000.0000' });
    expect(await payoutOf('2024-02-01')).toMatchObject({ graceFeeAmount: '30000.0000' });
    await assertAllocationsConsistent();
  });

  it('test_FR_REV_08_brand_isolation — phí của thương hiệu A không trừ vào kỳ của B', async () => {
    await insertFees('2024-01-10T03:00:00Z', 3);
    await insertOrder('2024-01-20T03:00:00Z', 80_000, 2);
    await rev.refreshPayouts();
    expect(await payoutOf('2024-01-01', brandB)).toMatchObject({
      graceFeeAmount: '0.0000',
      netAmount: '80000.0000',
      outstandingGraceFee: '0.0000',
    });
    const invoice = await brandB('GET', `/slot-rentals/${fx.rentals[0]}/invoice`);
    expect(invoice.statusCode).toBe(403);
  });
});

describe('FR-SLT-53 — ghi nhận kỳ chi trả sau khi trừ phí', () => {
  it('test_FR_SLT_53_net_zero_needs_no_account — kỳ thực nhận 0 đồng không cần tài khoản, tự ghi NET_ZERO', async () => {
    await insertFees('2024-01-10T03:00:00Z', 5);
    await insertOrder('2024-01-20T03:00:00Z', 30_000);
    await rev.refreshPayouts();
    const { id } = await payoutOf('2024-01-01');

    const res = await pay(id, {});
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<PayoutBody>()).toMatchObject({
      status: 'PAID',
      transferReference: 'NET_ZERO',
      netAmount: '0.0000',
    });
  });

  it('test_FR_SLT_53_positive_net_keeps_conditions — kỳ lớn hơn 0 vẫn cần mã giao dịch và tài khoản', async () => {
    await insertFees('2024-01-10T03:00:00Z', 1);
    await insertOrder('2024-01-20T03:00:00Z', 30_000);
    await rev.refreshPayouts();
    const { id } = await payoutOf('2024-01-01');

    expect((await pay(id, {})).statusCode).toBe(400);
    const unverified = await pay(id, { transferReference: 'FT-1' });
    expect(unverified.statusCode).toBe(409);
    expect(unverified.json<{ code: string }>().code).toBe('BRAND_NOT_VERIFIED');
  });
});

describe('Đối soát và hóa đơn', () => {
  it('test_FR_SLT_18_settlement_includes_grace_fee — phí hiện riêng, số phải chuyển chưa trừ; hóa đơn không có đơn vẫn có dòng', async () => {
    await insertFees('2024-01-10T03:00:00Z', 2, { index: 0 });
    await insertFees('2024-01-12T03:00:00Z', 1, { index: 1 });
    await client.query(
      `UPDATE rental_grace_fees SET waived_at = now(), waived_reason = 'SUSPENDED'
        WHERE slot_rental_id = $1 AND period_start = '2024-01-11T03:00:00Z'`,
      [fx.rentals[0]],
    );
    await insertOrder('2024-01-20T03:00:00Z', 30_000, 0);
    const res = await brandA('GET', '/settlements?periodStart=2024-01-01&periodEnd=2024-01-31');
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<{
      lines: { rentalId: string; orderCount: number; amountDue: string; graceFee: string }[];
      totals: { amountDue: string; graceFee: string };
    }>();
    expect(body.totals).toMatchObject({ amountDue: '30000.0000', graceFee: '40000.0000' });
    expect(body.lines).toHaveLength(2);
    expect(body.lines.find((l) => l.rentalId === fx.rentals[1])).toMatchObject({
      orderCount: 0,
      amountDue: '0.0000',
      graceFee: '20000.0000',
    });
  });

  it('test_FR_EXP_11_display_grace_fee_to_brand_admin — hóa đơn hiện phí đã phát sinh, đã trừ, còn phải trừ và hạn ân hạn', async () => {
    const rentalId = await enterGrace(new Date('2024-01-10T03:00:00Z'), { graceDays: 4 });
    await insertFees('2024-01-10T03:00:00Z', 4);
    await client.query(
      `UPDATE rental_grace_fees SET waived_at = now(), waived_reason = 'SUSPENDED'
        WHERE slot_rental_id = $1 AND period_start = '2024-01-13T03:00:00Z'`,
      [rentalId],
    );
    await insertOrder('2024-01-20T03:00:00Z', 30_000);
    await rev.refreshPayouts();

    const res = await brandA('GET', `/slot-rentals/${rentalId}/invoice`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      graceFeeAmount: '0.0000',
      graceFeePerDay: '20000.0000',
      graceEndsAt: '2024-01-14T03:00:00.000Z',
      graceFees: {
        days: 3,
        accrued: '60000.0000',
        deducted: '30000.0000',
        outstanding: '30000.0000',
      },
    });
  });
});

describe('FR-SLT-32 — đặt phí ân hạn của slot', () => {
  const url = () => `/slots/${fx.slots[0]}/rent-price`;

  it('test_FR_SLT_32_set_slot_grace_fee — đặt kèm giá thuê; không gửi thì giữ nguyên; số âm bị từ chối', async () => {
    const set = await admin('PUT', url(), {
      payload: { monthlyRentPrice: '1000000.0000', graceFeePerDay: '25000.0000' },
    });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json()).toMatchObject({ graceFeePerDay: '25000.0000' });

    const keep = await admin('PUT', url(), { payload: { monthlyRentPrice: '1200000.0000' } });
    expect(keep.json()).toMatchObject({
      monthlyRentPrice: '1200000.0000',
      graceFeePerDay: '25000.0000',
    });

    const negative = await admin('PUT', url(), {
      payload: { monthlyRentPrice: '1000000.0000', graceFeePerDay: '-1.0000' },
    });
    expect(negative.statusCode).toBe(400);

    const byBrand = await brandA('PUT', url(), {
      payload: { monthlyRentPrice: '1.0000', graceFeePerDay: '0.0000' },
    });
    expect(byBrand.statusCode).toBe(403);
  });
});
