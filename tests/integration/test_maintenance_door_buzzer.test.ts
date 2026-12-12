import { randomUUID, verify, type KeyObject } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalJson } from '../../apps/api/src/adapters/mqtt/command-signature.js';
import {
  IotService,
  type DeviceConfiguration,
} from '../../apps/api/src/modules/iot/iot.service.js';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { useTestSigningKey } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let db: pg.Client;
let fx: IsolationFixture;
let user: ReturnType<typeof asUser>;
let publicKey: KeyObject;

beforeAll(async () => {
  db = await openRawClient();
  fx = await seedIsolationFixture(db);
  publicKey = useTestSigningKey();
  app = await createTestApp();
  user = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  await db.query(
    "UPDATE machines SET simulator_enabled=false, status='ONLINE', operating_mode='NORMAL' WHERE id=$1",
    [fx.machineId],
  );
}, 60000);

afterAll(async () => {
  if (db && fx) await cleanupIsolationFixture(db, fx);
  await app?.close();
  await db?.end();
});

async function configuration(allowed: boolean) {
  const messages: DeviceConfiguration[] = [];
  await app.get(IotService).pushConfiguration(fx.machineId, async (message) => {
    messages.push(message);
  });
  expect(messages).toHaveLength(1);
  const config = messages[0]!.payload;
  expect(config.door_access).toBeDefined();
  const { signature, ...grant } = config.door_access!;
  expect(grant).toMatchObject({
    command_type: 'DOOR_ACCESS',
    machine_serial: fx.machineSerial,
    configuration_version: config.configuration_version,
    allowed,
  });
  expect(
    verify(
      null,
      Buffer.from(canonicalJson(grant)),
      publicKey,
      Buffer.from(String(signature), 'base64url'),
    ),
  ).toBe(true);
  if (allowed) {
    const remaining = Date.parse(String(grant.expires_at)) - Date.now();
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(120000);
  } else expect(grant.expires_at).toBeNull();
  return config;
}

async function reportP10(open: boolean, authorized: boolean) {
  expect(
    await app.get(IotService).telemetry({
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: new Date().toISOString(),
      door_open: open,
      power_status: 'AC',
      door_alarm: {
        sensor_present: true,
        inputs_valid: true,
        door_2_open: open,
        authorized,
        buzzer_on: open && !authorized,
      },
      slots: [{ slot_number: 1, actuator_status: 'IDLE' }],
    }),
  ).toBe(true);
  const rows = await db.query(
    "SELECT payload FROM sensor_readings WHERE machine_id=$1 AND reading_type='DOOR_ALARM' ORDER BY received_at DESC, id DESC LIMIT 1",
    [fx.machineId],
  );
  expect(rows.rows[0].payload).toMatchObject({
    authorized,
    buzzer_on: open && !authorized,
    door_2_open: open,
  });
}

describe('Phiếu bảo trì → quyền mở chung → trạng thái còi P10', () => {
  it('tạo phiếu chưa cấp quyền; start cấp lease ký thật; PASS thu hồi khi không còn phiên khác', async () => {
    const created = await user('POST', '/maintenance-tickets', {
      payload: { machineId: fx.machineId, category: 'NOZZLE', severity: 'HIGH', priority: 'HIGH' },
    });
    expect(created.statusCode, created.body).toBe(201);
    const ticketId = created.json<{ id: string }>().id;
    expect(await app.get(IotService).doorAccessState(fx.machineId)).toMatchObject({
      authorized: false,
    });
    const before = await configuration(false);

    const started = await user('POST', `/maintenance-tickets/${ticketId}/start`);
    expect(started.statusCode, started.body).toBe(200);
    expect(started.json()).toMatchObject({ status: 'IN_PROGRESS' });
    const access = await user('GET', `/machines/${fx.machineId}/door-access`);
    expect(access.statusCode).toBe(200);
    expect(access.json()).toMatchObject({ authorized: true, serviceAuthorized: true });
    const permitted = await configuration(true);
    expect(permitted.configuration_version).toBeGreaterThan(before.configuration_version);
    await reportP10(true, true);
    const alerts = await db.query(
      "SELECT id FROM alerts WHERE machine_id=$1 AND type='DOOR_OPEN_UNAUTHORIZED'",
      [fx.machineId],
    );
    expect(alerts.rowCount).toBe(0);

    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/kiosk/orders',
      headers: { 'idempotency-key': randomUUID() },
      payload: { machineSerial: fx.machineSerial, slotId: fx.slots[0] },
    });
    expect(order.statusCode).toBe(409);
    expect(order.json().code).toBe('MACHINE_IN_MAINTENANCE');

    const resolved = await user('POST', `/maintenance-tickets/${ticketId}/resolve`, {
      payload: {
        diagnosis: 'Kiểm tra còi và cửa',
        correctiveAction: 'Đã thử đóng/mở cảm biến P10',
      },
    });
    expect(resolved.statusCode, resolved.body).toBe(200);
    // Ghi kết quả chưa đưa máy ra khỏi bảo trì: vẫn cần quyền mở trong bước kiểm tra cuối.
    await configuration(true);
    const passed = await user('POST', `/maintenance-tickets/${ticketId}/post-test`, {
      payload: { machineTestConfirmed: true, checklistCompleted: true, result: 'PASS' },
    });
    expect(passed.statusCode, passed.body).toBe(200);
    expect(await app.get(IotService).doorAccessState(fx.machineId)).toMatchObject({
      authorized: false,
    });
    const revoked = await configuration(false);
    expect(revoked.configuration_version).toBeGreaterThan(permitted.configuration_version);
    await reportP10(true, false);
    // FR-ALR-18 phát cảnh báo cho cạnh đóng → mở mới; còi firmware báo lại ngay khi thu hồi quyền.
    await reportP10(false, false);
    await reportP10(true, false);
    const after = await db.query(
      "SELECT id FROM alerts WHERE machine_id=$1 AND type='DOOR_OPEN_UNAUTHORIZED'",
      [fx.machineId],
    );
    expect(after.rowCount).toBe(1);
  });
});
