/**
 * Phiếu bảo hành trên PostgreSQL thật (FR-MNT-20, ADR-0038 mục 2):
 *   - phiếu WARRANTY có thể tạo không cần nhà cung cấp; phiếu khác không có trường bảo hành (ADR-0052);
 *   - nhóm phiếu của hệ thống không tạo tay được;
 *   - gửi bảo hành chuyển phiếu sang WAITING_PART, không đổi chế độ máy;
 *   - vòng đời, checklist và chặn về NORMAL như phiếu thường.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let opsStaff: PlatformStaff;
let inventoryStaff: PlatformStaff;
let opsToken: string;
let ops: ReturnType<typeof asUser>;
let inventory: ReturnType<typeof asUser>;

const PROVIDER = 'Công ty TNHH Thiết bị Bơm Việt';

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  opsStaff = await seedPlatformStaff(client, fx, 'OPERATIONS_STAFF', [
    'machine.view',
    'machine.operate',
    'maintenance.handle',
  ]);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  opsToken = (await login(app, opsStaff.email, TEST_PASSWORD)).accessToken;
  ops = asUser(app, opsToken);
  inventory = asUser(app, (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken);
}, 60_000);

afterEach(async () => {
  await client.query(
    `UPDATE machines SET operating_mode = 'NORMAL', maintenance_ticket_id = NULL WHERE id = $1`,
    [fx.machineId],
  );
  await client.query(
    `DELETE FROM maintenance_activities
      WHERE ticket_id IN (SELECT id FROM maintenance_tickets WHERE machine_id = $1)`,
    [fx.machineId],
  );
  await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM machine_status_histories WHERE machine_id = $1`, [fx.machineId]);
});

afterAll(async () => {
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await opsStaff.cleanup();
  await app.close();
  await client.end();
});

interface TicketBody {
  id: string;
  status: string;
  category: string;
  warrantyProvider?: string | null;
  warrantyReference?: string | null;
}

const create = (extra: Record<string, unknown>) =>
  ops('POST', '/maintenance-tickets', {
    payload: { machineId: fx.machineId, severity: 'HIGH', priority: 'HIGH', ...extra },
  });

async function createWarranty(extra: Record<string, unknown> = {}): Promise<string> {
  const res = await create({ category: 'WARRANTY', warrantyProvider: PROVIDER, ...extra });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<TicketBody>().id;
}

const sendToWarranty = (id: string, payload: Record<string, unknown> = {}) =>
  ops('POST', `/maintenance-tickets/${id}/warranty`, { payload });
const start = (id: string) => ops('POST', `/maintenance-tickets/${id}/start`);
const resolve = async (id: string) => {
  const ticket = (await ops('GET', `/maintenance-tickets/${id}`)).json();
  if (['OPEN', 'ASSIGNED', 'REOPENED', 'WAITING_PART'].includes(ticket.status)) await start(id);
  return ops('POST', `/maintenance-tickets/${id}/resolve`, {
    payload: { diagnosis: 'Bơm hỏng', correctiveAction: 'Lắp bơm nhà cung cấp đổi bảo hành' },
  });
};
const postTest = (id: string) =>
  ops('POST', `/maintenance-tickets/${id}/post-test`, {
    payload: { machineTestConfirmed: true, checklistCompleted: true, result: 'PASS' },
  });

async function setNormal() {
  return ops('PUT', `/machines/${fx.machineId}/mode`, {
    payload: { operatingMode: 'NORMAL' },
    headers: { 'x-reauth-token': await reauth(app, opsToken, TEST_PASSWORD) },
  });
}

async function operatingMode(): Promise<string> {
  const { rows } = await client.query<{ operating_mode: string }>(
    `SELECT operating_mode FROM machines WHERE id = $1`,
    [fx.machineId],
  );
  return rows[0]!.operating_mode;
}

describe('Tạo phiếu bảo hành (FR-MNT-20)', () => {
  it('test_FR_MNT_20_create_warranty_ticket — có nhà cung cấp, mã bảo hành nhập sau được', async () => {
    const res = await create({ category: 'WARRANTY', warrantyProvider: `  ${PROVIDER}  ` });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json<TicketBody>()).toMatchObject({
      category: 'WARRANTY',
      // Máy có người phụ trách nên phiếu tự giao (ADR-0066, ADR-0070).
      status: 'ASSIGNED',
      warrantyProvider: PROVIDER,
    });
    expect(res.json<TicketBody>().warrantyReference ?? null).toBeNull();

    const withRef = await create({
      category: 'WARRANTY',
      warrantyProvider: PROVIDER,
      warrantyReference: 'BH-2026-001',
    });
    expect(withRef.statusCode, withRef.body).toBe(201);
    expect(withRef.json<TicketBody>().warrantyReference).toBe('BH-2026-001');
  });

  it('test_FR_MNT_20_warranty_optional_provider — tạo phiếu không cần hai trường bảo hành', async () => {
    for (const extra of [{}, { warrantyProvider: '   ' }, { warrantyReference: 'BH-1' }]) {
      const res = await create({ category: 'WARRANTY', ...extra });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json<TicketBody>().warrantyProvider ?? null).toBeNull();
    }
  });

  it('test_FR_MNT_20_other_ticket_rejects_warranty_fields — phiếu khác gửi trường bảo hành bị từ chối', async () => {
    for (const extra of [{ warrantyProvider: PROVIDER }, { warrantyReference: 'BH-1' }]) {
      const res = await create({ category: 'REPAIR', ...extra });
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    // Phiếu thường vẫn tạo được, nhóm cũ nhập tự do vẫn nhận.
    expect((await create({ category: 'REPAIR' })).statusCode).toBe(201);
    expect((await create({ category: 'Vòi xịt nghẹt' })).statusCode).toBe(201);
  });

  it('test_FR_MNT_20_system_category_rejected — nhóm phiếu của hệ thống không tạo tay được', async () => {
    for (const category of [
      'PERIODIC_INSPECTION',
      'CONSECUTIVE_DISPENSE_FAILURES',
      'ACTUATOR_FAULT',
      'MACHINE_OFFLINE',
    ]) {
      const res = await create({ category });
      expect(res.statusCode, `${category}: ${res.body}`).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('test_FR_MNT_20_db_enforces_warranty_fields — CHECK ở CSDL chặn ghi thẳng sai quy tắc', async () => {
    const insert = (category: string, provider: string | null, reference: string | null) =>
      client.query(
        `INSERT INTO maintenance_tickets (machine_id, ticket_number, category, severity, priority,
                                          warranty_provider, warranty_reference)
         VALUES ($1, $2, $3, 'HIGH', 'HIGH', $4, $5)`,
        [fx.machineId, `TEST-${randomUUID()}`, category, provider, reference],
      );
    await expect(insert('WARRANTY', null, null)).resolves.toBeDefined();
    await expect(insert('REPAIR', PROVIDER, null)).rejects.toThrow(/chk_ticket_warranty_provider/);
    await expect(insert('REPAIR', null, 'BH-1')).rejects.toThrow(/chk_ticket_warranty_reference/);
  });
});

describe('Gửi bảo hành (FR-MNT-20)', () => {
  it('test_FR_MNT_20_send_to_warranty_waiting_part — phiếu chờ nhà cung cấp, ghi nhật ký, máy giữ chế độ', async () => {
    const id = await createWarranty();
    expect((await start(id)).statusCode).toBe(200);
    expect(await operatingMode()).toBe('MAINTENANCE');

    const res = await sendToWarranty(id, { warrantyReference: 'BH-2026-002' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<TicketBody>()).toMatchObject({
      status: 'WAITING_PART',
      warrantyProvider: PROVIDER,
      warrantyReference: 'BH-2026-002',
    });
    expect(await operatingMode()).toBe('MAINTENANCE');

    // Gọi lại khi đang chờ để sửa thông tin: giữ WAITING_PART.
    const again = await sendToWarranty(id, { warrantyReference: 'BH-2026-003' });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json<TicketBody>()).toMatchObject({
      status: 'WAITING_PART',
      warrantyProvider: PROVIDER,
      warrantyReference: 'BH-2026-003',
    });

    const { rows } = await client.query<{ from: string; to: string; notes: string }>(
      `SELECT from_status AS from, to_status AS to, notes FROM maintenance_activities
        WHERE ticket_id = $1 AND activity_type = 'WARRANTY_SENT' ORDER BY created_at`,
      [id],
    );
    expect(rows.map((r) => [r.from, r.to])).toEqual([
      ['IN_PROGRESS', 'WAITING_PART'],
      ['WAITING_PART', 'WAITING_PART'],
    ]);
    expect(rows[1]!.notes).toContain('BH-2026-003');

    const { rows: audit } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_logs
        WHERE target_id = $1 AND action = 'mnt.ticket.warranty_sent'`,
      [id],
    );
    expect(audit[0]!.n).toBe(2);
  });

  it('test_FR_MNT_20_warranty_lifecycle_checklist — chờ bảo hành vẫn chặn về NORMAL, PASS mới mở bán', async () => {
    const id = await createWarranty();
    await start(id);
    await sendToWarranty(id, { warrantyReference: 'BH-2026-004' });

    expect((await setNormal()).json()).toMatchObject({ code: 'MACHINE_IN_MAINTENANCE' });

    // Hàng về: mở lại tại máy, ghi kết quả, checklist PASS như phiếu thường.
    const resumed = await start(id);
    expect(resumed.statusCode, resumed.body).toBe(200);
    expect(resumed.json<TicketBody>().status).toBe('IN_PROGRESS');
    expect((await resolve(id)).statusCode).toBe(200);
    const passed = await postTest(id);
    expect(passed.statusCode, passed.body).toBe(200);
    expect(await operatingMode()).toBe('NORMAL');
  });

  it('test_FR_MNT_20_send_rejected_for_non_warranty — phiếu không phải bảo hành bị từ chối', async () => {
    const res = await create({ category: 'REPAIR' });
    const sent = await sendToWarranty(res.json<TicketBody>().id, { warrantyProvider: PROVIDER });
    expect(sent.statusCode, sent.body).toBe(400);
    expect(sent.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('test_FR_MNT_20_send_rejected_after_result — đã ghi kết quả hoặc đã PASS thì không gửi được', async () => {
    const id = await createWarranty();
    await start(id);
    await resolve(id);
    expect((await sendToWarranty(id)).statusCode).toBe(409);

    await postTest(id);
    expect((await sendToWarranty(id)).statusCode).toBe(409);
  });

  it('test_FR_MNT_20_send_requires_permission — người không có quyền bảo trì bị từ chối', async () => {
    const id = await createWarranty();
    const res = await inventory('POST', `/maintenance-tickets/${id}/warranty`, { payload: {} });
    expect(res.statusCode).toBe(403);
  });
});
