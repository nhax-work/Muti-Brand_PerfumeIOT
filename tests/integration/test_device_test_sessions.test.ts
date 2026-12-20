import { randomUUID, verify, type KeyObject } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MqttClientAdapter } from '../../apps/api/src/adapters/mqtt/index.js';
import { canonicalJson } from '../../apps/api/src/adapters/mqtt/command-signature.js';
import {
  DeviceTestService,
  type ServiceTestOutgoing,
  type ServiceTestReply,
} from '../../apps/api/src/modules/iot/device-test.service.js';
import { DeviceTestMqttGateway } from '../../apps/api/src/modules/iot/device-test.mqtt.js';
import { CLOCK, type Clock } from '../../apps/api/src/shared/clock.js';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { useTestSigningKey } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';

let app: NestFastifyApplication;
let db: pg.Client;
let fx: IsolationFixture;
let tests: DeviceTestService;
let publicKey: KeyObject;
let owner: ReturnType<typeof asUser>;
let inventory: ReturnType<typeof asUser>;
let other: ReturnType<typeof asUser>;
let brand: ReturnType<typeof asUser>;
let token: string;
let inventoryToken: string;
let inv: Awaited<ReturnType<typeof seedPlatformStaff>>;
let ops: Awaited<ReturnType<typeof seedPlatformStaff>>;
let now = new Date();
const sent: ServiceTestOutgoing[] = [];
const handlers = new Map<string, (topic: string, body: Buffer) => void | Promise<void>>();
const base = () => `/machines/${fx.machineId}/test-session`;
beforeAll(async () => {
  db = await openRawClient();
  fx = await seedIsolationFixture(db);
  inv = await seedPlatformStaff(db, fx, 'INVENTORY_STAFF', [
    'machine.view',
    'machine.test',
    'refill.fulfill',
  ]);
  ops = await seedPlatformStaff(db, fx, 'OPERATIONS_STAFF', ['machine.view', 'machine.test']);
  publicKey = useTestSigningKey();
  app = await createTestApp();
  tests = app.get(DeviceTestService);
  token = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  inventoryToken = (await login(app, inv.email, TEST_PASSWORD)).accessToken;
  owner = asUser(app, token);
  inventory = asUser(app, inventoryToken);
  other = asUser(app, (await login(app, ops.email, TEST_PASSWORD)).accessToken);
  brand = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  vi.spyOn(app.get<Clock>(CLOCK), 'now').mockImplementation(() => now);
  const mqtt = app.get(MqttClientAdapter);
  vi.spyOn(mqtt, 'connected', 'get').mockReturnValue(true);
  vi.spyOn(mqtt, 'subscribe').mockImplementation((pattern, _qos, handle) => {
    handlers.set(pattern, handle);
  });
  app.get(DeviceTestMqttGateway).start();
}, 60000);
beforeEach(async () => {
  now = new Date();
  sent.length = 0;
  await db.query('DELETE FROM device_test_sessions WHERE machine_id=$1', [fx.machineId]);
  await purgeBottleEvents(db);
  await db.query('DELETE FROM refill_sessions WHERE machine_id=$1', [fx.machineId]);
  await db.query(
    "UPDATE machines SET operating_mode='NORMAL',maintenance_ticket_id=NULL,simulator_enabled=false,last_seen_at=$2 WHERE id=$1",
    [fx.machineId, now],
  );
  await db.query('DELETE FROM maintenance_tickets WHERE machine_id=$1', [fx.machineId]);
  await db.query(
    "UPDATE machine_slots SET status='AVAILABLE',actuator_run_ms=NULL WHERE machine_id=$1",
    [fx.machineId],
  );
  await db.query("UPDATE users SET status='ACTIVE' WHERE id=$1", [fx.superAdminId]);
  await db.query("UPDATE user_roles SET scope_type='PLATFORM',scope_id=NULL WHERE user_id=$1", [
    fx.superAdminId,
  ]);
});
afterAll(async () => {
  vi.restoreAllMocks();
  if (db && fx) {
    await db.query('DELETE FROM device_test_sessions WHERE machine_id=$1', [fx.machineId]);
    await cleanupIsolationFixture(db, fx);
  }
  await inv?.cleanup();
  await ops?.cleanup();
  await app?.close();
  await db?.end();
});
async function open(user = owner, authToken = token, payload: Record<string, unknown> = {}) {
  return user('POST', base(), {
    payload,
    headers: { 'x-reauth-token': await reauth(app, authToken, TEST_PASSWORD) },
  });
}
async function tick(connected = true) {
  const before = sent.length;
  await tests.tick(connected, async (message) => {
    sent.push(message);
  });
  return sent.length > before ? sent.at(-1)! : null;
}
async function reply(frame: ServiceTestOutgoing, extra: Partial<ServiceTestReply> = {}) {
  const p = frame.payload;
  return tests.result(fx.machineSerial, {
    machine_serial: fx.machineSerial,
    command_token: String(p.command_token),
    accepted: true,
    managed_test_version: 1,
    session_id: String(p.session_id),
    sequence: Number(p.sequence),
    test_mode: true,
    pump_running: false,
    continuous_running: false,
    repeat_active: false,
    repeat_completed: 0,
    door_open: false,
    driver: { healthy: true, hard_timeout: false, fault_code: 'NONE' },
    ...extra,
  });
}
async function active(user = owner, authToken = token, payload: Record<string, unknown> = {}) {
  const response = await open(user, authToken, payload);
  expect(response.statusCode, response.body).toBe(202);
  const id = response.json().id;
  const probe = (await tick())!;
  expect(probe.payload.action).toBe('SHOW');
  await reply(probe, { test_mode: false });
  const enter = (await tick())!;
  expect(enter.payload.action).toBe('TEST ON');
  await reply(enter);
  return id as string;
}
async function action(id: string, payload: Record<string, unknown>, user = owner) {
  return user('POST', `${base()}/${id}/commands`, { payload });
}
async function view() {
  const response = await owner('GET', base());
  expect(response.statusCode).toBe(200);
  return response.json();
}

describe('TEST trên web: quyền, giao thức và dừng an toàn (ADR-0047)', () => {
  it('TEST cho phép thử khi cửa mở, vẫn báo OPEN và giữ MAINTENANCE khi thoát với cửa còn mở', async () => {
    const id = await active();
    now = new Date(now.getTime() + 2001);
    await reply((await tick())!, { door_open: true });
    expect((await view()).session.device.doorOpen).toBe(true);
    for (const body of [
      { action: 'SPRAY', slot: 1 },
      { action: 'BUTTON', slot: 1 },
      { action: 'LIGHT', slot: 1, durationMs: 1000 },
      { action: 'REPEAT', slot: 1, durationMs: 200 },
      { action: 'PRIME', slot: 1, durationMs: 1000 },
      { action: 'CONTINUOUS', slot: 1 },
    ]) {
      expect((await action(id, body)).statusCode).toBe(202);
      await reply((await tick())!, { door_open: true });
    }
    await owner('POST', `${base()}/${id}/stop`);
    await reply((await tick())!, { door_open: true });
    await reply((await tick())!, { test_mode: false, door_open: true });
    expect((await view()).session.status).toBe('ENDED');
    expect(
      (await db.query('SELECT operating_mode FROM machines WHERE id=$1', [fx.machineId])).rows[0]
        .operating_mode,
    ).toBe('MAINTENANCE');
  });
  it('kiểm tra firmware trước khi TEST ON, ký frame, chặn đơn kiosk và giữ xịt một lượt', async () => {
    const id = await active();
    expect((await view()).session).toMatchObject({ id, status: 'ACTIVE', isOwner: true });
    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/kiosk/orders',
      headers: { 'idempotency-key': randomUUID() },
      payload: { machineSerial: fx.machineSerial, slotId: fx.slots[0] },
    });
    expect(order.statusCode).toBe(409);
    expect((await action(id, { action: 'SPRAY', slot: 1 })).statusCode).toBe(202);
    const spray = (await tick())!;
    expect(spray.payload.action).toBe('SPRAY 1');
    const { signature, ...unsigned } = spray.payload;
    expect(
      verify(
        null,
        Buffer.from(canonicalJson(unsigned as Parameters<typeof canonicalJson>[0])),
        publicKey,
        Buffer.from(String(signature), 'base64url'),
      ),
    ).toBe(true);
    expect((await action(id, { action: 'SPRAY', slot: 1 })).statusCode).toBe(409);
    expect(await reply(spray)).toBe(true);
    expect(await reply(spray)).toBe('IGNORED');
    expect(JSON.stringify(await view())).not.toContain(String(signature));
  });
  it('BUTTON đi qua CYCLE theo thời gian slot và chuyển trạng thái theo phản hồi ESP, không tự phát thêm lượt', async () => {
    await db.query('UPDATE machine_slots SET actuator_run_ms=275 WHERE id=$1', [fx.slots[0]]);
    const id = await active();
    expect((await action(id, { action: 'BUTTON', slot: 1 })).statusCode).toBe(202);
    const frame = (await tick())!;
    expect(frame.payload.action).toBe('CYCLE 1 275');
    await reply(frame, { cycle_state: 'WAITING', cycle_slot: 1, pump_running: false });
    expect((await view()).session.device).toMatchObject({
      cycleState: 'WAITING',
      cycleSlot: 1,
      pumpRunning: false,
    });
    expect((await action(id, { action: 'SPRAY', slot: 2 })).statusCode).toBe(409);
    for (const [state, running] of [
      ['RUNNING', true],
      ['FINISHED', false],
    ] as const) {
      now = new Date(now.getTime() + 2001);
      const ping = (await tick())!;
      expect(ping.payload.action).toBe('KEEPALIVE');
      await reply(ping, { cycle_state: state, cycle_slot: 1, pump_running: running });
      expect((await view()).session.device).toMatchObject({
        cycleState: state,
        pumpRunning: running,
      });
    }
    expect(sent.filter((entry) => String(entry.payload.action).startsWith('CYCLE '))).toHaveLength(
      1,
    );
  });
  it('BUTTON dùng cấu hình/100 ms, PRIME 60 giây, CONTINUOUS không khoảng nghỉ và REPEAT riêng', async () => {
    const id = await active();
    for (const [body, wire] of [
      [{ action: 'BUTTON', slot: 1 }, 'CYCLE 1 100'],
      [{ action: 'PRIME', slot: 1, durationMs: 60000 }, 'PRIME 1 60000'],
      [{ action: 'CONTINUOUS', slot: 1 }, 'CONTINUOUS 1'],
      [{ action: 'REPEAT', slot: 1, runForMs: 0 }, 'REPEAT 1'],
      [{ action: 'REPEAT', slot: 1, durationMs: 250, runForMs: 10000 }, 'REPEAT 1 250'],
    ] as const) {
      expect((await action(id, body)).statusCode).toBe(202);
      const frame = (await tick())!;
      expect(frame.payload.action).toBe(wire);
      await reply(frame);
    }
    expect(
      (await db.query('SELECT actuator_run_ms FROM machine_slots WHERE id=$1', [fx.slots[0]]))
        .rows[0].actuator_run_ms,
    ).toBeNull();
    for (const durationMs of [0, 3500, 60000])
      expect((await action(id, { action: 'REPEAT', slot: 1, durationMs })).statusCode).toBe(400);
    expect((await action(id, { action: 'PRIME', slot: 1, durationMs: 60001 })).statusCode).toBe(
      400,
    );
    expect((await action(id, { action: 'LIGHT', slot: 1, durationMs: 3001 })).statusCode).toBe(400);
    now = new Date(now.getTime() + 2001);
    const ping = (await tick())!;
    expect(ping.payload.action).toBe('KEEPALIVE');
    await reply(ping, { repeat_active: true, repeat_completed: 19 });
    expect((await view()).session.device.repeatCompleted).toBe(19);
  });
  it('STOP ưu tiên bỏ lệnh đang chờ; thoát TEST xác nhận OFF trước khi phục hồi NORMAL', async () => {
    const id = await active();
    await action(id, { action: 'SPRAY', slot: 1 });
    expect((await action(id, { action: 'STOP' }, other)).statusCode).toBe(202);
    const stop = (await tick())!;
    expect(stop.payload.action).toBe('STOP');
    await reply(stop);
    expect((await view()).session.status).toBe('ACTIVE');
    await owner('POST', `${base()}/${id}/stop`);
    const exitStop = (await tick())!;
    await reply(exitStop);
    expect(
      (await db.query('SELECT operating_mode FROM machines WHERE id=$1', [fx.machineId])).rows[0]
        .operating_mode,
    ).toBe('TEST');
    const off = (await tick())!;
    expect(off.payload.action).toBe('TEST OFF');
    await reply(off, { test_mode: false });
    expect((await view()).session.status).toBe('ENDED');
    expect(
      (await db.query('SELECT operating_mode FROM machines WHERE id=$1', [fx.machineId])).rows[0]
        .operating_mode,
    ).toBe('NORMAL');
  });
  it('firmware cũ không nhận TEST ON hoặc lệnh bơm', async () => {
    expect((await open()).statusCode).toBe(202);
    const probe = (await tick())!;
    await reply(probe, { managed_test_version: undefined, test_mode: false });
    expect((await view()).session).toMatchObject({
      status: 'FAILED',
      failureReason: 'FIRMWARE_REQUIRED',
    });
    expect(await tick()).toBeNull();
    expect(sent.map((x) => x.payload.action)).toEqual(['SHOW']);
  });
  it('brand/khách bị chặn; chỉ chủ phiên chạy được, nhân sự khác có thể STOP', async () => {
    expect((await brand('GET', base())).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/v1${base()}` })).statusCode).toBe(401);
    const id = await active();
    expect((await action(id, { action: 'SPRAY', slot: 1 }, other)).statusCode).toBe(403);
    expect((await other('POST', `${base()}/${id}/keepalive`)).statusCode).toBe(403);
    expect((await action(id, { action: 'STOP' }, other)).statusCode).toBe(202);
  });
  it('Inventory phải có phiếu đang xử lý và chỉ thử slot của phiếu nạp', async () => {
    expect((await open(inventory, inventoryToken)).statusCode).toBe(403);
    const refill = await db.query(
      "INSERT INTO refill_sessions (brand_id,machine_id,slot_id,performed_by,status) VALUES ($1,$2,$3,$4,'STARTED') RETURNING id",
      [fx.brandA, fx.machineId, fx.slots[0], inv.userId],
    );
    const id = await active(inventory, inventoryToken, {
      contextKind: 'REFILL',
      contextId: refill.rows[0].id,
    });
    expect((await inventory('GET', base())).json().session.restrictedSlot).toBe(1);
    expect((await action(id, { action: 'SPRAY', slot: 2 }, inventory)).statusCode).toBe(403);
    expect((await action(id, { action: 'SPRAY', slot: 1 }, inventory)).statusCode).toBe(202);
    await db.query("UPDATE refill_sessions SET status='CANCELLED' WHERE id=$1", [
      refill.rows[0].id,
    ]);
    expect((await tick())!.payload.action).toBe('STOP');
  });
  it('phiếu nạp khóa đúng slot cả khi người mở TEST là Super Admin', async () => {
    const refill = await db.query(
      "INSERT INTO refill_sessions (brand_id,machine_id,slot_id,performed_by,status) VALUES ($1,$2,$3,$4,'STARTED') RETURNING id",
      [fx.brandA, fx.machineId, fx.slots[1], fx.superAdminId],
    );
    const id = await active(owner, token, { contextKind: 'REFILL', contextId: refill.rows[0].id });
    expect((await view()).session.restrictedSlot).toBe(2);
    expect((await action(id, { action: 'SPRAY', slot: 1 })).statusCode).toBe(403);
    expect((await action(id, { action: 'SPRAY', slot: 2 })).statusCode).toBe(202);
  });
  it('hết lease web dừng tải nhưng giữ TEST tới khi thoát, gia hạn không phát lại lệnh bơm', async () => {
    const id = await active();
    now = new Date(now.getTime() + 40001);
    const stop = (await tick())!;
    expect(stop.payload.action).toBe('STOP');
    await reply(stop);
    now = new Date(now.getTime() + 15001);
    expect(await tick()).toBeNull();
    expect((await view()).session.status).toBe('ACTIVE');
    expect((await action(id, { action: 'SPRAY', slot: 1 })).statusCode).toBe(409);
    expect(
      (await db.query('SELECT operating_mode FROM machines WHERE id=$1', [fx.machineId])).rows[0]
        .operating_mode,
    ).toBe('TEST');
    expect((await owner('POST', `${base()}/${id}/keepalive`)).statusCode).toBe(200);
    expect((await tick())!.payload.action).toBe('STOP');
    await reply(sent[sent.length - 1]!);
    now = new Date(now.getTime() + 2001);
    const ping = (await tick())!;
    expect(ping.payload.action).toBe('KEEPALIVE');
    await reply(ping);
    expect((await action(id, { action: 'SPRAY', slot: 1 })).statusCode).toBe(202);
    await reply((await tick())!);
    await owner('POST', `${base()}/${id}/stop`);
    await reply((await tick())!);
    await reply((await tick())!, { test_mode: false });
    expect((await view()).session.status).toBe('ENDED');
  });
  it('hết lease khi offline không phát lại CONTINUOUS đã xếp hàng, STOP mất phản hồi vẫn giữ TEST', async () => {
    const id = await active();
    await action(id, { action: 'CONTINUOUS', slot: 1 });
    now = new Date(now.getTime() + 40001);
    await tests.tick(false, async () => {
      throw new Error('offline');
    });
    expect((await tick())!.payload.action).toBe('STOP');
    now = new Date(now.getTime() + 6000);
    expect(await tick()).toBeNull();
    expect(await tick()).toBeNull();
    expect((await view()).session.status).toBe('ACTIVE');
    expect(sent.map((x) => x.payload.action)).not.toContain('CONTINUOUS 1');
  });
  it('gia hạn sau gián đoạn hủy lệnh tải chưa gửi trước khi scheduler kịp dừng', async () => {
    const id = await active();
    now = new Date(now.getTime() + 39000);
    await reply((await tick())!);
    expect((await action(id, { action: 'CONTINUOUS', slot: 1 })).statusCode).toBe(202);
    now = new Date(now.getTime() + 1001);
    expect((await owner('POST', `${base()}/${id}/keepalive`)).statusCode).toBe(200);
    const next = (await tick())!;
    expect(next.payload.action).toBe('STOP');
    expect(sent.map((x) => x.payload.action)).not.toContain('CONTINUOUS 1');
    expect((await view()).session.status).toBe('ACTIVE');
  });
  it('tài khoản bị khóa làm phiên dừng', async () => {
    await active();
    await db.query("UPDATE users SET status='DISABLED' WHERE id=$1", [fx.superAdminId]);
    expect((await tick())!.payload.action).toBe('STOP');
  });
  it('TEST OFF tại USB được đồng bộ về phiên web khi ESP báo đã thoát thật', async () => {
    await active();
    now = new Date(now.getTime() + 2001);
    const ping = (await tick())!;
    expect(ping.payload.action).toBe('KEEPALIVE');
    await reply(ping, { accepted: false, test_mode: false });
    expect((await view()).session.status).toBe('STOPPING');
    await reply((await tick())!, { test_mode: false });
    expect((await view()).session.status).toBe('ENDED');
  });
  it('đổi phạm vi quyền khỏi máy làm phiên dừng', async () => {
    await active();
    await db.query("UPDATE user_roles SET scope_type='MACHINE',scope_id=$2 WHERE user_id=$1", [
      fx.superAdminId,
      randomUUID(),
    ]);
    expect((await tick())!.payload.action).toBe('STOP');
  });
  it('publish không rõ kết quả không tự phát lại lệnh bơm', async () => {
    const id = await active();
    await action(id, { action: 'PRIME', slot: 1, durationMs: 30000 });
    const attempted: string[] = [];
    await tests.tick(true, async (frame) => {
      attempted.push(String(frame.payload.action));
      throw new Error('uncertain transport');
    });
    expect(attempted).toEqual(['PRIME 1 30000']);
    expect((await view()).session.status).toBe('ACTIVE');
    expect((await tick())!.payload.action).toBe('STOP');
    expect(sent.map((frame) => frame.payload.action)).not.toContain('PRIME 1 30000');
  });
  it('không đóng phiếu nạp hoặc đổi mode vòng qua TEST; cấu hình thời gian chờ thoát TEST', async () => {
    const refill = await db.query(
      "INSERT INTO refill_sessions (brand_id,machine_id,slot_id,performed_by,status) VALUES ($1,$2,$3,$4,'STARTED') RETURNING id",
      [fx.brandA, fx.machineId, fx.slots[0], fx.superAdminId],
    );
    await active(owner, token, { contextKind: 'REFILL', contextId: refill.rows[0].id });
    expect(
      (
        await owner('POST', `/refill-sessions/${refill.rows[0].id}/cancel`, {
          payload: { reason: 'Kết thúc ca thử thiết bị' },
        })
      ).statusCode,
    ).toBe(409);
    const headers = { 'x-reauth-token': await reauth(app, token, TEST_PASSWORD) };
    expect(
      (
        await owner('PUT', `/machines/${fx.machineId}/mode`, {
          headers,
          payload: { operatingMode: 'NORMAL' },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await owner('PUT', `/slots/${fx.slots[0]}/config`, {
          headers,
          payload: { actuatorRunMs: 250 },
        })
      ).statusCode,
    ).toBe(409);
  });
  it('thoát TEST từ phiếu bảo trì giữ mode và liên kết phiếu trước đó', async () => {
    const ticket = await db.query(
      "INSERT INTO maintenance_tickets (machine_id,ticket_number,category,severity,priority,status,assigned_to) VALUES ($1,$2,'REPAIR','HIGH','HIGH','IN_PROGRESS',$3) RETURNING id",
      [fx.machineId, `TEST-${randomUUID()}`, fx.superAdminId],
    );
    await db.query(
      "UPDATE machines SET operating_mode='MAINTENANCE',maintenance_ticket_id=$2 WHERE id=$1",
      [fx.machineId, ticket.rows[0].id],
    );
    const id = await active(owner, token, {
      contextKind: 'MAINTENANCE',
      contextId: ticket.rows[0].id,
    });
    await owner('POST', `${base()}/${id}/stop`);
    await reply((await tick())!);
    await reply((await tick())!, { test_mode: false });
    expect(
      (
        await db.query('SELECT operating_mode,maintenance_ticket_id FROM machines WHERE id=$1', [
          fx.machineId,
        ])
      ).rows[0],
    ).toMatchObject({ operating_mode: 'MAINTENANCE', maintenance_ticket_id: ticket.rows[0].id });
  });
  it('lệnh nằm hàng đợi quá 5 giây không được chạy muộn', async () => {
    const id = await active();
    await action(id, { action: 'CONTINUOUS', slot: 1 });
    now = new Date(now.getTime() + 5001);
    expect(await tick()).toBeNull();
    expect((await tick())!.payload.action).toBe('STOP');
    expect(sent.map((x) => x.payload.action)).not.toContain('CONTINUOUS 1');
  });
  it('ESP xác nhận TEST ON chậm hơn hạn khung lệnh vẫn mở được phiên', async () => {
    expect((await open()).statusCode).toBe(202);
    await reply((await tick())!, { test_mode: false });
    const enter = (await tick())!;
    expect(enter.payload.action).toBe('TEST ON');
    // Khung đã ký vẫn chỉ có hạn 5 giây: firmware từ chối hạn dài hơn 10 giây.
    expect(Date.parse(String(enter.payload.expires_at)) - now.getTime()).toBe(5000);
    now = new Date(now.getTime() + 14000);
    expect(await tick()).toBeNull();
    expect((await view()).session.status).toBe('STARTING');
    expect(await reply(enter)).toBe(true);
    expect((await view()).session.status).toBe('ACTIVE');
    expect((await tick())!.payload.action).toBe('KEEPALIVE');
  });
  it('TEST ON không có phản hồi sau 15 giây thì dừng phiên, phản hồi muộn bị bỏ qua', async () => {
    expect((await open()).statusCode).toBe(202);
    await reply((await tick())!, { test_mode: false });
    const enter = (await tick())!;
    now = new Date(now.getTime() + 15000);
    expect(await tick()).toBeNull();
    expect(await reply(enter)).toBe('IGNORED');
    expect((await view()).session.status).toBe('STOPPING');
    expect((await tick())!.payload.action).toBe('STOP');
  });
  it('lệnh bơm không phản hồi vẫn chỉ được chờ 5 giây', async () => {
    const id = await active();
    await action(id, { action: 'CONTINUOUS', slot: 1 });
    expect((await tick())!.payload.action).toBe('CONTINUOUS 1');
    now = new Date(now.getTime() + 5000);
    expect(await tick()).toBeNull();
    expect((await view()).session.status).toBe('ACTIVE');
    expect((await tick())!.payload.action).toBe('STOP');
  });
  it('gateway không nhận sai serial/sequence và ghi bản tin TEST vào monitor', async () => {
    const id = await active();
    await action(id, { action: 'SPRAY', slot: 1 });
    const frame = (await tick())!;
    expect(await reply(frame, { sequence: 999 })).toBe(false);
    const deliver = handlers.get('scentstation/+/test/result')!;
    await deliver(`scentstation/${fx.machineSerial}/test/result`, Buffer.from('{bad json'));
    const monitor = app.get(MqttClientAdapter).diagnostics(fx.machineSerial);
    expect(monitor.messages[0]?.status).toBe('REJECTED');
    await reply(frame);
  });
});
