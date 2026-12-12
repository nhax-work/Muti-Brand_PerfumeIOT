import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  IotService,
  type DeviceConfiguration,
} from '../../apps/api/src/modules/iot/iot.service.js';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { kioskFlow, useTestSigningKey } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  releaseOpenOrders,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let db: pg.Client;
let fx: IsolationFixture;
let token: string;
let brandToken: string;
let user: ReturnType<typeof asUser>;
let flow: ReturnType<typeof kioskFlow>;

beforeAll(async () => {
  db = await openRawClient();
  fx = await seedIsolationFixture(db);
  const seeded = await db.query('SELECT actuator_run_ms FROM machine_slots WHERE machine_id=$1', [
    fx.machineId,
  ]);
  expect(seeded.rows).toHaveLength(5);
  expect(seeded.rows.every((row) => row.actuator_run_ms === null)).toBe(true);
  useTestSigningKey();
  app = await createTestApp();
  token = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  brandToken = (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken;
  user = asUser(app, token);
  flow = kioskFlow(app, db, fx);
}, 60000);
beforeEach(async () => {
  await db.query(
    'DELETE FROM dispense_results WHERE command_id IN (SELECT id FROM dispense_commands WHERE machine_id=$1)',
    [fx.machineId],
  );
  await db.query('DELETE FROM dispense_commands WHERE machine_id=$1', [fx.machineId]);
  await releaseOpenOrders(db, fx.machineId);
  await db.query(
    "UPDATE machines SET status='ONLINE', operating_mode='NORMAL', simulator_enabled=false WHERE id=$1",
    [fx.machineId],
  );
  await db.query('UPDATE machine_slots SET actuator_run_ms=NULL WHERE machine_id=$1', [
    fx.machineId,
  ]);
});
afterAll(async () => {
  if (flow) await flow.cleanup();
  if (db && fx) await cleanupIsolationFixture(db, fx);
  await app?.close();
  await db?.end();
});
async function setTiming(ms: number | null, slot = fx.slots[0]!) {
  return user('PUT', `/slots/${slot}/config`, {
    headers: { 'x-reauth-token': await reauth(app, token, TEST_PASSWORD) },
    payload: { actuatorRunMs: ms },
  });
}
async function readSlot(id = fx.slots[0]!) {
  const res = await user('GET', `/slots/${id}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ actuatorRunMs: number | null; calibratedDosageMl: number | null }>();
}
async function syncConfig() {
  const messages: DeviceConfiguration[] = [];
  await app.get(IotService).syncConfigurations(async (message) => {
    messages.push(message);
  });
  return messages.find((message) => message.machineSerial === fx.machineSerial)?.payload;
}
describe('Cấu hình thời gian bơm riêng từng slot (ADR-0045)', () => {
  it('mặc định NULL để dùng 100 ms trên bo; đổi một slot được lưu, audit và đồng bộ đúng giá trị', async () => {
    const original = await readSlot();
    expect(original.actuatorRunMs).toBeNull();
    const initial = await syncConfig();
    expect(initial!.slots.map((slot) => slot.actuator_run_ms)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    const changed = await setTiming(250);
    expect(changed.statusCode, changed.body).toBe(200);
    expect(await readSlot()).toMatchObject({
      actuatorRunMs: 250,
      calibratedDosageMl: original.calibratedDosageMl,
    });
    expect((await readSlot(fx.slots[1]!)).actuatorRunMs).toBeNull();
    const config = await syncConfig();
    expect(config).toBeDefined();
    expect(config!.slot_timing_version).toBe(1);
    expect(config!.configuration_version).toBeGreaterThan(initial!.configuration_version);
    expect(config!.slots.map((slot) => slot.actuator_run_ms)).toEqual([
      250,
      null,
      null,
      null,
      null,
    ]);
    const audit = await db.query(
      "SELECT before_data,after_data FROM audit_logs WHERE target_id=$1 AND action='mch.slot.config_updated' ORDER BY occurred_at DESC LIMIT 1",
      [fx.slots[0]],
    );
    expect(audit.rows[0].before_data).toMatchObject({ actuatorRunMs: null });
    expect(audit.rows[0].after_data).toMatchObject({ actuatorRunMs: 250 });
  });
  it('xóa giá trị về NULL và đồng bộ lại để ESP dùng mặc định trên bo', async () => {
    // Publish the fixture reset before changing to an override already used by another case.
    await syncConfig();
    expect((await setTiming(250)).statusCode).toBe(200);
    const before = await syncConfig();
    expect(before).toBeDefined();
    const reset = await setTiming(null);
    expect(reset.statusCode, reset.body).toBe(200);
    expect((await readSlot()).actuatorRunMs).toBeNull();
    const after = await syncConfig();
    expect(after!.configuration_version).toBeGreaterThan(before!.configuration_version);
    expect(after!.slots[0]!.actuator_run_ms).toBeNull();
    const audit = await db.query(
      "SELECT before_data,after_data FROM audit_logs WHERE target_id=$1 AND action='mch.slot.config_updated' ORDER BY occurred_at DESC LIMIT 1",
      [fx.slots[0]],
    );
    expect(audit.rows[0].before_data).toMatchObject({ actuatorRunMs: 250 });
    expect(audit.rows[0].after_data).toMatchObject({ actuatorRunMs: null });
  });
  it('bỏ trường thời gian trong request thì giữ nguyên số đã lưu', async () => {
    expect((await setTiming(250)).statusCode).toBe(200);
    const response = await user('PUT', `/slots/${fx.slots[0]}/config`, {
      headers: { 'x-reauth-token': await reauth(app, token, TEST_PASSWORD) },
      payload: { lowStockThresholdMl: 6 },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect((await readSlot()).actuatorRunMs).toBe(250);
  });
  it('không cho xóa về NULL khi máy đang có đơn thanh toán', async () => {
    expect((await setTiming(250)).statusCode).toBe(200);
    await flow.createOrder(1);
    const response = await setTiming(null);
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe('MACHINE_BUSY');
    expect((await readSlot()).actuatorRunMs).toBe(250);
  });
  it.each([0, -1, 1.5, 3500, 50000])('từ chối thời gian không hợp lệ %s ms', async (ms) => {
    expect((await setTiming(ms)).statusCode).toBe(400);
    expect((await readSlot()).actuatorRunMs).toBeNull();
  });
  it.each([1, 3499])('chấp nhận biên hợp lệ %s ms', async (ms) => {
    const res = await setTiming(ms);
    expect(res.statusCode, res.body).toBe(200);
    expect((await readSlot()).actuatorRunMs).toBe(ms);
  });
  it('yêu cầu reauth và machine.manage', async () => {
    expect(
      (await user('PUT', `/slots/${fx.slots[0]}/config`, { payload: { actuatorRunMs: 250 } }))
        .statusCode,
    ).toBe(403);
    const denied = await asUser(app, brandToken)('PUT', `/slots/${fx.slots[0]}/config`, {
      headers: { 'x-reauth-token': await reauth(app, brandToken, TEST_PASSWORD) },
      payload: { actuatorRunMs: 250 },
    });
    expect(denied.statusCode).toBe(403);
    expect((await readSlot()).actuatorRunMs).toBeNull();
  });
  it('không đổi khi slot khác cùng máy đang có đơn thanh toán', async () => {
    await flow.createOrder(1);
    const res = await setTiming(250);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('MACHINE_BUSY');
    expect((await readSlot()).actuatorRunMs).toBeNull();
  });
  it('không đổi khi có lệnh chẩn đoán chưa hoàn tất dù không có đơn khách', async () => {
    await db.query(
      "INSERT INTO dispense_commands (machine_id,slot_id,command_type,command_token,signature,status,expires_at) VALUES ($1,$2,'DIAGNOSTIC',$3,'test','ACKNOWLEDGED',now()+interval '1 minute')",
      [fx.machineId, fx.slots[0], randomUUID()],
    );
    const res = await setTiming(250);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('MACHINE_BUSY');
    expect((await readSlot()).actuatorRunMs).toBeNull();
  });
  it('test_FR_DSP_19_unknown_command_does_not_block_operations — lệnh mất phản hồi không khóa cấu hình', async () => {
    const { id: orderId } = await flow.createOrder(0);
    await db.query("UPDATE orders SET status='DISPENSE_REQUESTED' WHERE id=$1", [orderId]);
    await db.query(
      "INSERT INTO dispense_commands (machine_id,slot_id,order_id,command_type,command_token,signature,status,expires_at) VALUES ($1,$2,$3,'CUSTOMER',$4,'test','UNKNOWN',now()-interval '16 days')",
      [fx.machineId, fx.slots[0], orderId, randomUUID()],
    );
    const res = await setTiming(250);
    expect(res.statusCode, res.body).toBe(200);
    expect((await readSlot()).actuatorRunMs).toBe(250);
  });
});
