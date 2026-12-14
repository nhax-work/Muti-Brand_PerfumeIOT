/**
 * Phiếu chiết trên PostgreSQL thật (ADR-0061):
 *   - Kho nền tảng không còn quyền tạo phiếu chiết (POST /decant-sessions trả 403 FORBIDDEN_SCOPE);
 *   - Brand Admin và Inventory Staff vẫn xem được danh sách phiếu chiết lịch sử theo phạm vi quyền;
 *   - Luồng brand tự chiết và dán tem được kiểm tra chi tiết trong test_inv_brand_decant.test.ts.
 */

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login, reauth, TEST_MEDIA_DIR } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let inventoryStaff: PlatformStaff;
let staffToken: string;
let staff: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  staffToken = (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken;
  staff = asUser(app, staffToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

afterAll(async () => {
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await app.close();
  await client.end();
  await rm(join(TEST_MEDIA_DIR, 'decants'), { recursive: true, force: true });
});

describe('Phiếu chiết (ADR-0061 — khóa tạo phiếu chiết ở kho)', () => {
  it('Inventory Staff gọi POST /decant-sessions bị từ chối với 403 FORBIDDEN_SCOPE', async () => {
    const token = await reauth(app, staffToken, TEST_PASSWORD);
    const res = await staff('POST', '/decant-sessions', {
      headers: { 'x-reauth-token': token },
      payload: {
        batchId: fx.products[0],
        originalCount: 1,
        outputVolumesMl: [100],
        photoUrls: ['/media/decants/test.png'],
      },
    });
    expect(res.statusCode, res.body).toBe(403);
    expect(res.json()).toMatchObject({
      code: 'FORBIDDEN_SCOPE',
      details: { messageKey: 'inv.decantDisabledForInventory' },
    });
  });

  it('Brand Admin và Inventory Staff xem được danh sách GET /decant-sessions', async () => {
    const staffList = await staff('GET', '/decant-sessions');
    expect(staffList.statusCode, staffList.body).toBe(200);
    expect(Array.isArray(staffList.json<{ items: unknown[] }>().items)).toBe(true);

    const brandList = await brandA('GET', '/decant-sessions');
    expect(brandList.statusCode, brandList.body).toBe(200);
    expect(Array.isArray(brandList.json<{ items: unknown[] }>().items)).toBe(true);
  });
});
