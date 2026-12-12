import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let db: pg.Client;
let fx: IsolationFixture;
let admin: ReturnType<typeof asUser>;
let ops: ReturnType<typeof asUser>;
let staff: Awaited<ReturnType<typeof seedPlatformStaff>>;
const addedLocations: string[] = [];
beforeAll(async () => {
  db = await openRawClient();
  fx = await seedIsolationFixture(db);
  staff = await seedPlatformStaff(db, fx, 'OPERATIONS_STAFF', ['machine.view', 'machine.operate']);
  app = await createTestApp();
  admin = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  ops = asUser(app, (await login(app, staff.email, TEST_PASSWORD)).accessToken);
}, 60_000);
afterAll(async () => {
  await db.query('UPDATE machines SET location_id=$2 WHERE id=$1', [fx.machineId, fx.locationId]);
  await cleanupIsolationFixture(db, fx);
  await staff.cleanup();
  for (const id of addedLocations) await db.query('DELETE FROM locations WHERE id=$1', [id]);
  await app.close();
  await db.end();
});
describe('Cập nhật địa điểm của cùng máy (FR-MCH-03)', () => {
  it('tạo địa điểm, chuyển máy, giữ serial/slot và địa điểm cũ; cho chọn lại địa điểm có sẵn', async () => {
    const before = (await admin('GET', `/machines/${fx.machineId}`)).json();
    const slotsBefore = (await admin('GET', `/machines/${fx.machineId}/slots`)).json();
    const oldAddress = (await admin('GET', `/locations/${fx.locationId}`)).json();
    const create = await admin('POST', '/locations', {
      payload: {
        code: `MOVE-${fx.runId}`,
        name: 'Địa điểm mới',
        address: '123 Nguyễn Trãi, TP.HCM',
        latitude: 10.77,
        longitude: 106.69,
      },
    });
    expect(create.statusCode, create.body).toBe(201);
    const locationId = create.json().id;
    addedLocations.push(locationId);
    const move = await admin('PUT', `/machines/${fx.machineId}`, { payload: { locationId } });
    expect(move.statusCode, move.body).toBe(200);
    expect(move.json()).toMatchObject({
      id: fx.machineId,
      serialNumber: fx.machineSerial,
      displayName: before.displayName,
      locationId,
    });
    expect((await admin('GET', `/machines/${fx.machineId}/slots`)).json()).toEqual(slotsBefore);
    expect((await admin('GET', `/locations/${fx.locationId}`)).json()).toEqual(oldAddress);
    const back = await admin('PUT', `/machines/${fx.machineId}`, {
      payload: { locationId: fx.locationId },
    });
    expect(back.statusCode, back.body).toBe(200);
    expect(back.json().locationId).toBe(fx.locationId);
  });
  it('không gán địa điểm INACTIVE và không cho nhân viên chỉ có quyền vận hành sửa địa điểm', async () => {
    const create = await admin('POST', '/locations', {
      payload: { code: `OFF-${fx.runId}`, name: 'Địa điểm ngừng dùng' },
    });
    expect(create.statusCode, create.body).toBe(201);
    const locationId = create.json().id;
    addedLocations.push(locationId);
    await db.query("UPDATE locations SET status='INACTIVE' WHERE id=$1", [locationId]);
    const invalid = await admin('PUT', `/machines/${fx.machineId}`, { payload: { locationId } });
    expect(invalid.statusCode, invalid.body).toBe(400);
    expect(
      (await ops('PUT', `/machines/${fx.machineId}`, { payload: { locationId: fx.locationId } }))
        .statusCode,
    ).toBe(403);
    expect((await admin('GET', `/machines/${fx.machineId}`)).json().locationId).toBe(fx.locationId);
  });
});
