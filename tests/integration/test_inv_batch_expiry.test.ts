/**
 * Báo lô sắp hết hạn trên PostgreSQL thật (FR-INV-20, ADR-0038 mục 7):
 *   - lô hết hạn trong BATCH_EXPIRY_WARN_DAYS ngày tới, còn chai dùng được → thông báo cho Inventory Staff
 *     và Brand Admin của lô, kèm số chai và nơi đang lắp;
 *   - mỗi lô một lần, kể cả khi job chạy song song;
 *   - dùng thông báo, không sinh cảnh báo.
 */

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BatchExpiryService } from '../../apps/api/src/modules/inv/index.js';
import { CLOCK, type Clock } from '../../apps/api/src/shared/clock.js';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';
import { createTestApp } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WARN_MS = SPEC_CONSTRAINTS.BATCH_EXPIRY_WARN_DAYS * DAY_MS;
/** Mốc cố định cho đồng hồ của app — biên 30 ngày so đúng tới mili giây. */
const NOW = new Date('2026-12-06T03:00:00.000Z');

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let inventoryStaff: PlatformStaff;
let service: BatchExpiryService;
let batchA: string;
let batchB: string;
let brandAdminA: string;
let brandAdminB: string;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  service = app.get(BatchExpiryService);
  vi.spyOn(app.get<Clock>(CLOCK), 'now').mockImplementation(() => new Date(NOW));

  const batches = await client.query<{ id: string; brand_id: string }>(
    `SELECT id, brand_id FROM inventory_batches WHERE brand_id = ANY($1::uuid[])`,
    [[fx.brandA, fx.brandB]],
  );
  batchA = batches.rows.find((b) => b.brand_id === fx.brandA)!.id;
  batchB = batches.rows.find((b) => b.brand_id === fx.brandB)!.id;
  const admins = await client.query<{ id: string; email: string }>(
    `SELECT id, email FROM users WHERE email = ANY($1::text[])`,
    [[fx.brandAdminAEmail, fx.brandAdminBEmail]],
  );
  brandAdminA = admins.rows.find((u) => u.email === fx.brandAdminAEmail)!.id;
  brandAdminB = admins.rows.find((u) => u.email === fx.brandAdminBEmail)!.id;
}, 60_000);

afterEach(async () => {
  await client.query(
    `UPDATE inventory_batches SET expires_at = $2::timestamptz + interval '18 months'
      WHERE id = ANY($1::uuid[])`,
    [[batchA, batchB], NOW],
  );
  await client.query(
    `UPDATE bottles SET status = 'INSTALLED' WHERE batch_id = ANY($1::uuid[]) AND status <> 'INSTALLED'`,
    [[batchA, batchB]],
  );
  await purgeBottleEvents(client);
  await client.query(`DELETE FROM bottles WHERE identifier LIKE $1`, [`EXP-${fx.runId}-%`]);
  await client.query(
    `DELETE FROM notifications WHERE type = 'BATCH_EXPIRING' AND reference_id = ANY($1::text[])`,
    [[batchA, batchB]],
  );
});

afterAll(async () => {
  vi.restoreAllMocks();
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await app.close();
  await client.end();
});

async function expireIn(batchId: string, ms: number): Promise<void> {
  await client.query(`UPDATE inventory_batches SET expires_at = $2 WHERE id = $1`, [
    batchId,
    new Date(NOW.getTime() + ms),
  ]);
}

async function notifications(batchId: string) {
  const { rows } = await client.query<{
    recipient: string;
    brand_id: string | null;
    channel: string;
    subject: string;
    content: string;
  }>(
    `SELECT recipient_user_id AS recipient, brand_id, channel, subject, content FROM notifications
      WHERE type = 'BATCH_EXPIRING' AND reference_id = $1`,
    [batchId],
  );
  return rows;
}

describe('Lô sắp hết hạn (FR-INV-20, ADR-0038 mục 7)', () => {
  it('test_FR_INV_20_batch_expiry_alert — còn dưới 30 ngày: báo kho và Brand Admin của lô, kèm số chai và nơi lắp', async () => {
    await expireIn(batchA, WARN_MS - 1);
    await client.query(
      `INSERT INTO bottles (brand_id, batch_id, fragrance_product_id, identifier, status,
                            initial_volume_ml, current_estimated_ml)
       SELECT brand_id, id, fragrance_product_id, $2, 'IN_STOCK', 50, 50
         FROM inventory_batches WHERE id = $1`,
      [batchA, `EXP-${fx.runId}-1`],
    );

    await service.notifyExpiringBatches();

    const rows = await notifications(batchA);
    expect(rows.map((r) => r.recipient).sort()).toEqual(
      [brandAdminA, inventoryStaff.userId].sort(),
    );
    expect(rows.every((r) => r.channel === 'IN_APP' && r.brand_id === fx.brandA)).toBe(true);
    const content = rows[0]!.content;
    expect(content).toContain('1 chai trong kho');
    expect(content).toContain(fx.machineDisplayName);
    expect(rows.some((r) => r.recipient === brandAdminB)).toBe(false);

    // Thông báo, không phải cảnh báo: lô trong kho không thuộc máy nào.
    const { rows: alerts } = await client.query(
      `SELECT 1 FROM alerts WHERE machine_id = $1 AND type ILIKE '%EXPIR%'`,
      [fx.machineId],
    );
    expect(alerts).toHaveLength(0);
  });

  it('test_FR_INV_20_outside_window — còn đúng 30 ngày hoặc đã quá hạn thì không báo', async () => {
    await expireIn(batchA, WARN_MS);
    await expireIn(batchB, -DAY_MS);
    await service.notifyExpiringBatches();
    expect(await notifications(batchA)).toHaveLength(0);
    expect(await notifications(batchB)).toHaveLength(0);
  });

  it('test_FR_INV_20_notify_once — chạy lại hoặc chạy song song chỉ báo mỗi lô một lần', async () => {
    await expireIn(batchA, 5 * DAY_MS);
    await Promise.all([service.notifyExpiringBatches(), service.notifyExpiringBatches()]);
    const first = await notifications(batchA);
    expect(first).toHaveLength(2);

    await service.notifyExpiringBatches();
    expect(await notifications(batchA)).toHaveLength(2);
  });

  it('test_FR_INV_20_no_usable_bottles — lô không còn chai dùng được thì không báo', async () => {
    await expireIn(batchB, 5 * DAY_MS);
    await client.query(`UPDATE bottles SET status = 'EMPTY' WHERE batch_id = $1`, [batchB]);
    await service.notifyExpiringBatches();
    expect(await notifications(batchB)).toHaveLength(0);
  });
});
