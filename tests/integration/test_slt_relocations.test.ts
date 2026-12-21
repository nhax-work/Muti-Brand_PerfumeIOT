import { refillCloseForm } from './helpers/refill-close.js';
/**
 * Gỡ máy giữa kỳ thuê (FR-SLT-59 ÷ 61, FR-EXP-26, FR-BND-11, ADR-0037 mục 6) trên PostgreSQL thật.
 *
 * Fixture: máy 1 có slot 0, 1 của A; slot 2, 3 của B; slot 4 đã thanh lý. Test thêm máy 2 (3 slot trống
 * cùng giá, 1 slot khác giá) và máy 3 (1 slot trống cùng giá).
 */

import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DB } from '../../apps/api/src/shared/db/index.js';
import { brandScopedBySlotAndTime } from '../../apps/api/src/shared/scoping/index.js';
import { OutageService, RelocationService, SltJobs } from '../../apps/api/src/modules/slt/index.js';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient, resolveTestDatabaseUrl } from './helpers/db.js';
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
const PRICE = '1000000.0000';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let staff: PlatformStaff;
let relocations: RelocationService;
let outages: OutageService;
let jobs: SltJobs;
let adminToken: string;
let admin: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;
let inventory: ReturnType<typeof asUser>;

const machine2 = randomUUID();
const machine3 = randomUUID();
const slots2 = Array.from({ length: 4 }, () => randomUUID());
const slot3 = randomUUID();
let renewals: string[] = [];

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  staff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', [
    'inventory.manage',
    'inventory.adjust',
    'machine.view',
  ]);
  for (const [id, name] of [
    [machine2, 'M2'],
    [machine3, 'M3'],
  ]) {
    await client.query(
      // ADR-0070: nhân viên kho phụ trách cả máy mới để lắp chai ở đó.
      `INSERT INTO machines (id, location_id, serial_number, display_name, status, operating_mode,
                             simulator_enabled, inventory_staff_id)
       VALUES ($1, $2, $3, $4, 'ONLINE', 'NORMAL', true, $5)`,
      [id, fx.locationId, `${name}-${fx.runId}`, `Máy ${name} ${fx.runId}`, staff.userId],
    );
  }
  for (const [i, id] of [...slots2, slot3].entries()) {
    await client.query(
      `INSERT INTO machine_slots (id, machine_id, slot_number, calibrated_dosage_ml,
                                  low_stock_threshold_ml, estimated_remaining_ml,
                                  estimated_remaining_sprays, monthly_rent_price, status)
       VALUES ($1, $2, $3, 0.1, 1, 0, 0, $4, 'UNAVAILABLE')`,
      [id, id === slot3 ? machine3 : machine2, i + 1, i === 3 ? 2_000_000 : PRICE],
    );
  }
  app = await createTestApp();
  relocations = app.get(RelocationService);
  outages = app.get(OutageService);
  jobs = app.get(SltJobs);
  adminToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  admin = asUser(app, adminToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
  inventory = asUser(app, (await login(app, staff.email, TEST_PASSWORD)).accessToken);
}, 60_000);

const ago = (ms: number) => new Date(Date.now() - ms);
const inFuture = (ms: number) => new Date(Date.now() + ms);
const allMachines = () => [fx.machineId, machine2, machine3];
const brands = () => [fx.brandA, fx.brandB];

async function reset(): Promise<void> {
  await client.query(`DELETE FROM rental_relocations WHERE brand_id = ANY($1::uuid[])`, [brands()]);
  await client.query(`DELETE FROM rental_extensions WHERE brand_id = ANY($1::uuid[])`, [brands()]);
  await client.query(`DELETE FROM rental_grace_fees WHERE brand_id = ANY($1::uuid[])`, [brands()]);
  await purgeBottleEvents(client);
  for (const table of ['machine_outages', 'machine_status_histories', 'refill_sessions']) {
    await client.query(`DELETE FROM ${table} WHERE machine_id = ANY($1::uuid[])`, [allMachines()]);
  }
  await client.query(`DELETE FROM refill_requests WHERE brand_id = ANY($1::uuid[])`, [brands()]);
  // Chai RETURNED_TO_BRAND bắt buộc có phiếu nên đổi cả hai cột cùng lúc.
  await client.query(
    `UPDATE bottles SET bottle_return_id = NULL, status = 'IN_STOCK'
      WHERE brand_id = ANY($1::uuid[]) AND bottle_return_id IS NOT NULL`,
    [brands()],
  );
  await client.query(`DELETE FROM bottle_returns WHERE brand_id = ANY($1::uuid[])`, [brands()]);
  await client.query(`DELETE FROM slot_rentals WHERE id = ANY($1::uuid[])`, [renewals]);
  renewals = [];
  await client.query(
    `UPDATE machines
        SET decommissioned_at = NULL, decommission_reason = NULL, status = 'ONLINE',
            operating_mode = 'NORMAL', maintenance_ticket_id = NULL,
            outage_tracked_since = now() - interval '300 days'
      WHERE id = ANY($1::uuid[])`,
    [allMachines()],
  );
  await client.query(
    `UPDATE brands SET status = 'ACTIVE', suspended_at = NULL, legal_verified_at = NULL,
                       legal_verified_by = NULL, payout_account_ciphertext = NULL,
                       payout_account_key_version = NULL
      WHERE id = ANY($1::uuid[])`,
    [brands()],
  );
  await client.query(
    `UPDATE machine_slots SET active_bottle_id = NULL WHERE machine_id = ANY($1::uuid[])`,
    [allMachines()],
  );
  for (const i of [0, 1, 2, 3]) {
    await client.query(
      `UPDATE bottles SET status = 'INSTALLED', owner = 'BRAND', removed_at = NULL,
                          liquidated_at = NULL, source_rental_id = NULL, damaged_at = NULL
        WHERE id = $1`,
      [fx.bottles[i]],
    );
    await client.query(
      `UPDATE machine_slots SET active_bottle_id = $2, status = 'AVAILABLE' WHERE id = $1`,
      [fx.slots[i], fx.bottles[i]],
    );
    await setRental(i, {});
  }
}

beforeEach(reset);

afterAll(async () => {
  await reset();
  // Hóa đơn đã quay về slot cũ nhưng lịch sử sản phẩm vẫn ghi slot ở máy 2, 3 (ADR-0062).
  await client.query(
    `DELETE FROM slot_product_periods
      WHERE slot_id IN (SELECT id FROM machine_slots WHERE machine_id = ANY($1::uuid[]))`,
    [[machine2, machine3]],
  );
  await purgeBottleEvents(client);
  await client.query(`DELETE FROM machine_slots WHERE machine_id = ANY($1::uuid[])`, [
    [machine2, machine3],
  ]);
  await client.query(`DELETE FROM machine_status_histories WHERE machine_id = ANY($1::uuid[])`, [
    [machine2, machine3],
  ]);
  await purgeBottleEvents(client);
  await client.query(`DELETE FROM machines WHERE id = ANY($1::uuid[])`, [[machine2, machine3]]);
  await cleanupIsolationFixture(client, fx);
  await staff.cleanup();
  await app.close();
  await client.end();
});

interface RentalSetup {
  readonly status?: string;
  readonly startsAt?: Date;
  readonly endsAt?: Date;
  readonly graceEndsAt?: Date | null;
  readonly paidAt?: Date;
  readonly price?: string | null;
}

/** Đặt hóa đơn mẫu: gói 12 tháng đã trả 12.000.000 + 1.200.000, còn 100 ngày, trừ phần được ghi đè. */
async function setRental(index: number, setup: RentalSetup): Promise<string> {
  const id = fx.rentals[index]!;
  await client.query(
    `UPDATE slot_rentals
        SET slot_id = $2, status = $3::slot_rental_status, starts_at = $4, ends_at = $5,
            grace_ends_at = $6, paid_at = $7, invoice_number = $8, monthly_rent_price = $9,
            duration_months = 12, rent_amount = 12000000, storage_amount = 1200000,
            total_amount = 13200000, grace_fee_per_day = 20000, terminated_reason = NULL,
            swapped_from_slot_id = NULL, swapped_at = NULL, non_renewal_requested_at = NULL,
            non_renewal_requested_by = NULL, return_method = NULL
      WHERE id = $1`,
    [
      id,
      fx.slots[index],
      setup.status ?? 'ACTIVE',
      setup.startsAt ?? ago(265 * DAY_MS),
      setup.endsAt ?? inFuture(100 * DAY_MS),
      setup.graceEndsAt ?? null,
      setup.paidAt ?? ago(266 * DAY_MS),
      `HD-REL-${id.slice(0, 8)}`,
      setup.price === undefined ? PRICE : setup.price,
    ],
  );
  return id;
}

/** Hóa đơn gia hạn DRAFT đã trả 2.000.000, nối sau hóa đơn `index`, dài 30 ngày. */
async function insertRenewal(index: number, startsAt: Date): Promise<string> {
  const id = randomUUID();
  renewals.push(id);
  await client.query(
    `INSERT INTO slot_rentals (id, slot_id, brand_id, fragrance_product_id, previous_rental_id,
                               status, starts_at, ends_at, created_by, paid_at, invoice_number,
                               rent_amount, storage_amount, total_amount)
     SELECT $1, slot_id, brand_id, fragrance_product_id, id, 'DRAFT', $3,
            $3::timestamptz + interval '30 days', created_by, now(), $4, 1800000, 200000, 2000000
       FROM slot_rentals WHERE id = $2`,
    [id, fx.rentals[index], startsAt, `HD-REN-${id.slice(0, 8)}`],
  );
  return id;
}

async function rentalRow(id: string) {
  const res = await client.query<{
    slot_id: string;
    status: string;
    starts_at: Date;
    ends_at: Date;
    terminated_reason: string | null;
  }>(
    `SELECT slot_id, status, starts_at, ends_at, terminated_reason FROM slot_rentals WHERE id = $1`,
    [id],
  );
  return res.rows[0]!;
}

async function decommission(machineId = fx.machineId, body: Record<string, unknown> = {}) {
  return admin('POST', `/machines/${machineId}/decommission`, {
    payload: { reason: 'MACHINE_REMOVED', note: 'Hết hợp đồng địa điểm', ...body },
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });
}

interface Relocation {
  id: string;
  slotRentalId: string;
  brandId: string;
  status: string;
  canRelocate: boolean;
  remainingDays: number;
  remainingValue: string;
  respondBy: string;
  notifiedAt: string;
  resumedAt: string | null;
  refundReference: string | null;
  autoDecided: boolean;
  candidateSlots: { slotId: string }[];
}

/** Bản ghi mới nhất của một hóa đơn. */
async function relocationOf(rentalId: string): Promise<Relocation> {
  const list = await admin('GET', `/rental-relocations?slotRentalId=${rentalId}`);
  expect(list.statusCode, list.body).toBe(200);
  const id = list.json<{ items: Relocation[] }>().items[0]!.id;
  return (await admin('GET', `/rental-relocations/${id}`)).json<Relocation>();
}

async function announce(machineId = fx.machineId): Promise<void> {
  const res = await decommission(machineId);
  expect(res.statusCode, res.body).toBe(200);
}

const relocateTo = (user: typeof brandA, id: string, toSlotId: string) =>
  user('POST', `/rental-relocations/${id}/choose`, {
    payload: { choice: 'RELOCATE', toSlotId },
  });
const chooseRefund = (user: typeof brandA, id: string, body: Record<string, unknown> = {}) =>
  user('POST', `/rental-relocations/${id}/choose`, {
    payload: { choice: 'REFUND', returnMethod: 'WAREHOUSE_PICKUP', ...body },
  });
async function refund(id: string) {
  return admin('POST', `/rental-relocations/${id}/refund`, {
    payload: { refundReference: 'FT-REFUND' },
    headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
  });
}
const codeOf = (res: { json: <T>() => T }) => res.json<{ code: string }>().code;

async function verifyBrandA() {
  await client.query(
    `UPDATE brands SET tax_code = '0312345678', legal_verified_at = now(), legal_verified_by = $2,
                       payout_account_ciphertext = '\\x00'::bytea, payout_account_key_version = 1
      WHERE id = $1`,
    [fx.brandA, fx.superAdminId],
  );
}

/** Lắp chai đầu tiên của thương hiệu A vào slot: tháo chai cũ khỏi máy 1, rồi mở và đóng phiếu nạp. */
async function installAt(slotId: string, bottleIndex: number, productRental: string) {
  await client.query(`UPDATE machine_slots SET active_bottle_id = NULL WHERE id = $1`, [
    fx.slots[bottleIndex],
  ]);
  await client.query(`UPDATE bottles SET status = 'IN_STOCK' WHERE id = $1`, [
    fx.bottles[bottleIndex],
  ]);
  await client.query(
    `UPDATE inventory_batches SET authenticity_status = 'APPROVED',
            authenticity_document_url = 'https://example.com/a.pdf',
            authenticity_submitted_by = $2, authenticity_submitted_at = now(),
            authenticity_verified_by = $2, authenticity_verified_at = now()
      WHERE id = (SELECT batch_id FROM bottles WHERE id = $1)
        AND authenticity_status <> 'APPROVED'`,
    [fx.bottles[bottleIndex], fx.superAdminId],
  );
  await client.query(
    `UPDATE slot_rentals SET fragrance_product_id =
            (SELECT fragrance_product_id FROM bottles WHERE id = $2) WHERE id = $1`,
    [productRental, fx.bottles[bottleIndex]],
  );
  const session = await inventory('POST', '/refill-sessions', { payload: { slotId } });
  expect(session.statusCode, session.body).toBe(201);
  const closed = await inventory(
    'POST',
    `/refill-sessions/${session.json<{ id: string }>().id}/close`,
    await refillCloseForm({
      payload: {
        newBottleId: fx.bottles[bottleIndex],
        machineTestConfirmed: true,
        checklistCompleted: true,
        sealCode: fx.sealCodes[bottleIndex],
        sealIntact: true,
      },
    }),
  );
  expect(closed.statusCode, closed.body).toBe(200);
}

describe('FR-SLT-59 — báo gỡ máy', () => {
  it('test_FR_SLT_59_every_rental_status — mỗi hóa đơn còn hiệu lực có một bản ghi; đã thanh lý, đã kết thúc thì không', async () => {
    const active = await setRental(0, {});
    const draft = await setRental(1, {
      status: 'DRAFT',
      startsAt: ago(DAY_MS),
      endsAt: inFuture(390 * DAY_MS),
      paidAt: ago(DAY_MS),
    });
    const grace = await setRental(2, {
      status: 'GRACE',
      startsAt: ago(370 * DAY_MS),
      endsAt: ago(2 * DAY_MS + HOUR_MS),
      graceEndsAt: inFuture(5 * DAY_MS),
    });
    const closed = await setRental(3, { status: 'CLOSED' });
    const res = await decommission();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      operatingMode: 'MAINTENANCE', // máy rảnh nên qua DRAINING rồi sang bảo trì ngay
      decommissionReason: 'MACHINE_REMOVED',
    });

    const list = await admin('GET', `/rental-relocations?machineId=${fx.machineId}`);
    const items = list.json<{ items: Relocation[] }>().items;
    expect(items.map((i) => i.slotRentalId).sort()).toEqual([active, draft, grace].sort());
    expect(items.map((i) => i.slotRentalId)).not.toContain(closed);

    const a = items.find((i) => i.slotRentalId === active)!;
    expect(a).toMatchObject({ status: 'PENDING', remainingDays: 100, canRelocate: true });
    expect(Number(a.remainingValue)).toBe(Math.round((13_200_000 * 100) / 365));
    expect(new Date(a.respondBy).getTime() - new Date(a.notifiedAt).getTime()).toBe(7 * DAY_MS);
    expect(items.find((i) => i.slotRentalId === draft)).toMatchObject({
      canRelocate: true,
      remainingValue: '13200000.0000',
    });
    expect(items.find((i) => i.slotRentalId === grace)).toMatchObject({
      canRelocate: false,
      remainingDays: 0,
      remainingValue: '0.0000',
    });
    // Phí của các khoảng đã bắt đầu được ghi, sau đó không phát sinh thêm.
    await jobs.recordGraceFees();
    const fees = await client.query(`SELECT 1 FROM rental_grace_fees WHERE slot_rental_id = $1`, [
      grace,
    ]);
    expect(fees.rowCount).toBe(3);
  });

  it('test_FR_SLT_59_busy_machine — còn phiên thuê chưa trả, phiếu nạp mở hoặc lần ngừng chưa duyệt thì từ chối', async () => {
    const unpaid = randomUUID();
    renewals.push(unpaid);
    await client.query(
      `INSERT INTO slot_rentals (id, slot_id, brand_id, previous_rental_id, status, starts_at,
                                 ends_at, created_by)
       SELECT $1, slot_id, brand_id, id, 'DRAFT', ends_at, ends_at + interval '30 days', created_by
         FROM slot_rentals WHERE id = $2`,
      [unpaid, fx.rentals[0]],
    );
    expect(codeOf(await decommission())).toBe('MACHINE_BUSY');
    await client.query(`DELETE FROM slot_rentals WHERE id = $1`, [unpaid]);

    const session = await inventory('POST', '/refill-sessions', {
      payload: { slotId: fx.slots[0] },
    });
    expect(session.statusCode, session.body).toBe(201);
    expect(codeOf(await decommission())).toBe('MACHINE_BUSY');
    await purgeBottleEvents(client);
    await client.query(`DELETE FROM refill_sessions WHERE machine_id = $1`, [fx.machineId]);

    await client.query(
      `INSERT INTO machine_outages (machine_id, started_at, ended_at) VALUES ($1, $2, $3)`,
      [fx.machineId, ago(9 * DAY_MS), ago(7 * DAY_MS)],
    );
    expect(codeOf(await decommission())).toBe('MACHINE_BUSY');
    await client.query(`DELETE FROM machine_outages WHERE machine_id = $1`, [fx.machineId]);

    expect((await decommission()).statusCode).toBe(200);
  });

  it('test_FR_SLT_59_ongoing_outage_approved — máy hỏng hẳn: chốt lần ngừng, cộng ngày rồi mới chụp số ngày', async () => {
    const rental = await setRental(0, {});
    await goOffline(ago(50 * HOUR_MS));
    expect((await decommission()).statusCode).toBe(400); // chưa chọn duyệt hay từ chối
    const res = await decommission(fx.machineId, { approveOngoingOutage: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(await relocationOf(rental)).toMatchObject({ remainingDays: 103 });
    const outage = await client.query<{ status: string; ended_at: Date }>(
      `SELECT status, ended_at FROM machine_outages WHERE machine_id = $1`,
      [fx.machineId],
    );
    expect(outage.rows).toHaveLength(1);
    expect(outage.rows[0]).toMatchObject({ status: 'APPROVED' });

    // Từ lúc báo gỡ không tính ngừng bán nữa.
    await outages.syncOutages();
    expect(
      (await client.query(`SELECT 1 FROM machine_outages WHERE machine_id = $1`, [fx.machineId]))
        .rowCount,
    ).toBe(1);
  });

  it('test_FR_SLT_59_ongoing_outage_rejected — từ chối thì không cộng ngày, ghi chú là lý do', async () => {
    const rental = await setRental(0, {});
    await goOffline(ago(50 * HOUR_MS));
    const res = await decommission(fx.machineId, { approveOngoingOutage: false });
    expect(res.statusCode, res.body).toBe(200);
    expect(await relocationOf(rental)).toMatchObject({ remainingDays: 100 });
    const outage = await client.query(
      `SELECT status, decision_note FROM machine_outages WHERE machine_id = $1`,
      [fx.machineId],
    );
    expect(outage.rows).toEqual([{ status: 'REJECTED', decision_note: 'Hết hợp đồng địa điểm' }]);
  });

  it('test_FR_SLT_59_flag_only_with_ongoing_outage — không có lần ngừng đang dở thì không được gửi lựa chọn', async () => {
    expect((await decommission(fx.machineId, { approveOngoingOutage: true })).statusCode).toBe(400);
    expect((await decommission(fx.machineId, { note: ' ' })).statusCode).toBe(400);
  });

  it('test_FR_SLT_59_machine_never_sells_again — không về NORMAL, không cho thuê, gia hạn, lắp chai, báo gỡ lần nữa', async () => {
    await setRental(0, { status: 'EXPIRING', endsAt: inFuture(3 * DAY_MS) });
    await client.query(`UPDATE slot_rentals SET status = 'CLOSED' WHERE id = $1`, [fx.rentals[1]]);
    await client.query(
      `UPDATE machine_slots SET active_bottle_id = NULL, monthly_rent_price = 1000000 WHERE id = $1`,
      [fx.slots[1]],
    );
    await announce();

    const normal = await admin('PUT', `/machines/${fx.machineId}/mode`, {
      payload: { operatingMode: 'NORMAL' },
      headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
    });
    expect(codeOf(normal), normal.body).toBe('MACHINE_DECOMMISSIONED');
    expect(codeOf(await decommission())).toBe('MACHINE_DECOMMISSIONED');
    const install = await inventory('POST', '/refill-sessions', {
      payload: { slotId: fx.slots[0] },
    });
    expect(codeOf(install)).toBe('MACHINE_DECOMMISSIONED');
    expect((await inventory('GET', '/refill-worklist')).body).not.toContain(fx.rentals[0]);
    const request = await brandA('POST', '/refill-requests', {
      payload: { slotRentalId: fx.rentals[0], reason: 'LOW_STOCK' },
    });
    expect(codeOf(request), request.body).toBe('MACHINE_DECOMMISSIONED');
    const available = await brandA('GET', `/slots/available?machineId=${fx.machineId}`);
    expect(available.json<{ items: unknown[] }>().items).toEqual([]);
    // Vẫn tháo chai được.
    const removed = await inventory('DELETE', `/slots/${fx.slots[0]}/bottle`);
    expect(removed.statusCode, removed.body).toBe(200);

    await client.query('BEGIN');
    await expect(
      client.query(`UPDATE machines SET operating_mode = 'NORMAL' WHERE id = $1`, [fx.machineId]),
    ).rejects.toThrow('chk_machine_decommissioned_not_normal');
    await client.query('ROLLBACK');
  });

  it('test_FR_SLT_59_waits_for_concurrent_checkout — phiên thuê đang tạo thì báo gỡ chờ rồi từ chối', async () => {
    const other = await openRawClient();
    const id = randomUUID();
    renewals.push(id);
    try {
      await other.query('BEGIN');
      // Giống luồng tạo phiên: khóa dòng máy rồi thêm hóa đơn chưa trả tiền.
      await other.query(`SELECT id FROM machines WHERE id = $1 FOR KEY SHARE`, [fx.machineId]);
      const pending = decommission();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await other.query(
        `INSERT INTO slot_rentals (id, slot_id, brand_id, previous_rental_id, status, starts_at,
                                   ends_at, created_by)
         SELECT $1, slot_id, brand_id, id, 'DRAFT', ends_at, ends_at + interval '30 days', created_by
           FROM slot_rentals WHERE id = $2`,
        [id, fx.rentals[0]],
      );
      await other.query('COMMIT');
      expect(codeOf(await pending)).toBe('MACHINE_BUSY');
    } finally {
      await other.end();
    }
  });

  it('test_FR_SLT_59_super_admin_with_reauth — chỉ Super Admin, phải xác thực lại', async () => {
    const payload = { reason: 'MACHINE_REMOVED', note: 'x' };
    const byBrand = await brandA('POST', `/machines/${fx.machineId}/decommission`, { payload });
    expect(byBrand.statusCode).toBe(403);
    const noReauth = await admin('POST', `/machines/${fx.machineId}/decommission`, { payload });
    expect(codeOf(noReauth)).toBe('REAUTH_REQUIRED');
  });

  async function goOffline(at: Date) {
    await client.query(
      `INSERT INTO machine_status_histories
              (machine_id, from_connection_status, to_connection_status, source, occurred_at)
       VALUES ($1, 'ONLINE', 'OFFLINE', 'DEVICE', $2)`,
      [fx.machineId, at],
    );
    await client.query(`UPDATE machines SET status = 'OFFLINE' WHERE id = $1`, [fx.machineId]);
  }
});

describe('Trong lúc chờ chọn (FR-SLT-59)', () => {
  it('test_FR_SLT_59_pending_freezes_rental — không đổi trạng thái theo thời gian, không thanh lý, không phí mới', async () => {
    const expired = await setRental(0, {});
    const draft = await setRental(1, {
      status: 'DRAFT',
      startsAt: ago(40 * DAY_MS),
      endsAt: inFuture(340 * DAY_MS),
      paidAt: ago(29 * DAY_MS),
    });
    const grace = await setRental(2, {
      status: 'GRACE',
      startsAt: ago(370 * DAY_MS),
      endsAt: ago(DAY_MS),
      graceEndsAt: inFuture(6 * DAY_MS),
    });
    await announce();
    // Thời gian trôi qua mọi mốc của ba hóa đơn.
    await client.query(`UPDATE slot_rentals SET ends_at = $2 WHERE id = $1`, [
      expired,
      ago(DAY_MS),
    ]);
    await client.query(`UPDATE slot_rentals SET paid_at = $2 WHERE id = $1`, [
      draft,
      ago(60 * DAY_MS),
    ]);
    await client.query(`UPDATE slot_rentals SET ends_at = $2, grace_ends_at = $3 WHERE id = $1`, [
      grace,
      ago(9 * DAY_MS),
      ago(2 * DAY_MS),
    ]);
    await client.query(`UPDATE rental_relocations SET notified_at = $2 WHERE slot_rental_id = $1`, [
      grace,
      ago(8.5 * DAY_MS),
    ]);
    await client.query(`DELETE FROM rental_grace_fees WHERE slot_rental_id = $1`, [grace]);

    await jobs.scanExpiringRentals();
    await jobs.autoTransitionToGrace();
    await jobs.recordGraceFees();
    await jobs.autoTransitionToLiquidated();
    await jobs.autoActivateStockingOverdue();
    expect((await rentalRow(expired)).status).toBe('ACTIVE');
    expect((await rentalRow(draft)).status).toBe('DRAFT');
    expect((await rentalRow(grace)).status).toBe('GRACE');
    // Chỉ khoảng bắt đầu trước lúc báo gỡ (nửa ngày sau khi hết hạn).
    const fees = await client.query(`SELECT 1 FROM rental_grace_fees WHERE slot_rental_id = $1`, [
      grace,
    ]);
    expect(fees.rowCount).toBe(1);

    const liquidate = await admin('POST', `/slot-rentals/${grace}/liquidate`, {
      headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
    });
    expect(codeOf(liquidate)).toBe('RENTAL_NOT_ACTIVE');
  });

  it('test_FR_EXP_26_return_waits_for_choice — hóa đơn báo không gia hạn chưa chọn thì chưa lập phiếu trả hàng', async () => {
    const id = await setRental(0, {});
    await client.query(
      `UPDATE slot_rentals SET non_renewal_requested_at = now(), non_renewal_requested_by = $2,
                               return_method = 'WAREHOUSE_PICKUP' WHERE id = $1`,
      [id, fx.superAdminId],
    );
    await announce();
    const create = () =>
      inventory('POST', '/bottle-returns', {
        payload: { slotRentalId: id, bottles: [{ bottleId: fx.bottles[0] }] },
      });
    expect(codeOf(await create())).toBe('RENTAL_NOT_ACTIVE');
    expect((await rentalRow(id)).status).toBe('ACTIVE');
  });

  it('test_FR_BND_11_response_deadline_paused — bị giữ thì không tự hoàn tiền; gỡ ra dời hạn đúng thời gian bị giữ', async () => {
    const id = await setRental(0, {});
    await announce();
    const { id: relocationId } = await relocationOf(id);
    await client.query(
      `UPDATE rental_relocations SET notified_at = $2, respond_by = $3 WHERE id = $1`,
      [relocationId, ago(10 * DAY_MS), ago(3 * DAY_MS)],
    );
    await client.query(`UPDATE brands SET status = 'SUSPENDED', suspended_at = $2 WHERE id = $1`, [
      fx.brandA,
      ago(5 * DAY_MS),
    ]);
    expect(await relocations.refundOverdueChoices()).toBe(0);
    const release = await admin('PUT', `/brands/${fx.brandA}/status`, {
      payload: { status: 'ACTIVE' },
      headers: { 'x-reauth-token': await reauth(app, adminToken, TEST_PASSWORD) },
    });
    expect(release.statusCode, release.body).toBe(200);
    const left = new Date((await relocationOf(id)).respondBy).getTime() - Date.now();
    expect(Math.round(left / HOUR_MS)).toBe(48); // -3 ngày + 5 ngày bị giữ
    await relocations.refundOverdueChoices();
    expect((await relocationOf(id)).status).toBe('PENDING');
  });
});

describe('FR-SLT-60 — chuyển slot', () => {
  it('test_FR_SLT_60_candidates — chỉ slot trống, cùng giá, ở máy khác đang hoạt động; không lộ thương hiệu', async () => {
    const id = await setRental(0, {});
    await announce();
    const detail = await relocationOf(id);
    const mine = detail.candidateSlots.map((s) => s.slotId);
    expect(mine).toEqual(expect.arrayContaining([...slots2.slice(0, 3), slot3]));
    expect(mine).not.toContain(slots2[3]);
    expect(JSON.stringify(detail.candidateSlots)).not.toContain(fx.brandB);

    await client.query(`UPDATE machines SET operating_mode = 'MAINTENANCE' WHERE id = $1`, [
      machine3,
    ]);
    expect((await relocationOf(id)).candidateSlots.map((s) => s.slotId)).not.toContain(slot3);
    for (const [slot, code] of [
      [slot3, 'SLOT_SWAP_NOT_ALLOWED'],
      [slots2[3]!, 'SLOT_SWAP_NOT_ALLOWED'],
      [fx.slots[1]!, 'SLOT_SWAP_NOT_ALLOWED'],
    ] as const) {
      expect(codeOf(await relocateTo(brandA, detail.id, slot))).toBe(code);
    }
  });

  it('test_FR_SLT_60_started_rental_resumes_on_install — kỳ thuê chạy tiếp lúc lắp chai, hóa đơn gia hạn dời theo', async () => {
    const endsAt = inFuture(100 * DAY_MS);
    const id = await setRental(0, { endsAt });
    const renewal = await insertRenewal(0, endsAt);
    const orderCount = async () =>
      (
        await client.query(`SELECT 1 FROM orders WHERE slot_rental_id = $1 AND slot_id = $2`, [
          id,
          fx.slots[0],
        ])
      ).rowCount;
    const ordersBefore = await orderCount();
    await announce();
    const relocation = await relocationOf(id);
    expect(Number(relocation.remainingValue)).toBe(
      Math.round((13_200_000 * 100) / 365) + 2_000_000,
    );

    const moved = await relocateTo(brandA, relocation.id, slots2[0]!);
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json()).toMatchObject({ status: 'RELOCATED', resumedAt: null });
    const waiting = await rentalRow(id);
    expect(waiting).toMatchObject({ slot_id: slots2[0], status: 'ACTIVE' });
    expect(Math.round((waiting.ends_at.getTime() - Date.now()) / DAY_MS)).toBe(130);
    const waitingRenewal = await rentalRow(renewal);
    expect(waitingRenewal.slot_id).toBe(slots2[0]);
    expect(waitingRenewal.starts_at.getTime()).toBe(waiting.ends_at.getTime());
    // Chuyển slot không tính là lượt đổi slot.
    const swap = await client.query(`SELECT swapped_from_slot_id FROM slot_rentals WHERE id = $1`, [
      id,
    ]);
    expect(swap.rows[0]).toEqual({ swapped_from_slot_id: null });
    expect(await orderCount()).toBe(ordersBefore);

    await installAt(slots2[0]!, 0, id);
    const resumed = await rentalRow(id);
    expect(resumed.status).toBe('ACTIVE');
    expect(Math.round((resumed.ends_at.getTime() - Date.now()) / HOUR_MS)).toBe(100 * 24);
    const resumedRenewal = await rentalRow(renewal);
    expect(resumedRenewal.starts_at.getTime()).toBe(resumed.ends_at.getTime());
    expect(resumedRenewal.ends_at.getTime() - resumedRenewal.starts_at.getTime()).toBe(30 * DAY_MS);
    expect((await relocationOf(id)).resumedAt).not.toBeNull();
  });

  it('test_FR_SLT_60_resumes_after_stocking_window — quá hạn chờ chưa lắp thì job chạy tiếp; chưa quá thì chưa', async () => {
    const id = await setRental(0, { endsAt: inFuture(5 * DAY_MS), status: 'EXPIRING' });
    const renewal = await insertRenewal(0, inFuture(5 * DAY_MS));
    await announce();
    const relocation = await relocationOf(id);
    expect((await relocateTo(brandA, relocation.id, slots2[0]!)).statusCode).toBe(200);
    await jobs.scanExpiringRentals();
    expect((await rentalRow(id)).status).toBe('ACTIVE');
    expect(await relocations.resumeOverdueRentals()).toBe(0);

    // Job chạy muộn 5 ngày: hạn mới lùi ra sau kỳ tạm, hóa đơn gia hạn vẫn nối đúng.
    await client.query(
      `UPDATE rental_relocations SET notified_at = $2, respond_by = $3, decided_at = $3 WHERE id = $1`,
      [relocation.id, ago(40 * DAY_MS), ago(35 * DAY_MS)],
    );
    await client.query(`UPDATE slot_rentals SET ends_at = now() WHERE id = $1`, [id]);
    await client.query(
      `UPDATE slot_rentals SET starts_at = now(), ends_at = now() + interval '30 days' WHERE id = $1`,
      [renewal],
    );
    // Đã tới hạn tạm nhưng còn chờ chạy tiếp: không vào ân hạn, không gia hạn nối tiếp.
    await jobs.autoTransitionToGrace();
    expect((await rentalRow(id)).status).toBe('ACTIVE');

    expect(await relocations.resumeOverdueRentals()).toBe(1);
    const row = await rentalRow(id);
    expect(row.status).toBe('EXPIRING');
    expect(Math.round((row.ends_at.getTime() - Date.now()) / HOUR_MS)).toBe(5 * 24);
    expect((await rentalRow(renewal)).starts_at.getTime()).toBe(row.ends_at.getTime());
  });

  it('test_FR_SLT_60_draft_rental — hóa đơn chưa bắt đầu giữ DRAFT, hạn chờ lắp chai tính lại từ lúc chọn', async () => {
    const id = await setRental(1, {
      status: 'DRAFT',
      startsAt: ago(29 * DAY_MS),
      endsAt: inFuture(365 * DAY_MS),
      paidAt: ago(29 * DAY_MS),
    });
    await announce();
    const relocation = await relocationOf(id);
    expect((await relocateTo(brandA, relocation.id, slots2[1]!)).statusCode).toBe(200);
    expect(await rentalRow(id)).toMatchObject({ status: 'DRAFT', slot_id: slots2[1] });

    await client.query(`UPDATE slot_rentals SET paid_at = $2 WHERE id = $1`, [
      id,
      ago(45 * DAY_MS),
    ]);
    await jobs.autoActivateStockingOverdue();
    expect((await rentalRow(id)).status).toBe('DRAFT');

    await client.query(
      `UPDATE rental_relocations SET notified_at = $2, respond_by = $3, decided_at = $3 WHERE id = $1`,
      [relocation.id, ago(40 * DAY_MS), ago(31 * DAY_MS)],
    );
    await jobs.autoActivateStockingOverdue();
    expect((await rentalRow(id)).status).toBe('ACTIVE');
    expect((await relocationOf(id)).resumedAt).not.toBeNull();
  });

  it('test_FR_SLT_60_second_removal_reuses_days — máy mới cũng bị gỡ trước khi chạy tiếp thì giữ số ngày đã chụp', async () => {
    const id = await setRental(0, {});
    await announce();
    const first = await relocationOf(id);
    expect((await relocateTo(brandA, first.id, slots2[0]!)).statusCode).toBe(200);
    await announce(machine2);
    const second = await relocationOf(id);
    expect(second.id).not.toBe(first.id);
    expect(second).toMatchObject({ status: 'PENDING', remainingDays: 100 });
    expect(second.remainingValue).toBe(first.remainingValue);

    expect((await relocateTo(brandA, second.id, slot3)).statusCode).toBe(200);
    expect((await rentalRow(id)).slot_id).toBe(slot3);
    const superseded = await client.query<{ superseded: boolean; resumed: boolean }>(
      `SELECT superseded_at IS NOT NULL AS superseded, resumed_at IS NOT NULL AS resumed
         FROM rental_relocations WHERE id = $1`,
      [first.id],
    );
    expect(superseded.rows[0]).toEqual({ superseded: true, resumed: false });
  });

  it('test_FR_SLT_60_second_removal_after_resume — chạy tiếp rồi mới bị gỡ thì tính lại theo hạn mới', async () => {
    const id = await setRental(0, {});
    await announce();
    const first = await relocationOf(id);
    expect((await relocateTo(brandA, first.id, slots2[0]!)).statusCode).toBe(200);
    await installAt(slots2[0]!, 0, id);
    await client.query(`UPDATE slot_rentals SET ends_at = $2 WHERE id = $1`, [
      id,
      inFuture(60 * DAY_MS),
    ]);
    await announce(machine2);
    const second = await relocationOf(id);
    expect(second.remainingDays).toBe(60);
    expect(Number(second.remainingValue)).toBe(Math.round((13_200_000 * 60) / 365));
  });

  it('test_FR_SLT_60_outage_before_move_not_counted — lần ngừng của máy mới trước khi chuyển tới không được bù', async () => {
    const id = await setRental(0, {});
    const addOutage = (from: Date, to: Date) =>
      client.query<{ id: string }>(
        `INSERT INTO machine_outages (machine_id, started_at, ended_at) VALUES ($1, $2, $3)
         RETURNING id`,
        [machine2, from, to],
      );
    const before = (await addOutage(ago(50 * DAY_MS), ago(45 * DAY_MS))).rows[0]!.id;
    await announce();
    const relocation = await relocationOf(id);
    expect((await relocateTo(brandA, relocation.id, slots2[0]!)).statusCode).toBe(200);
    const rentalsOf = async (outageId: string) =>
      (await admin('GET', `/machine-outages/${outageId}`)).json<{ rentals: unknown[] }>().rentals;
    expect(await rentalsOf(before)).toEqual([]); // đang chờ chạy tiếp

    await client.query(
      `UPDATE rental_relocations
          SET notified_at = $2, respond_by = $3, decided_at = $3, resumed_at = $3 WHERE id = $1`,
      [relocation.id, ago(30 * DAY_MS), ago(20 * DAY_MS)],
    );
    expect(await rentalsOf(before)).toEqual([]);
    const after = (await addOutage(ago(10 * DAY_MS), ago(8 * DAY_MS))).rows[0]!.id;
    expect(await rentalsOf(after)).toHaveLength(1);
  });

  it('test_FR_SLT_60_grace_cannot_relocate — đang ân hạn chỉ được hoàn tiền', async () => {
    const id = await setRental(0, {
      status: 'GRACE',
      startsAt: ago(370 * DAY_MS),
      endsAt: ago(DAY_MS),
      graceEndsAt: inFuture(6 * DAY_MS),
    });
    await announce();
    const relocation = await relocationOf(id);
    expect(relocation.candidateSlots).toEqual([]);
    expect(codeOf(await relocateTo(brandA, relocation.id, slots2[0]!))).toBe(
      'SLOT_SWAP_NOT_ALLOWED',
    );
  });

  it('test_FR_SLT_60_two_brands_one_slot — hai thương hiệu chọn cùng slot: một bên thắng, bên kia SLOT_OCCUPIED', async () => {
    const a = await setRental(0, {});
    const b = await setRental(2, {});
    await announce();
    const [ra, rb] = [await relocationOf(a), await relocationOf(b)];
    const results = await Promise.all([
      relocateTo(brandA, ra.id, slots2[0]!),
      relocateTo(brandB, rb.id, slots2[0]!),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(codeOf(results.find((r) => r.statusCode === 409)!)).toBe('SLOT_OCCUPIED');
    const loser = results[0]!.statusCode === 409 ? a : b;
    expect(await relocationOf(loser)).toMatchObject({ status: 'PENDING' });
    expect((await relocationOf(loser)).candidateSlots.map((s) => s.slotId)).not.toContain(
      slots2[0],
    );
  });

  it('test_FR_SLT_60_data_scope_follows_move — chỉ thấy dữ liệu slot mới từ lúc chuyển, slot cũ tới lúc chuyển', async () => {
    const id = await setRental(0, {});
    await announce();
    const relocation = await relocationOf(id);
    expect((await relocateTo(brandA, relocation.id, slots2[0]!)).statusCode).toBe(200);
    const decidedAt = ago(5 * DAY_MS);
    await client.query(
      `UPDATE rental_relocations SET notified_at = $2, respond_by = $3, decided_at = $3 WHERE id = $1`,
      [relocation.id, ago(8 * DAY_MS), decidedAt],
    );
    const db = new Kysely<DB>({
      dialect: new PostgresDialect({
        pool: new pg.Pool({ connectionString: resolveTestDatabaseUrl(), max: 1 }),
      }),
    });
    const visible = async (slotId: string, at: Date) => {
      const { rows } = await sql<{ ok: boolean }>`
        select ${brandScopedBySlotAndTime({ kind: 'BRAND', brandId: fx.brandA }, 'x.slot_id', 'x.at')} as ok
          from (select ${slotId}::uuid as slot_id, ${at}::timestamptz as at) x`.execute(db);
      return rows[0]!.ok;
    };
    try {
      expect(await visible(slots2[0]!, ago(20 * DAY_MS))).toBe(false);
      expect(await visible(slots2[0]!, ago(DAY_MS))).toBe(true);
      expect(await visible(fx.slots[0]!, ago(20 * DAY_MS))).toBe(true);
      expect(await visible(fx.slots[0]!, ago(DAY_MS))).toBe(false);
    } finally {
      await db.destroy();
    }
  });
});

describe('FR-SLT-60 — hoàn tiền và quá hạn', () => {
  it('test_FR_SLT_60_refund_terminates_chain — kết thúc cả hóa đơn gia hạn đã trả, chờ hoàn đủ số đã chụp', async () => {
    const endsAt = inFuture(100 * DAY_MS);
    const id = await setRental(0, { endsAt });
    const renewal = await insertRenewal(0, endsAt);
    await announce();
    const relocation = await relocationOf(id);
    const missing = await chooseRefund(brandA, relocation.id, { returnMethod: 'SHIP_TO_BRAND' });
    expect(missing.statusCode).toBe(400);
    const res = await chooseRefund(brandA, relocation.id, {
      returnMethod: 'SHIP_TO_BRAND',
      shippingAddress: '12 Nguyễn Huệ, TP.HCM',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'REFUND_PENDING',
      remainingValue: relocation.remainingValue,
      shippingAddress: '12 Nguyễn Huệ, TP.HCM',
    });
    for (const rental of [id, renewal]) {
      const row = await rentalRow(rental);
      expect(row.status).toBe('TERMINATED');
      expect(row.terminated_reason).toContain('gỡ máy');
    }
    // Trả lời lại sau khi đã quyết.
    expect(codeOf(await chooseRefund(brandA, relocation.id))).toBe('RELOCATION_ALREADY_DECIDED');
    expect(codeOf(await relocateTo(brandA, relocation.id, slots2[0]!))).toBe(
      'RELOCATION_ALREADY_DECIDED',
    );
  });

  it('test_FR_SLT_60_zero_value_is_refunded_now — giá trị 0 chuyển thẳng REFUNDED, người thực hiện là người báo gỡ', async () => {
    const id = await setRental(0, {
      status: 'GRACE',
      startsAt: ago(370 * DAY_MS),
      endsAt: ago(DAY_MS),
      graceEndsAt: inFuture(6 * DAY_MS),
    });
    await announce();
    const relocation = await relocationOf(id);
    const res = await chooseRefund(brandA, relocation.id);
    expect(res.json()).toMatchObject({ status: 'REFUNDED', refundReference: 'NET_ZERO' });
    const row = await client.query(`SELECT refunded_by FROM rental_relocations WHERE id = $1`, [
      relocation.id,
    ]);
    expect(row.rows[0]).toEqual({ refunded_by: fx.superAdminId });
  });

  it('test_FR_SLT_60_auto_refund_when_overdue — quá hạn thì tự hoàn tiền, nhận tại kho; chọn sau đó bị từ chối', async () => {
    const id = await setRental(0, {});
    await announce();
    const relocation = await relocationOf(id);
    expect(await relocations.refundOverdueChoices()).toBe(0);
    await client.query(
      `UPDATE rental_relocations SET notified_at = $2, respond_by = $3 WHERE id = $1`,
      [relocation.id, ago(8 * DAY_MS), ago(1000)],
    );
    // Quá hạn nhưng job chưa chạy cũng không chọn được nữa.
    expect(codeOf(await chooseRefund(brandA, relocation.id))).toBe('RELOCATION_ALREADY_DECIDED');
    expect(await relocations.refundOverdueChoices()).toBe(1);
    expect(await relocationOf(id)).toMatchObject({
      status: 'REFUND_PENDING',
      returnMethod: 'WAREHOUSE_PICKUP',
      autoDecided: true,
    });
    expect((await rentalRow(id)).status).toBe('TERMINATED');
  });

  it('test_FR_SLT_60_choice_races_job — chọn đúng lúc job chạy: chỉ một bên thắng', async () => {
    const id = await setRental(0, {});
    await announce();
    const relocation = await relocationOf(id);
    await client.query(
      `UPDATE rental_relocations SET notified_at = $2, respond_by = $3 WHERE id = $1`,
      [relocation.id, ago(7 * DAY_MS), inFuture(250)],
    );
    const results = await Promise.all([
      relocateTo(brandA, relocation.id, slots2[0]!),
      new Promise((resolve) => setTimeout(resolve, 260)).then(() =>
        relocations.refundOverdueChoices(),
      ),
    ]);
    const after = await relocationOf(id);
    const row = await rentalRow(id);
    if (results[0].statusCode === 200) {
      expect([after.status, row.status, row.slot_id]).toEqual(['RELOCATED', 'ACTIVE', slots2[0]]);
      expect(results[1]).toBe(0);
    } else {
      expect([after.status, row.status]).toEqual(['REFUND_PENDING', 'TERMINATED']);
      expect(results[1]).toBe(1);
    }
  });

  it('test_FR_SLT_60_brand_isolation — B không xem, không chọn được của A; tài khoản nền tảng không chọn thay', async () => {
    const id = await setRental(0, {});
    await announce();
    const relocation = await relocationOf(id);
    expect((await brandB('GET', `/rental-relocations/${relocation.id}`)).statusCode).toBe(403);
    expect((await chooseRefund(brandB, relocation.id)).statusCode).toBe(403);
    expect((await chooseRefund(admin, relocation.id)).statusCode).toBe(403);
    expect((await inventory('GET', '/rental-relocations')).statusCode).toBe(403);
    const mine = await brandB('GET', '/rental-relocations');
    const items = mine.json<{ items: Relocation[] }>().items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.brandId === fx.brandB)).toBe(true);
    expect((await relocationOf(id)).status).toBe('PENDING');
  });
});

describe('FR-SLT-61 — ghi nhận hoàn tiền và trả hàng', () => {
  it('test_FR_SLT_61_refund_conditions — cần xác minh, có tài khoản, không bị giữ; chỉ hoàn một lần', async () => {
    const id = await setRental(0, {});
    await announce();
    const relocation = await relocationOf(id);
    expect(codeOf(await refund(relocation.id))).toBe('RENTAL_NOT_ACTIVE');
    expect((await chooseRefund(brandA, relocation.id)).statusCode).toBe(200);
    expect(codeOf(await refund(relocation.id))).toBe('BRAND_NOT_VERIFIED');

    await verifyBrandA();
    await client.query(
      `UPDATE brands SET status = 'SUSPENDED', suspended_at = now() WHERE id = $1`,
      [fx.brandA],
    );
    expect(codeOf(await refund(relocation.id))).toBe('BRAND_SUSPENDED');
    await client.query(`UPDATE brands SET status = 'ACTIVE', suspended_at = NULL WHERE id = $1`, [
      fx.brandA,
    ]);

    const codes = (await Promise.all([refund(relocation.id), refund(relocation.id)]))
      .map((r) => r.statusCode)
      .sort();
    expect(codes).toEqual([200, 409]);
    expect(await relocationOf(id)).toMatchObject({
      status: 'REFUNDED',
      refundReference: 'FT-REFUND',
    });
    expect(codeOf(await refund(relocation.id))).toBe('RELOCATION_ALREADY_DECIDED');
    const byBrand = await brandA('POST', `/rental-relocations/${relocation.id}/refund`, {
      payload: { refundReference: 'x' },
    });
    expect(byBrand.statusCode).toBe(403);
  });

  it('test_FR_EXP_26_return_after_refund — lập phiếu trả hàng theo lựa chọn, hóa đơn giữ TERMINATED', async () => {
    const id = await setRental(0, {});
    await announce();
    const relocation = await relocationOf(id);
    expect(
      (
        await chooseRefund(brandA, relocation.id, {
          returnMethod: 'SHIP_TO_BRAND',
          shippingAddress: '12 Nguyễn Huệ, TP.HCM',
        })
      ).statusCode,
    ).toBe(200);
    const res = await inventory('POST', '/bottle-returns', {
      payload: { slotRentalId: id, bottles: [{ bottleId: fx.bottles[0] }] },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      returnMethod: 'SHIP_TO_BRAND',
      shippingAddress: '12 Nguyễn Huệ, TP.HCM',
    });
    expect((await rentalRow(id)).status).toBe('TERMINATED');
  });
});
