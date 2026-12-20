import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MqttClientAdapter } from '../../apps/api/src/adapters/mqtt/index.js';
import { IotMqttGateway } from '../../apps/api/src/modules/iot/iot.mqtt.js';
import { DspMqttGateway } from '../../apps/api/src/modules/dsp/dsp.mqtt.js';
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
let ops: Awaited<ReturnType<typeof seedPlatformStaff>>;
let inventory: Awaited<ReturnType<typeof seedPlatformStaff>>;
let opsUser: ReturnType<typeof asUser>;
let inventoryUser: ReturnType<typeof asUser>;
let brandUser: ReturnType<typeof asUser>;
const handlers = new Map<string, (topic: string, payload: Buffer) => void | Promise<void>>();
beforeAll(async () => {
  db = await openRawClient();
  fx = await seedIsolationFixture(db);
  ops = await seedPlatformStaff(db, fx, 'OPERATIONS_STAFF', ['machine.view']);
  inventory = await seedPlatformStaff(db, fx, 'INVENTORY_STAFF', ['machine.view']);
  app = await createTestApp();
  opsUser = asUser(app, (await login(app, ops.email, TEST_PASSWORD)).accessToken);
  inventoryUser = asUser(app, (await login(app, inventory.email, TEST_PASSWORD)).accessToken);
  brandUser = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  vi.spyOn(app.get(MqttClientAdapter), 'subscribe').mockImplementation((pattern, _qos, handle) => {
    handlers.set(pattern, handle);
  });
  app.get(IotMqttGateway).start();
  app.get(DspMqttGateway).start();
}, 60000);
afterAll(async () => {
  vi.restoreAllMocks();
  if (db && fx) {
    await db.query(
      'DELETE FROM dispense_results WHERE command_id IN (SELECT id FROM dispense_commands WHERE machine_id=$1)',
      [fx.machineId],
    );
    await db.query('DELETE FROM dispense_commands WHERE machine_id=$1', [fx.machineId]);
    await cleanupIsolationFixture(db, fx);
  }
  await ops?.cleanup();
  await inventory?.cleanup();
  await app?.close();
  await db?.end();
});
async function deliver(suffix: string, body: unknown, serial = fx.machineSerial) {
  await handlers.get(`scentstation/+/${suffix}`)!(
    `scentstation/${serial}/${suffix}`,
    Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
  );
}
async function view() {
  const response = await opsUser('GET', `/machines/${fx.machineId}/mqtt-monitor`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json();
}
describe('Giám sát MQTT theo máy (ADR-0046)', () => {
  it('chỉ tài khoản machine.view được đọc; brand/ẩn danh bị chặn, id sai trả 404', async () => {
    expect((await inventoryUser('GET', `/machines/${fx.machineId}/mqtt-monitor`)).statusCode).toBe(
      200,
    );
    expect((await brandUser('GET', `/machines/${fx.machineId}/mqtt-monitor`)).statusCode).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/machines/${fx.machineId}/mqtt-monitor` }))
        .statusCode,
    ).toBe(401);
    expect((await opsUser('GET', `/machines/${randomUUID()}/mqtt-monitor`)).statusCode).toBe(404);
  });
  it('gateway ghi heartbeat đã xử lý; không nối broker thì không hiện SYNCED', async () => {
    await deliver('heartbeat', {
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: new Date().toISOString(),
      firmware_version: 'mqtt-monitor-test',
      configuration_version: 0,
      operating_mode: 'NORMAL',
      uptime_sec: 321,
    });
    const snapshot = await view();
    expect(snapshot).toMatchObject({
      machineId: fx.machineId,
      machineSerial: fx.machineSerial,
      broker: { state: 'DISABLED' },
      heartbeat: { state: 'ONLINE', firmwareVersion: 'mqtt-monitor-test', uptimeSec: 321 },
      configuration: { state: 'UNKNOWN', reportedVersion: 0 },
    });
    expect(snapshot.messages[0]).toMatchObject({
      kind: 'heartbeat',
      direction: 'IN',
      status: 'ACCEPTED',
    });
  });
  it('bản tin sai JSON/serial bị từ chối và không ghi đè heartbeat; máy khác không lọt vào bộ đệm', async () => {
    await deliver('heartbeat', '{bad-json');
    await deliver('heartbeat', {
      schema_version: 1,
      machine_serial: 'OTHER',
      ts: new Date().toISOString(),
      firmware_version: 'wrong',
      configuration_version: 999,
      operating_mode: 'NORMAL',
    });
    await deliver(
      'heartbeat',
      {
        schema_version: 1,
        machine_serial: 'OTHER',
        ts: new Date().toISOString(),
        firmware_version: 'other',
        configuration_version: 0,
        operating_mode: 'NORMAL',
      },
      'OTHER',
    );
    const snapshot = await view();
    expect(snapshot.configuration.reportedVersion).toBe(0);
    expect(snapshot.counters.rejected).toBe(2);
    expect(
      snapshot.messages.every((m: { topic: string }) => m.topic.includes(`/${fx.machineSerial}/`)),
    ).toBe(true);
    expect(snapshot.messages[0].fields).toEqual({});
  });
  it('hiện ACK/RESULT của lệnh qua cùng gateway và hash đối chiếu, không lộ token hoặc payload thô', async () => {
    const token = randomUUID();
    await db.query(
      "INSERT INTO dispense_commands (machine_id,slot_id,command_type,command_token,signature,status,expires_at) VALUES ($1,$2,'DIAGNOSTIC',$3,'test','SENT',now()+interval '5 minutes')",
      [fx.machineId, fx.slots[0], token],
    );
    await deliver('command/result', {
      machine_serial: fx.machineSerial,
      command_token: token,
      stage: 'ACK',
    });
    await deliver('command/result', {
      machine_serial: fx.machineSerial,
      command_token: token,
      stage: 'RESULT',
      success: false,
      failure_code: 'ACTUATOR_FAULT',
      sensor_snapshot: { private_secret: 'hidden-value' },
    });
    const snapshot = await view();
    const entries = snapshot.messages.filter((m: { kind: string }) => m.kind === 'command/result');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      status: 'ACCEPTED',
      fields: { stage: 'RESULT', success: false, failure_code: 'ACTUATOR_FAULT' },
    });
    expect(entries[0].fields.command_ref).toBe(entries[1].fields.command_ref);
    expect(JSON.stringify(snapshot)).not.toContain(token);
    expect(JSON.stringify(snapshot)).not.toContain('hidden-value');
  });
  it('test_FR_IOT_03_last_will_updates_monitor_and_machine_then_heartbeat_restores_both', async () => {
    await db.query('UPDATE machines SET simulator_enabled = false WHERE id = $1', [fx.machineId]);
    const heartbeat = (connectionId: string) =>
      deliver('heartbeat', {
        schema_version: 1,
        machine_serial: fx.machineSerial,
        ts: new Date().toISOString(),
        firmware_version: 'mqtt-monitor-will-test',
        configuration_version: 0,
        operating_mode: 'NORMAL',
        connection_id: connectionId,
      });
    const will = (connectionId: string) =>
      deliver('status', {
        schema_version: 1,
        machine_serial: fx.machineSerial,
        ts: new Date().toISOString(),
        state: 'OFFLINE',
        connection_id: connectionId,
      });
    const machineStatus = async () => {
      const response = await opsUser('GET', `/machines/${fx.machineId}`);
      expect(response.statusCode, response.body).toBe(200);
      return response.json().status;
    };
    await heartbeat('aaaaaaaaaaaaaaaa');
    const before = await view();
    expect(before.heartbeat.state).toBe('ONLINE');
    await will('aaaaaaaaaaaaaaaa');
    const offline = await view();
    expect(offline.heartbeat.state).toBe('OFFLINE');
    expect(offline.heartbeat.lastReceivedAt).toBe(before.heartbeat.lastReceivedAt);
    expect(offline.configuration.state).toBe('UNKNOWN');
    expect(await machineStatus()).toBe('OFFLINE');
    await app.get(IotMqttGateway).tick();
    expect((await view()).heartbeat.state).toBe('OFFLINE');
    await heartbeat('bbbbbbbbbbbbbbbb');
    expect((await view()).heartbeat.state).toBe('ONLINE');
    expect(await machineStatus()).toBe('ONLINE');
    await will('aaaaaaaaaaaaaaaa');
    expect((await view()).heartbeat.state).toBe('ONLINE');
    expect(await machineStatus()).toBe('ONLINE');
  });
});
