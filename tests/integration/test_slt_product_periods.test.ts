/**
 * Lịch sử sản phẩm theo slot trên PostgreSQL thật (FR-SLT-63, ADR-0062 mục 5). Bảng
 * slot_product_periods do trigger trên slot_rentals ghi: gán sản phẩm mở giai đoạn, đổi sản phẩm hay
 * đổi slot đóng giai đoạn cũ và mở giai đoạn mới, hóa đơn kết thúc thì đóng; hóa đơn gia hạn còn DRAFT
 * chưa tính. API trả từng giai đoạn kèm số lượt xịt và doanh thu của đúng sản phẩm đó.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

interface Period {
  id: string;
  slotId: string;
  slotNumber: number;
  fragranceProductId: string;
  productName: string;
  startedAt: string;
  endedAt: string | null;
  dispenseCount: number;
  revenue: string;
  currency: string;
}

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let asBrandA: ReturnType<typeof asUser>;
let asBrandB: ReturnType<typeof asUser>;
let asSuper: ReturnType<typeof asUser>;

beforeAll(async () => {
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  // Gán sản phẩm cần hóa đơn đã thanh toán (FR-SLT-27); có paid_at thì phải có số hóa đơn.
  await raw.query(
    `UPDATE slot_rentals SET paid_at = now(), invoice_number = 'HD-SPP-' || left(id::text, 8)
      WHERE id = ANY($1)`,
    [fx.rentals],
  );
  app = await createTestApp();
  asBrandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  asBrandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
  asSuper = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
});

afterAll(async () => {
  await app?.close();
  if (fx) await cleanupIsolationFixture(raw, fx);
  await raw?.end();
});

async function periodsVia(as: ReturnType<typeof asUser>, rentalId: string): Promise<Period[]> {
  const res = await as('GET', `/slot-rentals/${rentalId}/product-periods`);
  expect(res.statusCode).toBe(200);
  return res.json<Period[]>();
}

async function rowsOf(rentalId: string) {
  const res = await raw.query<{
    id: string;
    slot_id: string;
    fragrance_product_id: string;
    ended_at: Date | null;
  }>(
    `SELECT id, slot_id, fragrance_product_id, ended_at
       FROM slot_product_periods WHERE slot_rental_id = $1 ORDER BY started_at, id`,
    [rentalId],
  );
  return res.rows;
}

async function addDispensedOrder(rentalIndex: number, productId: string): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  await raw.query(
    `INSERT INTO orders (id, brand_id, slot_rental_id, revenue_owner, machine_id, slot_id,
                         fragrance_product_id, product_name_snapshot, amount, currency, status,
                         payment_reference, idempotency_key, expires_at, paid_at, dispensed_at)
     SELECT gen_random_uuid(), sr.brand_id, sr.id, 'BRAND', $2, sr.slot_id, $3, 'SPP', '41000.0000',
            'VND', 'DISPENSED', $4, $5, now() + interval '15 minutes', now(), now()
       FROM slot_rentals sr WHERE sr.id = $1`,
    [fx.rentals[rentalIndex], fx.machineId, productId, `PAY-SPP-${tag}`, `IDEM-SPP-${tag}`],
  );
}

describe('Lịch sử sản phẩm theo slot (FR-SLT-63, ADR-0062 mục 5)', () => {
  it('test_FR_SLT_63_active_rental_has_one_open_period_with_sales', async () => {
    // rentals[0] của A bán products[0] từ đầu kỳ, có hai đơn DISPENSED 35.000.
    const periods = await periodsVia(asBrandA, fx.rentals[0]!);
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({
      fragranceProductId: fx.products[0],
      slotId: fx.slots[0],
      slotNumber: 1,
      endedAt: null,
      dispenseCount: 2,
      revenue: '70000.0000',
      currency: 'VND',
    });
  });

  it('test_FR_SLT_63_changing_product_closes_old_period_and_opens_new_one', async () => {
    // Fixture lắp chai không qua phiếu nạp; tháo chai thì đổi được sản phẩm (ADR-0035).
    await raw.query(`UPDATE machine_slots SET active_bottle_id = NULL WHERE id = $1`, [
      fx.slots[1],
    ]);
    const res = await asBrandA('PUT', `/slot-rentals/${fx.rentals[1]}/product`, {
      payload: { fragranceProductId: fx.products[0] },
    });
    expect(res.statusCode).toBe(200);
    await addDispensedOrder(1, fx.products[0]!);

    const periods = await periodsVia(asBrandA, fx.rentals[1]!);
    expect(periods).toHaveLength(2);
    const [before, after] = periods;
    // Đơn cũ của products[1] nằm ở giai đoạn đầu, đơn mới của products[0] ở giai đoạn sau.
    expect(before).toMatchObject({
      fragranceProductId: fx.products[1],
      dispenseCount: 2,
      revenue: '70000.0000',
    });
    expect(before!.endedAt).not.toBeNull();
    expect(after).toMatchObject({
      fragranceProductId: fx.products[0],
      endedAt: null,
      dispenseCount: 1,
      revenue: '41000.0000',
    });
    expect(after!.startedAt).toBe(before!.endedAt);
  });

  it('test_FR_SLT_63_reassigning_same_product_keeps_open_period', async () => {
    const before = await rowsOf(fx.rentals[1]!);
    const res = await asBrandA('PUT', `/slot-rentals/${fx.rentals[1]}/product`, {
      payload: { fragranceProductId: fx.products[0] },
    });
    expect(res.statusCode).toBe(200);
    expect(await rowsOf(fx.rentals[1]!)).toEqual(before);
  });

  it('test_FR_SLT_63_brand_sees_only_brand_revenue_after_liquidation', async () => {
    // rentals[4] LIQUIDATED: một đơn BRAND trước thanh lý, một đơn PLATFORM sau (FR-REV-06).
    const brandView = await periodsVia(asBrandA, fx.rentals[4]!);
    expect(brandView).toHaveLength(1);
    expect(brandView[0]).toMatchObject({ endedAt: null, dispenseCount: 1, revenue: '35000.0000' });

    const platformView = await periodsVia(asSuper, fx.rentals[4]!);
    expect(platformView[0]).toMatchObject({ dispenseCount: 2, revenue: '70000.0000' });
  });

  it('test_FR_SLT_63_other_brand_is_out_of_scope', async () => {
    const res = await asBrandB('GET', `/slot-rentals/${fx.rentals[0]}/product-periods`);
    expect(res.statusCode).toBe(403);
    expect(res.json<{ code: string }>().code).toBe('FORBIDDEN_SCOPE');
  });

  it('test_FR_SLT_63_moving_rental_to_another_slot_opens_period_there', async () => {
    // rentals[3] của B chuyển sang slot 6 mới (đổi slot, chuyển slot khi gỡ máy).
    const slot6 = randomUUID();
    await raw.query(
      `INSERT INTO machine_slots (id, machine_id, slot_number, calibrated_dosage_ml,
                                  low_stock_threshold_ml, estimated_remaining_ml,
                                  estimated_remaining_sprays, status)
       VALUES ($1, $2, 6, 0.1200, 5.0000, 48.0000, 400, 'AVAILABLE')`,
      [slot6, fx.machineId],
    );
    await raw.query(`UPDATE slot_rentals SET slot_id = $2 WHERE id = $1`, [fx.rentals[3], slot6]);

    const rows = await rowsOf(fx.rentals[3]!);
    expect(rows.map((r) => [r.slot_id, r.fragrance_product_id, r.ended_at === null])).toEqual([
      [fx.slots[3], fx.products[3], false],
      [slot6, fx.products[3], true],
    ]);

    // Trả về slot cũ để phần dọn fixture (xóa hóa đơn theo slot của fixture) xóa được slot 6.
    await raw.query(`UPDATE slot_rentals SET slot_id = $2 WHERE id = $1`, [
      fx.rentals[3],
      fx.slots[3],
    ]);
  });

  it('test_FR_SLT_63_renewal_counts_only_after_it_takes_over', async () => {
    // Hóa đơn gia hạn DRAFT đã trả tiền của rentals[0]: slot vẫn do hóa đơn cũ bán.
    const renewal = randomUUID();
    await raw.query(
      `INSERT INTO slot_rentals (id, slot_id, brand_id, fragrance_product_id, product_assigned_at,
                                 previous_rental_id, status, starts_at, ends_at, price_per_spray,
                                 currency, created_by, paid_at, invoice_number)
       SELECT $1::uuid, slot_id, brand_id, fragrance_product_id, now(), id, 'DRAFT', ends_at,
              ends_at + interval '90 days', price_per_spray, 'VND', created_by, now(), $3
         FROM slot_rentals WHERE id = $2`,
      [renewal, fx.rentals[0], `HD-SPP-R-${renewal.slice(0, 8)}`],
    );
    expect(await rowsOf(renewal)).toEqual([]);

    // Kích hoạt nối tiếp: hóa đơn cũ RENEWED, hóa đơn gia hạn ACTIVE trong cùng transaction.
    await raw.query('BEGIN');
    await raw.query(`UPDATE slot_rentals SET status = 'RENEWED' WHERE id = $1`, [fx.rentals[0]]);
    await raw.query(`UPDATE slot_rentals SET status = 'ACTIVE' WHERE id = $1`, [renewal]);
    await raw.query('COMMIT');

    const old = await rowsOf(fx.rentals[0]!);
    expect(old).toHaveLength(1);
    expect(old[0]!.ended_at).not.toBeNull();
    const next = await rowsOf(renewal);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ fragrance_product_id: fx.products[0], ended_at: null });
  });

  it('test_FR_SLT_63_closing_rental_closes_period', async () => {
    await raw.query(`UPDATE slot_rentals SET status = 'CLOSED' WHERE id = $1`, [fx.rentals[2]]);
    const rows = await rowsOf(fx.rentals[2]!);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.ended_at).not.toBeNull();
  });

  it('test_FR_SLT_63_database_allows_one_open_period_per_rental', async () => {
    await expect(
      raw.query(
        `INSERT INTO slot_product_periods (slot_rental_id, slot_id, fragrance_product_id, started_at)
         VALUES ($1, $2, $3, now())`,
        [fx.rentals[1], fx.slots[1], fx.products[1]],
      ),
    ).rejects.toMatchObject({ constraint: 'uq_slot_product_period_open' });
  });
});
