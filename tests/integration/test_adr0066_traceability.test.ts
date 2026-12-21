/**
 * ADR-0066 — truy vết chai và phân công theo máy.
 *
 * - FR-MCH-22: mỗi máy một nhân viên vận hành và một nhân viên kho phụ trách; việc của máy tự giao cho
 *   họ, không ai giao thủ công cho người khác, chỉ tự nhận việc chưa có người.
 * - FR-MCH-23: nhật ký rút, cắm lại, mở khóa và đóng phiếu nạp của từng slot; mở khóa kèm ảnh tem;
 *   tự xác nhận thì gắn cờ, báo thương hiệu và tự tạo yêu cầu trích camera.
 * - FR-USR-08: tạo nhân viên vận hành, nhân viên kho phải kèm CCCD; chỉ Super Admin xem, có ghi nhật ký.
 */
import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AlrService } from '../../apps/api/src/modules/alr/index.js';
import { IotService } from '../../apps/api/src/modules/iot/iot.service.js';
import { asUser, createTestApp, login } from './helpers/app.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';
import { openRawClient } from './helpers/db.js';
import { useTestSigningKey } from './helpers/kiosk-flow.js';
import { multipartForm, testImage } from './helpers/multipart.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';

type Presence = 'PRESENT' | 'ABSENT';

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let iot: IotService;
let alr: AlrService;
let ops: PlatformStaff;
let ops2: PlatformStaff;
let inventory: PlatformStaff;
let noIdentity: PlatformStaff;
let asSuper: ReturnType<typeof asUser>;
let asOps: ReturnType<typeof asUser>;
let asBrandA: ReturnType<typeof asUser>;
let asBrandB: ReturnType<typeof asUser>;
const createdUsers: string[] = [];

beforeAll(async () => {
  useTestSigningKey();
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  const opsPermissions = ['machine.view', 'machine.operate', 'maintenance.handle'];
  ops = await seedPlatformStaff(raw, fx, 'OPERATIONS_STAFF', opsPermissions);
  ops2 = await seedPlatformStaff(raw, fx, 'OPERATIONS_STAFF', opsPermissions);
  inventory = await seedPlatformStaff(raw, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  noIdentity = await seedPlatformStaff(raw, fx, 'OPERATIONS_STAFF', opsPermissions);
  await raw.query(`DELETE FROM staff_identity_documents WHERE user_id = $1`, [noIdentity.userId]);
  app = await createTestApp();
  iot = app.get(IotService);
  alr = app.get(AlrService);
  asSuper = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  asOps = asUser(app, (await login(app, ops.email, TEST_PASSWORD)).accessToken);
  asBrandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  asBrandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

afterAll(async () => {
  await app?.close();
  if (fx) {
    await raw.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
    await raw.query(`DELETE FROM sensor_readings WHERE machine_id = $1`, [fx.machineId]);
    for (const id of createdUsers) {
      await raw.query(`DELETE FROM staff_identity_documents WHERE user_id = $1`, [id]);
      await raw.query(`DELETE FROM user_roles WHERE user_id = $1`, [id]);
      await raw.query(`DELETE FROM users WHERE id = $1`, [id]);
    }
    await cleanupIsolationFixture(raw, fx);
    for (const staff of [ops, ops2, inventory, noIdentity]) await staff?.cleanup();
  }
  await raw?.end();
});

beforeEach(async () => {
  await purgeBottleEvents(raw);
  await raw.query(
    `DELETE FROM maintenance_activities
      WHERE ticket_id IN (SELECT id FROM maintenance_tickets WHERE machine_id = $1)`,
    [fx.machineId],
  );
  await raw.query(`UPDATE machines SET maintenance_ticket_id = NULL WHERE id = $1`, [fx.machineId]);
  await raw.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);
  await raw.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
  await raw.query(`DELETE FROM sensor_readings WHERE machine_id = $1`, [fx.machineId]);
  await raw.query(
    `UPDATE machine_slots SET bottle_check_required_at = NULL, last_bottle_presence = NULL
      WHERE machine_id = $1`,
    [fx.machineId],
  );
  await raw.query(
    `UPDATE machines SET operating_mode = 'NORMAL', status = 'ONLINE',
            operations_staff_id = NULL, inventory_staff_id = NULL
      WHERE id = $1`,
    [fx.machineId],
  );
  await raw.query(
    `DELETE FROM notifications WHERE type IN ('SLOT_BOTTLE_REMOVED', 'SLOT_BOTTLE_UNLOCKED')`,
  );
});

/** Bản tin telemetry: slot số `slotNumber` báo `state`. */
async function report(slotNumber: number, state: Presence): Promise<void> {
  const ok = await iot.telemetry({
    schema_version: 1,
    machine_serial: fx.machineSerial,
    ts: new Date().toISOString(),
    door_open: false,
    power_status: 'AC',
    slots: [
      {
        slot_number: slotNumber,
        actuator_status: 'IDLE',
        bottle_presence: { state, sample_valid: true, sample_age_ms: 10 },
      },
    ],
  });
  expect(ok).toBe(true);
}

async function events() {
  const { rows } = await raw.query<{
    id: string;
    kind: string;
    attribution: string;
    responsible_user_id: string | null;
    slot_rental_id: string | null;
    brand_id: string | null;
    operations_staff_id: string | null;
    self_confirmed: boolean | null;
  }>(
    `SELECT id, kind, attribution, responsible_user_id, slot_rental_id, brand_id,
            operations_staff_id, self_confirmed
       FROM slot_bottle_events WHERE slot_id = $1 ORDER BY occurred_at, created_at`,
    [fx.slots[0]],
  );
  return rows;
}

async function footageFor(eventId: string) {
  const { rows } = await raw.query<{ status: string; assigned_to: string | null }>(
    `SELECT status, assigned_to FROM footage_requests WHERE slot_bottle_event_id = $1`,
    [eventId],
  );
  return rows;
}

async function brandNotices(type: string) {
  const { rows } = await raw.query<{ brand_id: string }>(
    `SELECT DISTINCT brand_id FROM notifications WHERE type = $1`,
    [type],
  );
  return rows.map((r) => r.brand_id);
}

const setStaff = (body: Record<string, unknown>) =>
  asSuper('PUT', `/machines/${fx.machineId}/staff`, { payload: body });

const unlock = async (as = asOps, sealCode = fx.sealCodes[0]!, withPhoto = true) =>
  as('POST', `/slots/${fx.slots[0]}/bottle-check`, {
    ...multipartForm(
      { sealCode, note: 'Đã kiểm tem' },
      withPhoto ? { photo: { data: await testImage() } } : {},
    ),
  });

async function startRepair(assignee: string): Promise<string> {
  const id = randomUUID();
  await raw.query(
    `INSERT INTO maintenance_tickets (id, machine_id, ticket_number, category, severity, priority,
                                      status, assigned_to, started_at)
     VALUES ($1, $2, $3, 'PUMP', 'HIGH', 'HIGH', 'IN_PROGRESS', $4, now())`,
    [id, fx.machineId, `MT-${fx.runId}-${id.slice(0, 4)}`, assignee],
  );
  return id;
}

describe('Người phụ trách máy (FR-MCH-22)', () => {
  it('test_FR_MCH_22_set_staff_requires_role_and_identity', async () => {
    expect((await setStaff({ operationsStaffId: inventory.userId })).statusCode).toBe(400);
    expect((await setStaff({ inventoryStaffId: ops.userId })).statusCode).toBe(400);
    const noId = await setStaff({ operationsStaffId: noIdentity.userId });
    expect(noId.statusCode).toBe(409);
    expect(noId.json()).toMatchObject({ code: 'IDENTITY_DOCUMENT_REQUIRED' });

    const ok = await setStaff({
      operationsStaffId: ops.userId,
      inventoryStaffId: inventory.userId,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      operationsStaffId: ops.userId,
      inventoryStaffId: inventory.userId,
      operationsStaffName: 'Nhan su OPERATIONS_STAFF',
      inventoryStaffName: 'Nhan su INVENTORY_STAFF',
    });
    // Chỉ Super Admin đặt người phụ trách.
    const denied = await asOps('PUT', `/machines/${fx.machineId}/staff`, {
      payload: { operationsStaffId: ops.userId },
    });
    expect(denied.statusCode).toBe(403);
  });

  it('test_FR_MCH_22_auto_assign_by_role', async () => {
    await setStaff({ operationsStaffId: ops.userId, inventoryStaffId: inventory.userId });
    const raise = (type: string, key: string) =>
      alr.raiseAlert({
        machineId: fx.machineId,
        type,
        severity: 'WARNING',
        deduplicationKey: `${key}:${fx.runId}`,
        title: key,
      });
    await raise('SENSOR_FAULT', 'auto-ops');
    await raise('LOW_STOCK', 'auto-inv');
    const { rows } = await raw.query<{ type: string; assigned_to: string | null }>(
      `SELECT type, assigned_to FROM alerts WHERE machine_id = $1 ORDER BY type`,
      [fx.machineId],
    );
    expect(rows).toEqual([
      { type: 'LOW_STOCK', assigned_to: inventory.userId },
      { type: 'SENSOR_FAULT', assigned_to: ops.userId },
    ]);

    const ticket = await asSuper('POST', '/maintenance-tickets', {
      payload: {
        machineId: fx.machineId,
        category: 'PUMP',
        severity: 'HIGH',
        priority: 'HIGH',
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
    expect(ticket.statusCode, ticket.body).toBe(201);
    expect(ticket.json()).toMatchObject({ assignedTo: ops.userId });
  });

  it('test_FR_MCH_22_change_owner_moves_open_work', async () => {
    await setStaff({ operationsStaffId: ops.userId });
    const created = await asSuper('POST', '/maintenance-tickets', {
      payload: {
        machineId: fx.machineId,
        category: 'PUMP',
        severity: 'HIGH',
        priority: 'HIGH',
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
    const ticketId = created.json<{ id: string }>().id;
    // Phiếu đang làm thì giữ người đang làm.
    const inProgress = await startRepair(ops.userId);

    expect((await setStaff({ operationsStaffId: ops2.userId })).statusCode).toBe(200);
    const { rows } = await raw.query<{ id: string; assigned_to: string }>(
      `SELECT id, assigned_to FROM maintenance_tickets WHERE id = ANY($1::uuid[])`,
      [[ticketId, inProgress]],
    );
    const byId = new Map(rows.map((r) => [r.id, r.assigned_to]));
    expect(byId.get(ticketId)).toBe(ops2.userId);
    expect(byId.get(inProgress)).toBe(ops.userId);
    const audit = await raw.query(
      `SELECT 1 FROM audit_logs WHERE action = 'mch.machine.staff_updated' AND target_id = $1`,
      [fx.machineId],
    );
    expect(audit.rowCount).toBeGreaterThan(0);
  });

  it('test_FR_MCH_22_only_self_claim_unassigned', async () => {
    await raw.query(
      `INSERT INTO maintenance_tickets (machine_id, ticket_number, category, severity, priority, status)
       VALUES ($1, $2, 'PUMP', 'HIGH', 'HIGH', 'OPEN') RETURNING id`,
      [fx.machineId, `MT-${fx.runId}-claim`],
    );
    const { rows } = await raw.query<{ id: string }>(
      `SELECT id FROM maintenance_tickets WHERE ticket_number = $1`,
      [`MT-${fx.runId}-claim`],
    );
    const id = rows[0]!.id;
    const toOther = await asSuper('POST', `/maintenance-tickets/${id}/assign`, {
      payload: { assignedTo: ops.userId },
    });
    expect(toOther.statusCode).toBe(403);
    expect(toOther.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
    // Phiếu sinh lúc máy chưa có người; giao máy cho ops thì ops tự nhận được (ADR-0070).
    await raw.query(`UPDATE machines SET operations_staff_id = $1 WHERE id = $2`, [
      ops.userId,
      fx.machineId,
    ]);
    const mine = await asOps('POST', `/maintenance-tickets/${id}/assign`, {
      payload: { assignedTo: ops.userId },
    });
    expect(mine.statusCode, mine.body).toBe(200);
    // Người không phụ trách máy không thấy phiếu (ADR-0070); phiếu đã có người thì không nhận đè.
    const asOps2 = asUser(app, (await login(app, ops2.email, TEST_PASSWORD)).accessToken);
    const outside = await asOps2('POST', `/maintenance-tickets/${id}/assign`, {
      payload: { assignedTo: ops2.userId },
    });
    expect(outside.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
    const taken = await asSuper('POST', `/maintenance-tickets/${id}/assign`, {
      payload: { assignedTo: fx.superAdminId },
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: 'ALREADY_ASSIGNED' });
  });
});

describe('Nhật ký chai (FR-MCH-23)', () => {
  it('test_FR_MCH_23_unattributed_removal_logged_with_footage', async () => {
    await setStaff({ operationsStaffId: ops.userId });
    await report(1, 'PRESENT'); // mốc đầu tiên, không ghi sự kiện
    await report(1, 'ABSENT');
    await report(1, 'ABSENT'); // không đổi trạng thái thì không ghi thêm
    await report(1, 'PRESENT');
    const rows = await events();
    expect(rows.map((r) => [r.kind, r.attribution])).toEqual([
      ['REMOVED', 'UNATTRIBUTED'],
      ['REINSERTED', 'UNATTRIBUTED'],
    ]);
    expect(rows[0]).toMatchObject({
      responsible_user_id: null,
      slot_rental_id: fx.rentals[0],
      brand_id: fx.brandA,
      operations_staff_id: ops.userId,
    });
    expect(await footageFor(rows[0]!.id)).toEqual([{ status: 'OPEN', assigned_to: ops.userId }]);
  });

  it('test_FR_MCH_23_unlock_requires_photo_and_records_event', async () => {
    await setStaff({ operationsStaffId: ops.userId });
    await report(1, 'PRESENT');
    await report(1, 'ABSENT');
    await report(1, 'PRESENT');
    const noPhoto = await unlock(asOps, fx.sealCodes[0]!, false);
    expect(noPhoto.statusCode).toBe(400);

    const ok = await unlock();
    expect(ok.statusCode, ok.body).toBe(200);
    const unlocked = (await events()).find((e) => e.kind === 'UNLOCKED');
    expect(unlocked).toMatchObject({
      attribution: 'USER',
      responsible_user_id: ops.userId,
      self_confirmed: false,
    });
    // Không tự xác nhận thì không thêm yêu cầu trích hình cho lần mở khóa.
    expect(await footageFor(unlocked!.id)).toEqual([]);
    expect(await brandNotices('SLOT_BOTTLE_UNLOCKED')).toEqual([fx.brandA]);

    const list = await asSuper('GET', `/machines/${fx.machineId}/bottle-events`);
    expect(list.statusCode).toBe(200);
    const item = list
      .json<{
        items: { kind: string; sealPhotoUrl: string | null; responsibleName: string | null }[];
      }>()
      .items.find((e) => e.kind === 'UNLOCKED');
    expect(item?.responsibleName).toBe('Nhan su OPERATIONS_STAFF');
    expect(item?.sealPhotoUrl).toBeTruthy();
    const photo = await app.inject({ method: 'GET', url: `/api/v1${item!.sealPhotoUrl!}` });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers['content-type']).toContain('image/webp');
    const tampered = await app.inject({ method: 'GET', url: `/api/v1${item!.sealPhotoUrl!}x` });
    expect(tampered.statusCode).not.toBe(200);
  });

  it('test_FR_MCH_23_repair_removal_attributed_and_self_confirm_flagged', async () => {
    await setStaff({ operationsStaffId: ops2.userId });
    // Người sửa là Super Admin: ops không phụ trách máy thì không mở khóa được (ADR-0070).
    const ticketId = await startRepair(fx.superAdminId);
    await report(1, 'PRESENT');
    await report(1, 'ABSENT');
    await report(1, 'PRESENT');
    const removed = (await events()).find((e) => e.kind === 'REMOVED');
    expect(removed).toMatchObject({
      attribution: 'MAINTENANCE_TICKET',
      responsible_user_id: fx.superAdminId,
    });
    // Đang sửa: không cảnh báo BOTTLE_REMOVED nhưng thương hiệu vẫn được báo.
    const alerts = await raw.query(
      `SELECT 1 FROM alerts WHERE slot_id = $1 AND type = 'BOTTLE_REMOVED'`,
      [fx.slots[0]],
    );
    expect(alerts.rowCount).toBe(0);
    expect(await brandNotices('SLOT_BOTTLE_REMOVED')).toEqual([fx.brandA]);
    expect(await footageFor(removed!.id)).toEqual([]);

    // Người vừa rút tự mở khóa: được, nhưng gắn cờ, ghi WARNING và tự tạo yêu cầu trích hình.
    const ok = await unlock(asSuper);
    expect(ok.statusCode, ok.body).toBe(200);
    const unlocked = (await events()).find((e) => e.kind === 'UNLOCKED');
    expect(unlocked?.self_confirmed).toBe(true);
    // Người tự xác nhận không xử lý yêu cầu trích hình của chính mình: giao người phụ trách máy.
    expect(await footageFor(unlocked!.id)).toEqual([{ status: 'OPEN', assigned_to: ops2.userId }]);
    const audit = await raw.query<{ severity: string }>(
      `SELECT severity FROM audit_logs
        WHERE action = 'mch.slot.bottle_check_confirmed' AND target_id = $1
        ORDER BY occurred_at DESC LIMIT 1`,
      [fx.slots[0]],
    );
    expect(audit.rows[0]?.severity).toBe('WARNING');
    expect(ticketId).toBeTruthy();
  });

  it('test_FR_MCH_23_brand_sees_only_own_rental_history', async () => {
    await report(1, 'PRESENT');
    await report(1, 'ABSENT');
    const own = await asBrandA('GET', `/slot-rentals/${fx.rentals[0]}/bottle-events`);
    expect(own.statusCode, own.body).toBe(200);
    expect(own.json<{ items: { kind: string }[] }>().items.map((e) => e.kind)).toEqual(['REMOVED']);
    const other = await asBrandB('GET', `/slot-rentals/${fx.rentals[0]}/bottle-events`);
    expect([403, 404]).toContain(other.statusCode);
    // Thương hiệu không gọi được nhật ký toàn máy.
    expect((await asBrandA('GET', `/machines/${fx.machineId}/bottle-events`)).statusCode).toBe(403);
  });
});

describe('CCCD nhân viên (FR-USR-08)', () => {
  const createStaff = async (withIdentity: boolean, email: string) =>
    asSuper('POST', '/users', {
      ...multipartForm(
        {
          email,
          fullName: 'Nhân viên kho mới',
          role: 'INVENTORY_STAFF',
          ...(withIdentity
            ? { idNumber: '001203456789', idFullName: 'NGUYEN VAN KHO', consent: 'true' }
            : {}),
        },
        withIdentity
          ? {
              front: { data: await testImage('#111111') },
              back: { data: await testImage('#eeeeee') },
            }
          : {},
      ),
    });

  it('test_FR_USR_08_create_staff_requires_identity', async () => {
    const json = await asSuper('POST', '/users', {
      payload: {
        email: `kho-json.${fx.runId}@test.local`,
        fullName: 'Thiếu CCCD',
        role: 'INVENTORY_STAFF',
      },
    });
    expect(json.statusCode).toBe(409);
    expect(json.json()).toMatchObject({ code: 'IDENTITY_DOCUMENT_REQUIRED' });
  });

  it('test_FR_USR_08_identity_encrypted_viewed_by_super_admin_with_audit', async () => {
    const res = await createStaff(true, `kho.${fx.runId}@test.local`);
    expect(res.statusCode, res.body).toBe(201);
    const user = res.json<{
      id: string;
      hasIdentityDocument: boolean;
      identityNumberLast4: string;
    }>();
    createdUsers.push(user.id);
    expect(user).toMatchObject({ hasIdentityDocument: true, identityNumberLast4: '6789' });

    // Số CCCD và họ tên không nằm dạng rõ trong CSDL.
    const stored = await raw.query<{ n: Buffer; name: Buffer }>(
      `SELECT id_number_ciphertext AS n, full_name_ciphertext AS name
         FROM staff_identity_documents WHERE user_id = $1`,
      [user.id],
    );
    expect(stored.rows[0]!.n.toString('latin1')).not.toContain('001203456789');
    expect(stored.rows[0]!.name.toString('latin1')).not.toContain('NGUYEN VAN KHO');

    const view = await asSuper('GET', `/users/${user.id}/identity`);
    expect(view.statusCode, view.body).toBe(200);
    const identity = view.json<{ idNumber: string; fullName: string; frontUrl: string }>();
    expect(identity).toMatchObject({ idNumber: '001203456789', fullName: 'NGUYEN VAN KHO' });
    const front = await app.inject({ method: 'GET', url: `/api/v1${identity.frontUrl}` });
    expect(front.statusCode).toBe(200);
    const audit = await raw.query(
      `SELECT 1 FROM audit_logs WHERE action = 'usr.identity.viewed' AND target_id = $1`,
      [user.id],
    );
    expect(audit.rowCount).toBe(1);

    // Ngoài Super Admin không ai xem được, kể cả nhân viên vận hành.
    expect((await asOps('GET', `/users/${user.id}/identity`)).statusCode).toBe(403);
  });
});

describe('Nhật ký hệ thống hiện tên người làm (ADR-0066 mục 8)', () => {
  it('test_FR_AUD_10_actor_name_and_email_shown', async () => {
    await setStaff({ operationsStaffId: ops.userId });
    const res = await asSuper(
      'GET',
      `/audit-logs?action=mch.machine.staff_updated&targetId=${fx.machineId}`,
    );
    expect(res.statusCode, res.body).toBe(200);
    const items = res.json<{ items: { actorName: string | null; actorEmail: string | null }[] }>()
      .items;
    expect(items[0]).toMatchObject({ actorEmail: fx.superAdminEmail });
    expect(items[0]?.actorName).toBeTruthy();
  });
});
