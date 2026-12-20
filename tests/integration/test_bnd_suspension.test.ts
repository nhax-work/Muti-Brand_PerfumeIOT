import { refillCloseForm } from './helpers/refill-close.js';
/**
 * Giữ tiền và hàng khi thương hiệu không ACTIVE (FR-BND-11, ADR-0037 mục 3) trên PostgreSQL thật:
 *   - từng thao tác bị từ chối hoặc vẫn cho làm;
 *   - job thanh lý và chuyển sở hữu bỏ qua thương hiệu bị giữ;
 *   - gỡ đình chỉ dời hạn đúng bằng thời gian bị giữ;
 *   - đình chỉ cùng lúc với chi tiền hoặc thanh lý.
 *
 * Fixture: slot 0, 1 của thương hiệu A; slot 2, 3 của thương hiệu B.
 */

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ExpService } from '../../apps/api/src/modules/exp/index.js';
import { SltJobs } from '../../apps/api/src/modules/slt/index.js';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let inventoryStaff: PlatformStaff;
let adminToken: string;
let admin: ReturnType<typeof asUser>;
let inventory: ReturnType<typeof asUser>;
let sltJobs: SltJobs;
let exp: ExpService;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', [
    'inventory.manage',
    'inventory.adjust',
    'machine.view',
  ]);
  app = await createTestApp();
  adminToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  admin = asUser(app, adminToken);
  inventory = asUser(app, (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken);
  sltJobs = app.get(SltJobs);
  exp = app.get(ExpService);
}, 60_000);

afterEach(async () => {
  await client.query(`UPDATE brands SET status = 'ACTIVE', suspended_at = NULL WHERE id = $1`, [
    fx.brandA,
  ]);
  await purgeBottleEvents(client);
  await client.query(`DELETE FROM refill_sessions WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM brand_payouts WHERE brand_id = $1`, [fx.brandA]);
  await client.query(`DELETE FROM storage_compensations WHERE brand_id = $1`, [fx.brandA]);
  await client.query(`DELETE FROM bottle_returns WHERE brand_id = $1`, [fx.brandA]);
  await client.query(
    `UPDATE slot_rentals SET status = 'ACTIVE', starts_at = $2, ends_at = $3, grace_ends_at = NULL
      WHERE id = ANY($1::uuid[])`,
    [[fx.rentals[0], fx.rentals[1]], fx.rentalStartsAt, fx.rentalEndsAt],
  );
  await client.query(
    `UPDATE bottles SET status = 'INSTALLED', owner = 'BRAND', liquidated_at = NULL,
                        source_rental_id = NULL, removed_at = NULL
      WHERE id = ANY($1::uuid[])`,
    [[fx.bottles[0], fx.bottles[1]]],
  );
  await client.query(
    `UPDATE machine_slots SET status = 'AVAILABLE', active_bottle_id = $2 WHERE id = $1`,
    [fx.slots[0], fx.bottles[0]],
  );
});

afterAll(async () => {
  await client.query(
    `UPDATE brands SET legal_verified_at = NULL, legal_verified_by = NULL WHERE id = $1`,
    [fx.brandA],
  );
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await app.close();
  await client.end();
});

const ago = (ms: number) => new Date(Date.now() - ms);
const inFuture = (ms: number) => new Date(Date.now() + ms);

async function setStatus(status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED') {
  const res = await admin('PUT', `/brands/${fx.brandA}/status`, {
    payload: { status },
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });
  expect(res.statusCode, res.body).toBe(200);
}

/** Đặt thẳng trạng thái bị giữ từ `heldFrom`, như thể thương hiệu đã bị đình chỉ từ lúc đó. */
async function holdSince(heldFrom: Date, status = 'SUSPENDED') {
  await client.query(
    `UPDATE brands SET status = $2::brand_status, suspended_at = $3 WHERE id = $1`,
    [fx.brandA, status, heldFrom],
  );
}

async function confirmedPayout(): Promise<string> {
  await client.query(
    `UPDATE brands SET tax_code = '0312345678', legal_verified_at = now(), legal_verified_by = $2,
                       payout_account_ciphertext = '\\x00'::bytea, payout_account_key_version = 1
      WHERE id = $1`,
    [fx.brandA, fx.superAdminId],
  );
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO brand_payouts (brand_id, period_month, status, order_count, amount, confirmed_at)
     VALUES ($1, '2020-01-01', 'CONFIRMED', 1, 35000, now()) RETURNING id`,
    [fx.brandA],
  );
  return rows[0]!.id;
}

const pay = async (id: string) =>
  admin('POST', `/brand-payouts/${id}/pay`, {
    payload: { transferReference: 'FT-TEST' },
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });

async function bottleReturn(readyAt: Date, pickupDeadline: Date): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO bottle_returns (slot_rental_id, brand_id, return_method, ready_at, pickup_deadline,
                                 reminder_sent_at, created_by)
     VALUES ($1, $2, 'WAREHOUSE_PICKUP', $3, $4, $3, $5) RETURNING id`,
    [fx.rentals[1], fx.brandA, readyAt, pickupDeadline, fx.superAdminId],
  );
  await client.query(`UPDATE bottles SET bottle_return_id = NULL WHERE id = $1`, [fx.bottles[1]]);
  return rows[0]!.id;
}

async function returnRow(id: string) {
  const { rows } = await client.query<{
    pickup_deadline: Date;
    reminder_sent_at: Date | null;
    forfeited_at: Date | null;
    handed_over_at: Date | null;
  }>(`SELECT * FROM bottle_returns WHERE id = $1`, [id]);
  return rows[0]!;
}

/** Hóa đơn slot `index` đang ân hạn. */
async function grace(index: number, endsAt: Date, graceEndsAt: Date) {
  await client.query(
    `UPDATE slot_rentals SET status = 'GRACE', starts_at = $2, ends_at = $3, grace_ends_at = $4
      WHERE id = $1`,
    [fx.rentals[index], new Date(endsAt.getTime() - 90 * DAY_MS), endsAt, graceEndsAt],
  );
}

async function rentalRow(index: number) {
  const { rows } = await client.query<{ status: string; grace_ends_at: Date }>(
    `SELECT status, grace_ends_at FROM slot_rentals WHERE id = $1`,
    [fx.rentals[index]],
  );
  return rows[0]!;
}

/** Dời hạn tính theo đồng hồ lúc gọi API, nên cho phép lệch vài giây. */
function expectShift(before: Date, after: Date, expectedMs: number) {
  expect(Math.abs(after.getTime() - before.getTime() - expectedMs)).toBeLessThan(10_000);
}

describe('Thao tác khi thương hiệu bị giữ (FR-BND-11 AC1)', () => {
  it.each(['SUSPENDED', 'DISABLED'] as const)(
    'test_FR_BND_11_payout_blocked — %s thì không chi trả được, về ACTIVE thì chi được',
    async (status) => {
      const id = await confirmedPayout();
      await setStatus(status);
      const blocked = await pay(id);
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json()).toMatchObject({ code: 'BRAND_SUSPENDED' });

      await setStatus('ACTIVE');
      expect((await pay(id)).statusCode).toBe(200);
    },
  );

  it('test_FR_BND_11_compensation_blocked — không chi bồi thường được', async () => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO storage_compensations (brand_id, bottle_id, slot_rental_id, bottle_retail_price,
                                          coverage_percent, amount)
       VALUES ($1, $2, $3, 2400000, 50, 1200000) RETURNING id`,
      [fx.brandA, fx.bottles[0], fx.rentals[0]],
    );
    const payCompensation = async () =>
      admin('POST', `/storage-compensations/${rows[0]!.id}/payout`, {
        payload: { payoutReference: 'FT-TEST' },
        headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
      });
    await setStatus('SUSPENDED');
    expect((await payCompensation()).json()).toMatchObject({ code: 'BRAND_SUSPENDED' });
    await setStatus('ACTIVE');
    const paid = await payCompensation();
    expect(paid.statusCode, paid.body).toBe(200);
  });

  it('test_FR_BND_11_install_blocked_remove_allowed — không mở, không đóng phiếu nạp; vẫn tháo chai được', async () => {
    const open = () => inventory('POST', '/refill-sessions', { payload: { slotId: fx.slots[0] } });

    // Phiếu mở trước khi đình chỉ: không đóng (lắp chai) được.
    const session = await open();
    expect(session.statusCode, session.body).toBe(201);
    const id = session.json<{ id: string }>().id;
    await setStatus('SUSPENDED');
    const closed = await inventory(
      'POST',
      `/refill-sessions/${id}/close`,
      await refillCloseForm({
        payload: {
          newBottleId: fx.bottles[0],
          machineTestConfirmed: true,
          checklistCompleted: true,
          sealCode: fx.sealCodes[0],
          sealIntact: true,
        },
      }),
    );
    expect(closed.statusCode).toBe(409);
    expect(closed.json()).toMatchObject({ code: 'BRAND_SUSPENDED' });
    await purgeBottleEvents(client);
    await client.query(`DELETE FROM refill_sessions WHERE id = $1`, [id]);

    expect((await open()).json()).toMatchObject({ code: 'BRAND_SUSPENDED' });
    const worklist = await inventory('GET', '/refill-worklist');
    expect(worklist.statusCode, worklist.body).toBe(200);
    expect(worklist.body).not.toContain(fx.rentals[0]);

    const removed = await inventory('DELETE', `/slots/${fx.slots[0]}/bottle`);
    expect(removed.statusCode, removed.body).toBe(200);
  });

  it('test_FR_BND_11_handover_blocked — không bàn giao hàng trả được', async () => {
    const id = await bottleReturn(ago(DAY_MS), inFuture(10 * DAY_MS));
    const handover = () =>
      inventory('POST', `/bottle-returns/${id}/handover`, {
        payload: { recipientName: 'Nguyễn Văn A' },
      });
    await setStatus('SUSPENDED');
    expect((await handover()).json()).toMatchObject({ code: 'BRAND_SUSPENDED' });
    expect((await returnRow(id)).handed_over_at).toBeNull();

    await setStatus('ACTIVE');
    const ok = await handover();
    expect(ok.statusCode, ok.body).toBe(200);
  });

  it('test_FR_BND_11_other_brand_unaffected — thương hiệu khác vẫn mở phiếu nạp được', async () => {
    await setStatus('SUSPENDED');
    const res = await inventory('POST', '/refill-sessions', { payload: { slotId: fx.slots[2] } });
    expect(res.statusCode, res.body).toBe(201);
  });
});

describe('Mốc bị giữ (FR-BND-11 AC3)', () => {
  it('test_FR_BND_11_keeps_first_hold_time — đổi qua lại SUSPENDED và DISABLED không làm mới mốc', async () => {
    const suspendedAt = async () =>
      (
        await client.query<{ at: Date | null }>(
          `SELECT suspended_at AS at FROM brands WHERE id = $1`,
          [fx.brandA],
        )
      ).rows[0]!.at;
    await setStatus('SUSPENDED');
    const first = await suspendedAt();
    expect(first).not.toBeNull();
    await setStatus('DISABLED');
    await setStatus('SUSPENDED');
    expect(await suspendedAt()).toEqual(first);
    await setStatus('ACTIVE');
    expect(await suspendedAt()).toBeNull();
  });
});

describe('Job và dời hạn (FR-BND-11 AC2, AC4)', () => {
  it('test_FR_BND_11_no_liquidation_while_held — bị giữ thì không thanh lý, gỡ ra cũng không bị thanh lý ngay', async () => {
    // Vào ân hạn 5 ngày trước, bị giữ 4 ngày, hạn ân hạn đã qua 1 ngày.
    await grace(0, ago(5 * DAY_MS), ago(DAY_MS));
    await holdSince(ago(4 * DAY_MS));
    await sltJobs.autoTransitionToLiquidated();
    expect((await rentalRow(0)).status).toBe('GRACE');

    const before = (await rentalRow(0)).grace_ends_at;
    await setStatus('ACTIVE');
    const after = (await rentalRow(0)).grace_ends_at;
    expectShift(before, after, 4 * DAY_MS);

    await sltJobs.autoTransitionToLiquidated();
    expect((await rentalRow(0)).status).toBe('GRACE');
    const { rows } = await client.query<{ metadata: { graceDeadlines: unknown[] } }>(
      `SELECT metadata FROM audit_logs
        WHERE target_id = $1 AND action = 'bnd.brand.status_changed' ORDER BY occurred_at DESC LIMIT 1`,
      [fx.brandA],
    );
    expect(rows[0]!.metadata.graceDeadlines).toHaveLength(1);
  });

  it('test_FR_BND_11_shift_from_grace_start — vào ân hạn sau khi bị giữ thì chỉ dời từ lúc vào ân hạn', async () => {
    await grace(0, ago(2 * DAY_MS), inFuture(5 * DAY_MS));
    await holdSince(ago(10 * DAY_MS));
    const before = (await rentalRow(0)).grace_ends_at;
    await setStatus('ACTIVE');
    expectShift(before, (await rentalRow(0)).grace_ends_at, 2 * DAY_MS);
  });

  it('test_FR_BND_11_expired_before_hold_not_shifted — hạn đã qua trước khi bị giữ thì không dời, gỡ ra bị thanh lý', async () => {
    await grace(0, ago(10 * DAY_MS), ago(3 * DAY_MS));
    await holdSince(ago(DAY_MS));
    const before = (await rentalRow(0)).grace_ends_at;
    await setStatus('ACTIVE');
    expect((await rentalRow(0)).grace_ends_at).toEqual(before);
    await sltJobs.autoTransitionToLiquidated();
    expect((await rentalRow(0)).status).toBe('LIQUIDATED');
  });

  it('test_FR_BND_11_other_rentals_untouched — hóa đơn không ở GRACE không bị đụng tới', async () => {
    await holdSince(ago(4 * DAY_MS));
    await setStatus('ACTIVE');
    const { rows } = await client.query<{ ends_at: Date; grace_ends_at: Date | null }>(
      `SELECT ends_at, grace_ends_at FROM slot_rentals WHERE id = $1`,
      [fx.rentals[0]],
    );
    expect(rows[0]).toEqual({ ends_at: fx.rentalEndsAt, grace_ends_at: null });
  });

  it('test_FR_BND_11_returns_held_and_shifted — hàng trả quá hạn không bị chuyển sở hữu, hạn được dời và nhắc lại', async () => {
    const id = await bottleReturn(ago(20 * DAY_MS), ago(HOUR_MS));
    await holdSince(ago(5 * DAY_MS));
    await exp.sweepOverdueForfeitures();
    expect((await returnRow(id)).forfeited_at).toBeNull();

    const before = (await returnRow(id)).pickup_deadline;
    await setStatus('ACTIVE');
    const after = await returnRow(id);
    expectShift(before, after.pickup_deadline, 5 * DAY_MS);
    expect(after.reminder_sent_at).toBeNull();

    await exp.sweepOverdueForfeitures();
    expect((await returnRow(id)).forfeited_at).toBeNull();
  });

  it('test_FR_BND_11_return_ready_during_hold — phiếu sẵn sàng khi đang bị giữ thì chỉ dời từ lúc sẵn sàng', async () => {
    const id = await bottleReturn(ago(2 * DAY_MS), inFuture(12 * DAY_MS));
    await holdSince(ago(6 * DAY_MS));
    const before = (await returnRow(id)).pickup_deadline;
    await setStatus('ACTIVE');
    expectShift(before, (await returnRow(id)).pickup_deadline, 2 * DAY_MS);
  });
});

describe('Đình chỉ chạy cùng lúc với thao tác khác (FR-BND-11 AC5)', () => {
  /** Một phiên khác đổi trạng thái thương hiệu nhưng chưa commit. */
  async function suspendWithoutCommit(): Promise<pg.Client> {
    const other = await openRawClient();
    await other.query('BEGIN');
    await other.query(
      `UPDATE brands SET status = 'SUSPENDED', suspended_at = now() WHERE id = $1`,
      [fx.brandA],
    );
    return other;
  }

  /** Chờ tới khi có phiên bị chặn bởi khóa, để chắc hai luồng thật sự chồng nhau. */
  async function waitUntilBlocked() {
    for (let i = 0; i < 100; i++) {
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (rows[0]!.n > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('Không có phiên nào chờ khóa');
  }

  it('test_FR_BND_11_concurrent_payout — đang chi trả thì chờ việc đình chỉ xong rồi bị từ chối', async () => {
    const id = await confirmedPayout();
    const other = await suspendWithoutCommit();
    try {
      const payment = pay(id);
      await waitUntilBlocked();
      await other.query('COMMIT');
      expect((await payment).json()).toMatchObject({ code: 'BRAND_SUSPENDED' });
    } finally {
      await other.end();
    }
    const { rows } = await client.query<{ status: string }>(
      `SELECT status FROM brand_payouts WHERE id = $1`,
      [id],
    );
    expect(rows[0]!.status).toBe('CONFIRMED');
  });

  it('test_FR_BND_11_concurrent_liquidation — job đã chọn hóa đơn vẫn bỏ qua khi thương hiệu vừa bị đình chỉ', async () => {
    await grace(0, ago(10 * DAY_MS), ago(DAY_MS));
    const other = await suspendWithoutCommit();
    try {
      const job = sltJobs.autoTransitionToLiquidated();
      await waitUntilBlocked();
      await other.query('COMMIT');
      await job;
    } finally {
      await other.end();
    }
    expect((await rentalRow(0)).status).toBe('GRACE');
  });

  it('test_FR_BND_11_suspend_waits_for_payment — đình chỉ chờ thao tác tiền đang chạy hoàn tất', async () => {
    const other = await openRawClient();
    try {
      await other.query('BEGIN');
      await other.query(`SELECT status FROM brands WHERE id = $1 FOR SHARE`, [fx.brandA]);
      let done = false;
      const suspension = setStatus('SUSPENDED').then(() => (done = true));
      await waitUntilBlocked();
      expect(done).toBe(false);
      await other.query('COMMIT');
      await suspension;
    } finally {
      await other.end();
    }
  });
});
