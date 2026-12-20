/**
 * Đối chiếu bình theo slot trên PostgreSQL thật (FR-IOT-16, ADR-0062 mục 3).
 *
 * Fixture: một máy ONLINE, năm slot đều có chai lắp từ đầu kỳ hạn, liều 0,12 ml. Test ghi thêm số đo
 * BOTTLE_PRESENCE và lượt xịt rồi đọc `GET /machines/{id}/slot-reconciliation`.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

interface Item {
  slotId: string;
  slotNumber: number;
  systemHasBottle: boolean;
  bottle: { bottleId: string; identifier: string; productName: string | null } | null;
  reportedPresence: 'PRESENT' | 'ABSENT' | 'UNKNOWN';
  reportedAt: string | null;
  result: 'MATCH' | 'MISMATCH' | 'UNKNOWN';
  customerDispenseCount: number;
  testDispenseCount: number;
  customerDispensedMl: number;
  testDispensedMl: number;
  remainingMl: number | null;
}

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let asSuper: ReturnType<typeof asUser>;
let asBrandA: ReturnType<typeof asUser>;
const commands: string[] = [];

beforeAll(async () => {
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  app = await createTestApp();
  asSuper = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  asBrandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);

  const presence = async (slotIndex: number, value: 0 | 1 | null, ageSec = 0) => {
    await raw.query(
      `INSERT INTO sensor_readings (machine_id, slot_id, reading_type, numeric_value, measured_at,
                                    received_at)
       VALUES ($1, $2, 'BOTTLE_PRESENCE', $3, now() - make_interval(secs => $4),
               now() - make_interval(secs => $4))`,
      [fx.machineId, fx.slots[slotIndex], value, ageSec],
    );
  };
  // Slot 1: có chai, máy báo có bình. Bản cũ hơn báo không có bình — chỉ bản mới nhất được tính.
  await presence(0, 0, 30);
  await presence(0, 1);
  // Slot 2: có chai, máy báo không có bình.
  await presence(1, 0);
  // Slot 3: hệ thống không có chai, máy báo không có bình.
  await raw.query(`UPDATE machine_slots SET active_bottle_id = NULL WHERE id = $1`, [fx.slots[2]]);
  await presence(2, 0);
  // Slot 4: bản tin quá MACHINE_OFFLINE_SEC (90 giây).
  await presence(3, 1, 600);
  // Slot 5: chưa có bản tin BOTTLE_PRESENCE nào.

  const spray = async (
    type: 'CUSTOMER' | 'DIAGNOSTIC',
    success: boolean,
    executedAt = 'now()',
  ): Promise<void> => {
    const id = randomUUID();
    commands.push(id);
    await raw.query(
      `INSERT INTO dispense_commands (id, machine_id, slot_id, command_type, command_token,
                                      signature, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'x', $6, now() + interval '1 minute')`,
      [id, fx.machineId, fx.slots[0], type, `rec-${id}`, success ? 'SUCCEEDED' : 'FAILED'],
    );
    await raw.query(
      `INSERT INTO dispense_results (command_id, success, failure_code, executed_at)
       VALUES ($1, $2, $3, ${executedAt})`,
      [id, success, success ? null : 'ACTUATOR_FAULT'],
    );
  };
  await spray('CUSTOMER', true);
  await spray('CUSTOMER', true);
  await spray('DIAGNOSTIC', true);
  await spray('CUSTOMER', false);
  // Trước lúc lắp chai đang lắp: thuộc chai trước, không tính.
  await spray('CUSTOMER', true, `'2000-01-01T00:00:00Z'`);
});

afterAll(async () => {
  await app?.close();
  if (commands.length) {
    await raw.query(`DELETE FROM dispense_results WHERE command_id = ANY($1)`, [commands]);
    await raw.query(`DELETE FROM dispense_commands WHERE id = ANY($1)`, [commands]);
  }
  if (fx) await cleanupIsolationFixture(raw, fx);
  await raw?.end();
});

async function reconcile(): Promise<Item[]> {
  const res = await asSuper('GET', `/machines/${fx.machineId}/slot-reconciliation`);
  expect(res.statusCode).toBe(200);
  return res.json<Item[]>();
}

describe('Đối chiếu bình theo slot (FR-IOT-16, ADR-0062 mục 3)', () => {
  it('test_FR_IOT_16_compares_system_bottle_with_reported_presence', async () => {
    const items = await reconcile();
    expect(items.map((i) => i.slotNumber)).toEqual([1, 2, 3, 4, 5]);
    const [s1, s2, s3, s4, s5] = items;

    expect(s1).toMatchObject({
      systemHasBottle: true,
      reportedPresence: 'PRESENT',
      result: 'MATCH',
      remainingMl: 48,
    });
    expect(s1!.bottle).toMatchObject({ bottleId: fx.bottles[0] });
    expect(s1!.reportedAt).not.toBeNull();

    expect(s2).toMatchObject({
      systemHasBottle: true,
      reportedPresence: 'ABSENT',
      result: 'MISMATCH',
    });
    expect(s3).toMatchObject({
      systemHasBottle: false,
      bottle: null,
      reportedPresence: 'ABSENT',
      result: 'MATCH',
      remainingMl: null,
    });
    // Bản tin cũ vẫn hiện thời điểm đo nhưng không được tin.
    expect(s4).toMatchObject({ reportedPresence: 'UNKNOWN', result: 'UNKNOWN' });
    expect(s4!.reportedAt).not.toBeNull();
    expect(s5).toMatchObject({ reportedPresence: 'UNKNOWN', reportedAt: null, result: 'UNKNOWN' });
  });

  it('test_FR_IOT_16_counts_successful_dispenses_of_current_bottle_split_by_type', async () => {
    const [s1, s2] = await reconcile();
    expect(s1).toMatchObject({
      customerDispenseCount: 2,
      testDispenseCount: 1,
      customerDispensedMl: 0.24,
      testDispensedMl: 0.12,
    });
    expect(s2).toMatchObject({ customerDispenseCount: 0, testDispenseCount: 0 });
  });

  it('test_FR_IOT_16_offline_machine_reports_unknown', async () => {
    await raw.query(`UPDATE machines SET status = 'OFFLINE' WHERE id = $1`, [fx.machineId]);
    try {
      const items = await reconcile();
      expect(items.every((i) => i.reportedPresence === 'UNKNOWN' && i.result === 'UNKNOWN')).toBe(
        true,
      );
    } finally {
      await raw.query(`UPDATE machines SET status = 'ONLINE' WHERE id = $1`, [fx.machineId]);
    }
  });

  it('test_FR_IOT_16_platform_only', async () => {
    const brand = await asBrandA('GET', `/machines/${fx.machineId}/slot-reconciliation`);
    expect(brand.statusCode).toBe(403);

    const missing = await asSuper('GET', `/machines/${randomUUID()}/slot-reconciliation`);
    expect(missing.statusCode).toBe(404);
  });
});
