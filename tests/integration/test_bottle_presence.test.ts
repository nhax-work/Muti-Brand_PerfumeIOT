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
  await db.query("UPDATE machines SET status='ONLINE' WHERE id=$1", [fx.machineId]);
});
afterAll(async () => {
  if (fx) await cleanupIsolationFixture(db, fx);
  if (app) await app.close();
  if (db) await db.end();
});

async function send(states?: string[]) {
  // Make the previous packet older even on machines with coarse wall-clock resolution.
  await db.query(
    "UPDATE sensor_readings SET received_at=received_at-interval '1 second' WHERE machine_id=$1",
    [fx.machineId],
  );
  const message = TelemetryMessage.parse({
    schema_version: 1,
    machine_serial: fx.machineSerial,
    ts: new Date().toISOString(),
    door_open: false,
    power_status: 'AC',
    slots: [1, 2, 3, 4, 5].map((slot) => ({
      slot_number: slot,
      actuator_status: 'IDLE',
      ...(states
        ? {
            bottle_presence: {
              state: states[slot - 1],
              sample_valid: states[slot - 1] !== 'UNKNOWN',
              sample_age_ms: states[slot - 1] === 'UNKNOWN' ? null : 0,
            },
          }
        : {}),
    })),
  });
  expect(await app.get(IotService).telemetry(message)).toBe(true);
}
async function bottles() {
  const response = await app.inject({
    method: 'GET',
    url: `/api/v1/kiosk/machines/${fx.machineSerial}/catalog`,
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{ bottles: { slotNumber: number; status: string }[] }>().bottles;
}

describe('Năm công tắc bình qua MQTT', () => {
  it('lưu đúng từng vị trí và không thay đổi chai/tồn kho đang gắn', async () => {
    const before = await db.query(
      'SELECT id,active_bottle_id FROM machine_slots WHERE machine_id=$1 ORDER BY slot_number',
      [fx.machineId],
    );
    const states = ['PRESENT', 'ABSENT', 'PRESENT', 'UNKNOWN', 'ABSENT'];
    await send(states);
    expect((await bottles()).map((b) => b.status)).toEqual(states);
    const readings = await db.query(
      "SELECT numeric_value FROM sensor_readings sr JOIN machine_slots s ON s.id=sr.slot_id WHERE sr.machine_id=$1 AND reading_type='BOTTLE_PRESENCE' ORDER BY s.slot_number",
      [fx.machineId],
    );
    expect(
      readings.rows.map((r) => (r.numeric_value === null ? null : Number(r.numeric_value))),
    ).toEqual([1, 0, 1, null, 0]);
    const after = await db.query(
      'SELECT id,active_bottle_id FROM machine_slots WHERE machine_id=$1 ORDER BY slot_number',
      [fx.machineId],
    );
    expect(after.rows).toEqual(before.rows);
  });
  it('không có dữ liệu, firmware cũ, dữ liệu cũ và offline đều là UNKNOWN', async () => {
    const unknown = ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN'];
    expect((await bottles()).map((b) => b.status)).toEqual(unknown);
    await send(['PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT']);
    await send();
    expect((await bottles()).map((b) => b.status)).toEqual(unknown);
    await send(['PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT']);
    await db.query(
      "UPDATE sensor_readings SET received_at=now()-interval '1 day' WHERE machine_id=$1",
      [fx.machineId],
    );
    expect((await bottles()).map((b) => b.status)).toEqual(unknown);
    await send(['PRESENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT']);
    await db.query("UPDATE machines SET status='OFFLINE' WHERE id=$1", [fx.machineId]);
    expect((await bottles()).map((b) => b.status)).toEqual(unknown);
  });
});
