import { randomUUID, verify, type KeyObject } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { canonicalJson } from '../../apps/api/src/adapters/mqtt/command-signature.js';
import {
  IotService,
  type DeviceConfiguration,
} from '../../apps/api/src/modules/iot/iot.service.js';
import { DoorAccessStore } from '../../apps/api/src/shared/device/door-access.js';
import { DspService } from '../../apps/api/src/modules/dsp/index.js';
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
import { purgeBottleEvents } from './helpers/bottle-events.js';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let token: string;
let user: ReturnType<typeof asUser>;
let flow: ReturnType<typeof kioskFlow>;
let key: KeyObject;
beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  key = useTestSigningKey();
  app = await createTestApp();
  token = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  user = asUser(app, token);
  flow = kioskFlow(app, client, fx);
  await client.query('UPDATE machines SET simulator_enabled=false WHERE id=$1', [fx.machineId]);
}, 60000);
beforeEach(async () => {
  app.get(DoorAccessStore).set(fx.machineId, 0);
  await client.query(
    'DELETE FROM dispense_results WHERE command_id IN (SELECT id FROM dispense_commands WHERE machine_id=$1)',
    [fx.machineId],
  );
  await client.query('DELETE FROM dispense_commands WHERE machine_id=$1', [fx.machineId]);
  await releaseOpenOrders(client, fx.machineId);
  await client.query("UPDATE machines SET status='ONLINE', operating_mode='NORMAL' WHERE id=$1", [
    fx.machineId,
  ]);
  await purgeBottleEvents(client);
  await client.query('DELETE FROM refill_sessions WHERE machine_id=$1', [fx.machineId]);
});
afterAll(async () => {
  await purgeBottleEvents(client);
  await client.query('DELETE FROM refill_sessions WHERE machine_id=$1', [fx.machineId]);
  await flow.cleanup();
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});
async function set(seconds: number) {
  const rt = await reauth(app, token, TEST_PASSWORD);
  return app.inject({
    method: 'POST',
    url: `/api/v1/machines/${fx.machineId}/door-access`,
    headers: { authorization: `Bearer ${token}`, 'x-reauth-token': rt },
    payload: { seconds },
  });
}
describe('Quyền mở cửa và cảnh báo', () => {
  it('bắt buộc xác thực lại và quyền machine.operate', async () => {
    expect(
      (await user('POST', `/machines/${fx.machineId}/door-access`, { payload: { seconds: 120 } }))
        .statusCode,
    ).toBe(403);
    const brand = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
    expect((await brand('GET', `/machines/${fx.machineId}/door-access`)).statusCode).toBe(403);
    expect((await set(601)).statusCode).toBe(400);
    expect((await set(-1)).statusCode).toBe(400);
  });
  it('cấp/thu hồi quyền tạm, chặn thanh toán mới và ghi audit', async () => {
    expect((await set(120)).statusCode).toBe(202);
    expect((await user('GET', `/machines/${fx.machineId}/door-access`)).json()).toMatchObject({
      authorized: true,
      serviceAuthorized: false,
    });
    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/kiosk/orders',
      headers: { 'idempotency-key': randomUUID() },
      payload: { machineSerial: fx.machineSerial, slotId: fx.slots[0] },
    });
    expect(order.statusCode).toBe(409);
    expect(order.json().code).toBe('MACHINE_IN_MAINTENANCE');
    const stops = await user('GET', '/machine-sales-stops');
    expect(stops.statusCode).toBe(200);
    expect(stops.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ machineId: fx.machineId, reason: 'MAINTENANCE' }),
      ]),
    );
    expect((await set(0)).json()).toMatchObject({ authorized: false, manualUntil: null });
  });
  it('không cho mở khi có đơn đang thanh toán', async () => {
    await flow.createOrder(0);
    const result = await set(120);
    expect(result.statusCode).toBe(409);
    expect(result.json().code).toBe('MACHINE_BUSY');
    expect(app.get(DoorAccessStore).until(fx.machineId)).toBeNull();
  });
  it('bảo trì và phiên nạp được cấp quyền tự động, kết thúc thì hết quyền', async () => {
    const iot = app.get(IotService);
    await client.query("UPDATE machines SET operating_mode='MAINTENANCE' WHERE id=$1", [
      fx.machineId,
    ]);
    expect(await iot.doorAccessState(fx.machineId)).toMatchObject({ serviceAuthorized: true });
    await client.query("UPDATE machines SET operating_mode='NORMAL' WHERE id=$1", [fx.machineId]);
    expect(await iot.doorAccessState(fx.machineId)).toMatchObject({ authorized: false });
    await client.query(
      "INSERT INTO refill_sessions (brand_id,machine_id,slot_id,performed_by,status) VALUES ($1,$2,$3,$4,'STARTED')",
      [fx.brandA, fx.machineId, fx.slots[0], fx.superAdminId],
    );
    expect(await iot.doorAccessState(fx.machineId)).toMatchObject({
      authorized: true,
      serviceAuthorized: true,
    });
  });
  it('lease config có chữ ký thật, gắn đúng máy/version và ngắn hạn', async () => {
    await set(120);
    const messages: DeviceConfiguration[] = [];
    await app.get(IotService).syncConfigurations(async (m) => {
      messages.push(m);
    });
    const config = messages.find((m) => m.machineSerial === fx.machineSerial)!.payload;
    const { signature, ...grant } = config.door_access!;
    expect(grant).toMatchObject({
      allowed: true,
      machine_serial: fx.machineSerial,
      configuration_version: config.configuration_version,
      command_type: 'DOOR_ACCESS',
    });
    expect(
      verify(
        null,
        Buffer.from(canonicalJson(grant)),
        key,
        Buffer.from(String(signature), 'base64url'),
      ),
    ).toBe(true);
    const left = Date.parse(String(grant.expires_at)) - Date.now();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(120000);
  });
  it('đơn đã trả tiền chờ cửa đóng mới được ghi lệnh xuống ESP', async () => {
    const order = await flow.paidOrder(0);
    const iot = app.get(IotService);
    const send = (open: boolean) =>
      iot.telemetry({
        schema_version: 1,
        machine_serial: fx.machineSerial,
        ts: new Date().toISOString(),
        door_open: open,
        power_status: 'AC',
        slots: [{ slot_number: 1, actuator_status: 'IDLE' }],
      });
    await send(true);
    await app.get(DspService).armQueuedOrders();
    expect(await flow.commandsOf(order.id)).toHaveLength(0);
    expect(await flow.orderRow(order.id)).toMatchObject({ status: 'PAID' });
    await send(false);
    await app.get(DspService).armQueuedOrders();
    expect(await flow.commandsOf(order.id)).toHaveLength(1);
  });

  it('lưu còi/cửa lên telemetry và chỉ nhận đơn khi cảm biến báo cửa đóng', async () => {
    const iot = app.get(IotService);
    const telemetry = (open: boolean) =>
      iot.telemetry({
        schema_version: 1,
        machine_serial: fx.machineSerial,
        ts: new Date().toISOString(),
        door_open: open,
        power_status: 'AC',
        door_alarm: { sensor_present: true, authorized: false, buzzer_on: open },
        slots: fx.slots.map((_, index) => ({
          slot_number: index + 1,
          actuator_status: 'IDLE' as const,
        })),
      });
    expect(await telemetry(true)).toBe(true);
    const result = await client.query(
      "SELECT payload FROM sensor_readings WHERE machine_id=$1 AND reading_type='DOOR_ALARM' ORDER BY received_at DESC LIMIT 1",
      [fx.machineId],
    );
    expect(result.rows[0].payload).toMatchObject({ buzzer_on: true, authorized: false });
    const request = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/kiosk/orders',
        headers: { 'idempotency-key': randomUUID() },
        payload: { machineSerial: fx.machineSerial, slotId: fx.slots[0] },
      });
    expect((await request()).statusCode).toBe(409);
    expect(await telemetry(false)).toBe(true);
    const closed = await request();
    expect(closed.statusCode, closed.body).toBe(201);
  });
});
