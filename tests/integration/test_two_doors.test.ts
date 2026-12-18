import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IotService } from '../../apps/api/src/modules/iot/iot.service.js';
import { TelemetryMessage } from '../../apps/api/src/modules/iot/iot.messages.js';
import { createTestApp } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let db: pg.Client;
let fx: IsolationFixture;
beforeAll(async () => {
  db = await openRawClient();
  fx = await seedIsolationFixture(db);
  app = await createTestApp();
}, 60000);
beforeEach(async () => {
  await db.query('DELETE FROM sensor_readings WHERE machine_id=$1', [fx.machineId]);
  await db.query("UPDATE machines SET status='ONLINE', operating_mode='NORMAL' WHERE id=$1", [
    fx.machineId,
  ]);
});
afterAll(async () => {
  await cleanupIsolationFixture(db, fx);
  await app.close();
  await db.end();
});

function message(first: boolean, second: boolean) {
  return {
    schema_version: 1,
    machine_serial: fx.machineSerial,
    ts: new Date().toISOString(),
    door_open: first || second,
    power_status: 'AC',
    door_alarm: {
      sensor_present: true,
      inputs_valid: true,
      authorized: false,
      buzzer_on: first || second,
      door_1_open: first,
      door_2_open: second,
    },
    slots: [{ slot_number: 1, actuator_status: 'IDLE' }],
  };
}
async function catalog() {
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/kiosk/machines/${fx.machineSerial}/catalog`,
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{
    operatingMode: string;
    doors: Array<{ doorNumber: number; status: string; measuredAt: string | null }>;
  }>();
}
async function send(first: boolean, second: boolean) {
  expect(await app.get(IotService).telemetry(TelemetryMessage.parse(message(first, second)))).toBe(
    true,
  );
}
describe('Hai cửa độc lập dùng chung còi', () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])('lưu và trả đúng cửa 1=%s cửa 2=%s', async (first, second) => {
    await send(first, second);
    const c = await catalog();
    expect(c.doors).toEqual([
      expect.objectContaining({ doorNumber: 1, status: first ? 'OPEN' : 'CLOSED' }),
      expect.objectContaining({ doorNumber: 2, status: second ? 'OPEN' : 'CLOSED' }),
    ]);
    expect(c.operatingMode).toBe(first || second ? 'MAINTENANCE' : 'NORMAL');
    const rows = await db.query(
      "SELECT reading_type, numeric_value FROM sensor_readings WHERE machine_id=$1 AND reading_type IN ('DOOR_1_OPEN','DOOR_2_OPEN') ORDER BY reading_type",
      [fx.machineId],
    );
    expect(rows.rows.map((r) => Number(r.numeric_value))).toEqual([Number(first), Number(second)]);
  });
  it('lỗi đọc không biến dữ liệu cũ thành trạng thái đã đóng', async () => {
    await send(false, false);
    const bad = message(true, true);
    bad.door_alarm.inputs_valid = false;
    await app.get(IotService).telemetry(TelemetryMessage.parse(bad));
    expect((await catalog()).doors.map((d) => d.status)).toEqual(['UNKNOWN', 'UNKNOWN']);
  });
  it.each([false, true])('chỉ lắp P10: cửa 1 chưa có dữ liệu, cửa 2 mở=%s', async (opened) => {
    const partial = TelemetryMessage.parse({
      ...message(false, opened),
      door_alarm: {
        sensor_present: true,
        inputs_valid: true,
        authorized: false,
        buzzer_on: opened,
        door_2_open: opened,
      },
    });
    await app.get(IotService).telemetry(partial);
    const c = await catalog();
    expect(c.doors.map((door) => door.status)).toEqual(['UNKNOWN', opened ? 'OPEN' : 'CLOSED']);
    expect(c.operatingMode).toBe(opened ? 'MAINTENANCE' : 'NORMAL');
  });
  it('backend cũ, dữ liệu quá cũ và máy offline không được suy thành cửa đóng', async () => {
    expect((await catalog()).doors.map((d) => d.status)).toEqual(['UNKNOWN', 'UNKNOWN']);
    await send(false, false);
    await db.query(
      "UPDATE sensor_readings SET received_at=now()-interval '1 day' WHERE machine_id=$1",
      [fx.machineId],
    );
    expect((await catalog()).doors.map((d) => d.status)).toEqual(['UNKNOWN', 'UNKNOWN']);
    await send(false, true);
    await db.query("UPDATE machines SET status='OFFLINE' WHERE id=$1", [fx.machineId]);
    expect((await catalog()).doors.map((d) => d.status)).toEqual(['UNKNOWN', 'UNKNOWN']);
  });
  it('không nhận aggregate cửa đóng trong khi cửa 2 báo mở', () => {
    const contradictory = message(false, true);
    contradictory.door_open = false;
    expect(TelemetryMessage.safeParse(contradictory).success).toBe(false);
  });
  it('payload firmware cũ thiếu từng cửa trả UNKNOWN thay vì đoán', async () => {
    await send(true, false);
    const old = TelemetryMessage.parse({
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: new Date().toISOString(),
      door_open: false,
      power_status: 'AC',
      door_alarm: { sensor_present: true, authorized: false, buzzer_on: false },
      slots: [],
    });
    await app.get(IotService).telemetry(old);
    expect((await catalog()).doors.map((d) => d.status)).toEqual(['UNKNOWN', 'UNKNOWN']);
  });
  it('bản tin mới không có door_alarm xóa xác nhận cũ của cả hai cửa', async () => {
    await send(false, false);
    const old = TelemetryMessage.parse({
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: new Date().toISOString(),
      door_open: false,
      power_status: 'AC',
      slots: [],
    });
    await app.get(IotService).telemetry(old);
    expect((await catalog()).doors.map((door) => door.status)).toEqual(['UNKNOWN', 'UNKNOWN']);
  });
});
