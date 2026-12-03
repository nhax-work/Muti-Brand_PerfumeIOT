/**
 * Bản đồ và mức quan tâm của slot trống (FR-SLT-62, FR-MCH-03, BR-012, ADR-0037 mục 7) trên PostgreSQL
 * thật.
 *
 * Fixture: slot 0, 1 của A; slot 2, 3 của B; slot 4 đã thanh lý. Test cho slot 1 và 3 thành slot trống.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let admin: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;
let originalVersion: string;
const testVersion = randomUUID();

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  app = await createTestApp();
  admin = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  const current = await client.query<{ id: string }>(
    `SELECT id FROM agreement_versions WHERE is_current`,
  );
  originalVersion = current.rows[0]!.id;
  await client.query(
    `INSERT INTO agreement_versions
            (id, version, title, content, content_hash, is_current, published_at, created_by)
     SELECT $1, $2, title, content, content_hash, false, now(), created_by
       FROM agreement_versions WHERE id = $3`,
    [testVersion, `v2.0-${fx.runId}`, originalVersion],
  );
}, 60_000);

/** Công bố hợp đồng v2.0, hoặc trả về phiên bản cũ. */
async function useAgreement(id: string): Promise<void> {
  await client.query('BEGIN');
  await client.query(`UPDATE agreement_versions SET is_current = false WHERE is_current`);
  await client.query(`UPDATE agreement_versions SET is_current = true WHERE id = $1`, [id]);
  await client.query('COMMIT');
}

beforeEach(async () => {
  await useAgreement(testVersion);
  await client.query(`DELETE FROM orders WHERE payment_reference LIKE 'INTEREST-%'`);
  // Đơn của fixture không được tính, để mỗi test tự đặt số đơn của từng slot.
  await client.query(
    `UPDATE orders SET status = 'EXPIRED', paid_at = NULL
      WHERE machine_id = $1 AND status IN ('DISPENSED', 'FORFEITED')`,
    [fx.machineId],
  );
  await client.query(
    `UPDATE machine_slots SET monthly_rent_price = 1000000, active_bottle_id = NULL
      WHERE machine_id = $1`,
    [fx.machineId],
  );
  await client.query(`UPDATE slot_rentals SET status = 'CLOSED' WHERE id = ANY($1::uuid[])`, [
    [fx.rentals[1], fx.rentals[3]],
  ]);
  await client.query(`UPDATE locations SET latitude = NULL, longitude = NULL WHERE id = $1`, [
    fx.locationId,
  ]);
});

afterAll(async () => {
  await useAgreement(originalVersion);
  await client.query(`DELETE FROM agreement_versions WHERE id = $1`, [testVersion]);
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});

/** Thêm `count` đơn vào slot `index`. */
async function addOrders(
  index: number,
  count: number,
  { status = 'DISPENSED', owner = 'BRAND', paid = true } = {},
): Promise<void> {
  await client.query(
    `INSERT INTO orders (id, brand_id, slot_rental_id, revenue_owner, machine_id, slot_id,
                         fragrance_product_id, product_name_snapshot, amount, currency, status,
                         payment_reference, idempotency_key, expires_at, paid_at, created_at)
     SELECT x.id, r.brand_id, r.id, $4::revenue_owner_type, $5, $2, r.fragrance_product_id,
            'San pham test', 35000, 'VND', $3::order_status, 'INTEREST-' || x.id,
            'INTEREST-' || x.id, now(), CASE WHEN $6 THEN now() END, now()
       FROM slot_rentals r, (SELECT gen_random_uuid() AS id FROM generate_series(1, $7)) x
      WHERE r.id = $1`,
    [fx.rentals[index], fx.slots[index], status, owner, fx.machineId, paid, count],
  );
}

interface SlotBody {
  slotId: string;
  interestLevel: string | null;
  latitude: number | null;
  longitude: number | null;
}

async function available(): Promise<{ body: string; level: (index: number) => string | null }> {
  const res = await brandA('GET', `/slots/available?machineId=${fx.machineId}&pageSize=200`);
  expect(res.statusCode, res.body).toBe(200);
  const items = res.json<{ items: SlotBody[] }>().items;
  return {
    body: res.body,
    level: (index) => {
      const slot = items.find((s) => s.slotId === fx.slots[index]);
      if (!slot) throw new Error(`Slot ${index} không có trong danh sách trống`);
      return slot.interestLevel;
    },
  };
}

describe('FR-SLT-62 — mức quan tâm', () => {
  it('test_FR_SLT_62_levels_of_vacant_slots_only — xếp cả slot đang thuê nhưng chỉ trả mức của slot trống, không lộ số đơn', async () => {
    await addOrders(0, 7);
    await addOrders(1, 3);
    await addOrders(2, 11);
    await addOrders(3, 23);
    const result = await available();
    // Xếp 3, 7, 11, 23: mốc 1 là 7, mốc 2 là 11.
    expect(result.level(1)).toBe('LOW');
    expect(result.level(3)).toBe('HIGH');
    const parsed = JSON.parse(result.body) as { items: Record<string, unknown>[] };
    expect(parsed.items.map((s) => s['slotId']).sort()).toEqual([fx.slots[1], fx.slots[3]].sort());
    for (const item of parsed.items) {
      expect(Object.keys(item).filter((k) => /order|count|rank|brand|product/i.test(k))).toEqual([
        'machineSlotCount',
      ]);
    }
    for (const secret of [fx.brandB, ...fx.brandBProductNames]) {
      expect(result.body).not.toContain(secret);
    }
  });

  it('test_FR_SLT_62_counts_same_orders_as_revenue — tính đơn bỏ lượt và đơn hàng thanh lý; không tính đơn lỗi, chưa trả tiền', async () => {
    await addOrders(0, 2);
    await addOrders(2, 4);
    await addOrders(3, 3);
    await addOrders(1, 1);
    await addOrders(1, 2, { status: 'FORFEITED' });
    await addOrders(1, 2, { owner: 'PLATFORM' });
    await addOrders(1, 50, { status: 'REFUNDED' });
    await addOrders(1, 50, { status: 'EXPIRED', paid: false });
    // Slot 1 có 5 đơn được tính: xếp 2, 3, 4, 5 → mốc 1 là 3, mốc 2 là 4.
    const result = await available();
    expect(result.level(1)).toBe('HIGH');
    expect(result.level(3)).toBe('LOW');
  });

  it('test_FR_SLT_62_ties_share_level — các slot bằng số đơn luôn cùng mức', async () => {
    for (const i of [0, 1, 2, 3]) await addOrders(i, 5);
    const result = await available();
    expect([result.level(1), result.level(3)]).toEqual(['LOW', 'LOW']);
  });

  it('test_FR_SLT_62_not_enough_data — slot chưa có đơn, hoặc chưa đủ slot để xếp, thì chưa có dữ liệu', async () => {
    await addOrders(0, 5);
    await addOrders(3, 9);
    expect((await available()).level(3)).toBeNull();
    await addOrders(2, 7);
    const result = await available();
    expect(result.level(3)).toBe('HIGH');
    expect(result.level(1)).toBeNull();
  });

  it('test_FR_SLT_62_excludes_unlisted_and_removed — không xếp slot chưa có giá, đã xóa hoặc của máy đã gỡ', async () => {
    for (const i of [0, 2, 3]) await addOrders(i, i + 1);
    expect((await available()).level(3)).not.toBeNull();
    await client.query(`UPDATE machine_slots SET monthly_rent_price = NULL WHERE id = $1`, [
      fx.slots[0],
    ]);
    expect((await available()).level(3)).toBeNull();
  });

  it('test_FR_SLT_62_off_before_agreement_v2 — hợp đồng hiện hành chưa phải v2.0 thì không hiện mức nào', async () => {
    for (const i of [0, 1, 2, 3]) await addOrders(i, i + 1);
    expect((await available()).level(3)).not.toBeNull();
    await useAgreement(originalVersion);
    const result = await available();
    expect([result.level(1), result.level(3)]).toEqual([null, null]);
  });
});

describe('FR-MCH-03 — tọa độ địa điểm', () => {
  const update = (body: Record<string, unknown>, user = admin) =>
    user('PUT', `/locations/${fx.locationId}`, { payload: body });

  it('test_FR_MCH_03_location_coordinates — nhập, hiện ở slot trống, xóa được', async () => {
    const res = await update({ latitude: 10.776889, longitude: 106.700806 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ latitude: 10.776889, longitude: 106.700806 });
    const list = await brandA('GET', `/slots/available?machineId=${fx.machineId}`);
    expect(list.json<{ items: SlotBody[] }>().items[0]).toMatchObject({
      latitude: 10.776889,
      longitude: 106.700806,
    });
    // Sửa trường khác không làm mất tọa độ.
    expect((await update({ address: 'Số 1' })).json()).toMatchObject({ latitude: 10.776889 });
    expect((await update({ latitude: null, longitude: null })).json()).toMatchObject({
      latitude: null,
      longitude: null,
    });
  });

  it('test_FR_MCH_03_rejects_bad_coordinates — thiếu một nửa, ngoài phạm vi, sai quyền', async () => {
    for (const body of [
      { latitude: 10 },
      { longitude: 106 },
      { latitude: 10, longitude: null },
      { latitude: null, longitude: 106 },
      { latitude: 90.1, longitude: 106 },
      { latitude: 10, longitude: -180.1 },
    ]) {
      expect((await update(body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    expect((await update({ latitude: 1, longitude: 1 }, brandA)).statusCode).toBe(403);
    await expect(
      client.query(`UPDATE locations SET latitude = 10 WHERE id = $1`, [fx.locationId]),
    ).rejects.toThrow('chk_location_coordinates');
  });
});
