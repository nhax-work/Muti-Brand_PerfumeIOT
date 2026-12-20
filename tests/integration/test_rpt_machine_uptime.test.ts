/**
 * FR-RPT-13 (ADR-0038 mục 6.1): thời gian chạy/ngừng và cảnh báo theo máy, dựng lại từ
 * `machine_status_histories` trên PostgreSQL thật.
 *
 * Mốc T0 là hai ngày trước, khoảng báo cáo `[T0, T0 + 8h)`:
 *   - M1 tồn tại từ trước khoảng, mất kết nối từ trước T0 → trạng thái đầu khoảng lấy từ trước `from`;
 *     có kết nối lại, bảo trì, vô hiệu hóa giữa khoảng.
 *   - M2 tạo giữa khoảng (T0 + 2h), chưa có dòng lịch sử nào trước `from`.
 *   - M3 gỡ giữa khoảng (T0 + 4h), không có dòng kết nối nào.
 *   - M4 gỡ trước khoảng, M5 tạo sau khoảng: không có mặt.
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
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let ops: PlatformStaff;
let asSuperAdmin: ReturnType<typeof asUser>;
let asOps: ReturnType<typeof asUser>;
let asBrandA: ReturnType<typeof asUser>;

const t0 = new Date(Math.floor((Date.now() - 2 * 24 * HOUR) / MINUTE) * MINUTE);
const at = (hours: number) => new Date(t0.getTime() + hours * HOUR);
const M = {
  m1: randomUUID(),
  m2: randomUUID(),
  m3: randomUUID(),
  m4: randomUUID(),
  m5: randomUUID(),
};
const ALL = Object.values(M);

async function insertMachine(
  id: string,
  createdAt: Date,
  opts: { status?: string; mode?: string; decommissionedAt?: Date } = {},
): Promise<void> {
  await raw.query(
    `INSERT INTO machines (id, location_id, serial_number, display_name, status, operating_mode,
                           firmware_version, created_at, decommissioned_at, decommission_reason)
     VALUES ($1, $2, $3, $4, $5::machine_connection_status, $6::machine_operating_mode, '0.1.0-test',
             $7, $8::timestamptz, CASE WHEN $8::timestamptz IS NULL THEN NULL ELSE 'MACHINE_REMOVED' END)`,
    [
      id,
      fx.locationId,
      `UPT-${id.slice(0, 8)}`,
      `Uptime ${id.slice(0, 4)}`,
      opts.status ?? 'ONLINE',
      opts.mode ?? 'NORMAL',
      createdAt,
      opts.decommissionedAt ?? null,
    ],
  );
}

async function connectionChange(id: string, when: Date, from: string | null, to: string) {
  await raw.query(
    `INSERT INTO machine_status_histories (machine_id, from_connection_status, to_connection_status,
                                           source, occurred_at)
     VALUES ($1, $2::machine_connection_status, $3::machine_connection_status, 'TEST', $4)`,
    [id, from, to, when],
  );
}

async function modeChange(id: string, when: Date, from: string, to: string) {
  await raw.query(
    `INSERT INTO machine_status_histories (machine_id, from_operating_mode, to_operating_mode,
                                           source, occurred_at)
     VALUES ($1, $2::machine_operating_mode, $3::machine_operating_mode, 'TEST', $4)`,
    [id, from, to, when],
  );
}

async function alert(id: string, severity: string, when: Date) {
  await raw.query(
    `INSERT INTO alerts (machine_id, type, severity, deduplication_key, title, first_occurred_at,
                         last_occurred_at)
     VALUES ($1, 'TEST', $2::alert_severity, $3, 'Uptime test', $4, $4)`,
    [id, severity, `uptime-${randomUUID()}`, when],
  );
}

async function ticket(id: string, when: Date) {
  await raw.query(
    `INSERT INTO maintenance_tickets (machine_id, ticket_number, category, severity, priority, created_at)
     VALUES ($1, $2, 'HARDWARE', 'WARNING', 'MEDIUM', $3)`,
    [id, `UPT-${randomUUID().slice(0, 12)}`, when],
  );
}

beforeAll(async () => {
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  ops = await seedPlatformStaff(raw, fx, 'OPERATIONS_STAFF', ['machine.view', 'report.platform']);

  // M1: ONLINE từ 10 ngày trước, mất kết nối 2h trước T0, có lại lúc T0+1h; bảo trì T0+3h → T0+4h;
  // vô hiệu hóa T0+5h → T0+6h.
  await insertMachine(M.m1, new Date(t0.getTime() - 10 * 24 * HOUR));
  await connectionChange(M.m1, new Date(t0.getTime() - 10 * 24 * HOUR), null, 'ONLINE');
  await connectionChange(M.m1, at(-2), 'ONLINE', 'OFFLINE');
  await connectionChange(M.m1, at(1), 'OFFLINE', 'ONLINE');
  await modeChange(M.m1, at(3), 'NORMAL', 'MAINTENANCE');
  await modeChange(M.m1, at(4), 'MAINTENANCE', 'NORMAL');
  await modeChange(M.m1, at(5), 'NORMAL', 'DISABLED');
  await modeChange(M.m1, at(6), 'DISABLED', 'NORMAL');
  await alert(M.m1, 'CRITICAL', at(1));
  await alert(M.m1, 'WARNING', at(2));
  await alert(M.m1, 'WARNING', at(-1)); // trước khoảng: không đếm
  await ticket(M.m1, at(3));
  await ticket(M.m1, at(9)); // sau khoảng: không đếm

  // M2: tạo lúc T0+2h, có kết nối lúc T0+3h.
  await insertMachine(M.m2, at(2));
  await connectionChange(M.m2, at(3), 'OFFLINE', 'ONLINE');

  // M3: gỡ lúc T0+4h; không có dòng kết nối nào → dùng trạng thái hiện tại ONLINE.
  await insertMachine(M.m3, new Date(t0.getTime() - 5 * 24 * HOUR), {
    mode: 'DISABLED',
    decommissionedAt: at(4),
  });
  await modeChange(M.m3, at(4), 'NORMAL', 'DISABLED');

  // M4 gỡ trước khoảng, M5 tạo sau khoảng.
  await insertMachine(M.m4, new Date(t0.getTime() - 5 * 24 * HOUR), {
    mode: 'DISABLED',
    decommissionedAt: at(-1),
  });
  await insertMachine(M.m5, at(9));

  app = await createTestApp();
  const token = async (email: string) => (await login(app, email, TEST_PASSWORD)).accessToken;
  asSuperAdmin = asUser(app, await token(fx.superAdminEmail));
  asOps = asUser(app, await token(ops.email));
  asBrandA = asUser(app, await token(fx.brandAdminAEmail));
});

afterAll(async () => {
  await app?.close();
  if (raw) {
    await raw.query(`DELETE FROM maintenance_tickets WHERE machine_id = ANY($1::uuid[])`, [ALL]);
    await raw.query(`DELETE FROM alerts WHERE machine_id = ANY($1::uuid[])`, [ALL]);
    await raw.query(`DELETE FROM machine_status_histories WHERE machine_id = ANY($1::uuid[])`, [
      ALL,
    ]);
    await purgeBottleEvents(raw);
    await raw.query(`DELETE FROM machines WHERE id = ANY($1::uuid[])`, [ALL]);
  }
  await ops?.cleanup();
  if (fx) await cleanupIsolationFixture(raw, fx);
  await raw?.end();
});

interface UptimeItem {
  machineId: string;
  periodMinutes: number;
  sellableMinutes: number;
  offlineMinutes: number;
  maintenanceMinutes: number;
  disabledMinutes: number;
  availabilityPercent: number | null;
  alertCounts: Record<string, number>;
  ticketCount: number;
  decommissionedAt: string | null;
}

function windowQuery(): string {
  return `from=${encodeURIComponent(t0.toISOString())}&to=${encodeURIComponent(at(8).toISOString())}&locationId=${fx.locationId}`;
}

async function report(): Promise<Map<string, UptimeItem>> {
  const res = await asSuperAdmin('GET', `/reports/machine-uptime?${windowQuery()}`);
  expect(res.statusCode, res.body).toBe(200);
  const body = res.json<{ from: string; to: string; items: UptimeItem[] }>();
  expect(body.from).toBe(t0.toISOString());
  expect(body.to).toBe(at(8).toISOString());
  return new Map(body.items.map((i) => [i.machineId, i]));
}

describe('Thời gian chạy/ngừng theo máy (FR-RPT-13)', () => {
  it('test_FR_RPT_13_state_before_from_and_outage_across_window — trạng thái đầu khoảng lấy từ trước from', async () => {
    const m1 = (await report()).get(M.m1);
    expect(m1).toMatchObject({
      periodMinutes: 480,
      offlineMinutes: 60,
      sellableMinutes: 300,
      maintenanceMinutes: 60,
      disabledMinutes: 60,
      availabilityPercent: 62.5,
      alertCounts: { INFO: 0, WARNING: 1, HIGH: 0, CRITICAL: 1 },
      ticketCount: 1,
      decommissionedAt: null,
    });
  });

  it('test_FR_RPT_13_machine_created_or_removed_mid_window — chỉ tính thời gian máy tồn tại', async () => {
    const items = await report();
    // M2: tồn tại 6h, mất kết nối 1h đầu (trạng thái trước lần đổi đầu tiên), bán được 5h.
    expect(items.get(M.m2)).toMatchObject({
      periodMinutes: 360,
      offlineMinutes: 60,
      sellableMinutes: 300,
      availabilityPercent: 83.3,
    });
    // M3: tồn tại 4h tới lúc gỡ, kết nối suốt thời gian đó.
    expect(items.get(M.m3)).toMatchObject({
      periodMinutes: 240,
      sellableMinutes: 240,
      disabledMinutes: 0,
      availabilityPercent: 100,
      decommissionedAt: at(4).toISOString(),
    });
    expect(items.has(M.m4)).toBe(false);
    expect(items.has(M.m5)).toBe(false);
  });

  it('test_FR_RPT_13_platform_only — Operations Staff xem được, Brand Admin bị từ chối', async () => {
    const opsRes = await asOps('GET', `/reports/machine-uptime?${windowQuery()}`);
    expect(opsRes.statusCode).toBe(200);
    const brandRes = await asBrandA('GET', `/reports/machine-uptime?${windowQuery()}`);
    expect(brandRes.statusCode).toBe(403);
  });

  it('test_FR_RPT_13_filters_and_defaults — lọc địa điểm, mặc định 30 ngày, from ≥ to bị từ chối', async () => {
    const other = await asSuperAdmin('GET', `/reports/machine-uptime?locationId=${randomUUID()}`);
    expect(other.statusCode).toBe(200);
    expect(other.json<{ items: unknown[] }>().items).toEqual([]);

    const def = await asSuperAdmin('GET', `/reports/machine-uptime?locationId=${fx.locationId}`);
    expect(def.statusCode).toBe(200);
    const body = def.json<{ from: string; to: string; items: UptimeItem[] }>();
    const span = new Date(body.to).getTime() - new Date(body.from).getTime();
    expect(span).toBe(30 * 24 * HOUR);
    expect(body.items.map((i) => i.machineId)).toEqual(expect.arrayContaining([M.m1, M.m2, M.m5]));

    const bad = await asSuperAdmin(
      'GET',
      `/reports/machine-uptime?from=${encodeURIComponent(at(8).toISOString())}&to=${encodeURIComponent(t0.toISOString())}`,
    );
    expect(bad.statusCode).toBe(400);
  });

  it('test_FR_RPT_13_future_to_is_capped_at_now — phần tương lai không tính là chạy hay ngừng', async () => {
    const future = new Date(Date.now() + 24 * HOUR).toISOString();
    const res = await asSuperAdmin(
      'GET',
      `/reports/machine-uptime?from=${encodeURIComponent(t0.toISOString())}&to=${encodeURIComponent(future)}&locationId=${fx.locationId}`,
    );
    expect(res.statusCode).toBe(200);
    const body = res.json<{ to: string; items: UptimeItem[] }>();
    expect(new Date(body.to).getTime()).toBeLessThanOrEqual(Date.now());
    const m3 = body.items.find((i) => i.machineId === M.m3);
    expect(m3?.periodMinutes).toBe(240);
  });
});
