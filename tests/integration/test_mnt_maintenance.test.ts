/**
 * Bảo trì trên PostgreSQL thật (ADR-0036, ADR-0037 mục 1):
 *   - mở phiếu đưa máy qua DRAINING; máy vào bảo trì nhờ phiếu thì tự mở bán khi phiếu đó và mọi phiếu
 *     khác đã PASS (ADR-0042);
 *   - về NORMAL cần PASS sau lần vào MAINTENANCE gần nhất (FR-MNT-12);
 *   - kiểm tra định kỳ cho mọi máy (FR-MNT-18, 19);
 *   - phiếu quá hạn và nâng mức cảnh báo (FR-ALR-14).
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AlrService } from '../../apps/api/src/modules/alr/index.js';
import { DspService } from '../../apps/api/src/modules/dsp/index.js';
import { MntService } from '../../apps/api/src/modules/mnt/index.js';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';
import { asUser, createTestApp, login, reauth } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { kioskFlow, useTestSigningKey } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  passMaintenance,
  releaseOpenOrders,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let flow: ReturnType<typeof kioskFlow>;
let mnt: MntService;
let alr: AlrService;
let dsp: DspService;
let opsStaff: PlatformStaff;
let inventoryStaff: PlatformStaff;
let opsToken: string;
let ops: ReturnType<typeof asUser>;
let superAdmin: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  useTestSigningKey();
  opsStaff = await seedPlatformStaff(client, fx, 'OPERATIONS_STAFF', [
    'machine.view',
    'machine.operate',
    'maintenance.handle',
  ]);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  flow = kioskFlow(app, client, fx);
  mnt = app.get(MntService);
  alr = app.get(AlrService);
  dsp = app.get(DspService);
  opsToken = (await login(app, opsStaff.email, TEST_PASSWORD)).accessToken;
  ops = asUser(app, opsToken);
  superAdmin = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

afterEach(async () => {
  await client.query(`DELETE FROM dispense_commands WHERE machine_id = $1`, [fx.machineId]);
  await releaseOpenOrders(client, fx.machineId);
  await client.query(
    `UPDATE orders SET status = 'FAILED' WHERE machine_id = $1 AND status IN ('PAID', 'DISPENSE_REQUESTED')`,
    [fx.machineId],
  );
  await client.query(
    `UPDATE machines
        SET operating_mode = 'NORMAL', maintenance_ticket_id = NULL,
            operations_staff_id = $2, periodic_maintenance_interval_days = 30,
            next_periodic_maintenance_at = now() + interval '30 days',
            last_periodic_maintenance_at = NULL, last_periodic_reminder_for = NULL
      WHERE id = $1`,
    // ADR-0068: nhân viên vận hành chỉ thao tác trên máy mình phụ trách.
    [fx.machineId, opsStaff.userId],
  );
  // Phiếu tự tạo từ cảnh báo (FR-ALR-13) trỏ tới cảnh báo — xóa trước.
  await client.query(
    `DELETE FROM maintenance_tickets
      WHERE source_alert_id IN (SELECT id FROM alerts WHERE machine_id = $1)`,
    [fx.machineId],
  );
  await client.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
  await client.query(
    `DELETE FROM maintenance_activities
      WHERE ticket_id IN (SELECT id FROM maintenance_tickets WHERE machine_id = $1)`,
    [fx.machineId],
  );
  await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM machine_status_histories WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM notifications WHERE recipient_user_id = ANY($1::uuid[])`, [
    [opsStaff.userId, inventoryStaff.userId, fx.superAdminId],
  ]);
});

afterAll(async () => {
  await flow.cleanup();
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await opsStaff.cleanup();
  await app.close();
  await client.end();
});

async function setMode(body: Record<string, unknown>) {
  return ops('PUT', `/machines/${fx.machineId}/mode`, {
    payload: body,
    headers: { 'x-reauth-token': await reauth(app, opsToken, TEST_PASSWORD) },
  });
}

async function machine() {
  const { rows } = await client.query<{
    operating_mode: string;
    maintenance_ticket_id: string | null;
    next_at: Date;
    last_at: Date | null;
  }>(
    `SELECT operating_mode, maintenance_ticket_id, next_periodic_maintenance_at AS next_at,
            last_periodic_maintenance_at AS last_at
       FROM machines WHERE id = $1`,
    [fx.machineId],
  );
  return rows[0]!;
}

async function createTicket(extra: Record<string, unknown> = {}): Promise<string> {
  const res = await ops('POST', '/maintenance-tickets', {
    payload: {
      machineId: fx.machineId,
      category: 'NOZZLE',
      severity: 'HIGH',
      priority: 'HIGH',
      ...extra,
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

const start = (id: string) => ops('POST', `/maintenance-tickets/${id}/start`);
const resolve = async (id: string) => {
  const ticket = (await ops('GET', `/maintenance-tickets/${id}`)).json();
  if (['OPEN', 'ASSIGNED', 'REOPENED', 'WAITING_PART'].includes(ticket.status)) await start(id);
  return ops('POST', `/maintenance-tickets/${id}/resolve`, {
    payload: { diagnosis: 'Vòi nghẹt', correctiveAction: 'Đã thay vòi' },
  });
};
const postTest = (id: string, result: 'PASS' | 'FAIL' = 'PASS') =>
  ops('POST', `/maintenance-tickets/${id}/post-test`, {
    payload: { machineTestConfirmed: true, checklistCompleted: true, result },
  });

async function finish(id: string): Promise<void> {
  const resolved = await resolve(id);
  expect(resolved.statusCode, resolved.body).toBe(200);
  const passed = await postTest(id);
  expect(passed.statusCode, passed.body).toBe(200);
}

async function notificationsOf(userId: string, type: string): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM notifications WHERE recipient_user_id = $1 AND type = $2`,
    [userId, type],
  );
  return rows[0]!.n;
}

describe('Mở phiếu bảo trì tại máy (FR-MNT-05, ADR-0037 mục 1.1)', () => {
  it('test_FR_MNT_05_start_ticket_drains_first — còn khách chờ xịt thì DRAINING, xong việc mới MAINTENANCE', async () => {
    await flow.paidOrder(0);
    const id = await createTicket();

    const res = await start(id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'IN_PROGRESS' });
    expect(await machine()).toMatchObject({
      operating_mode: 'DRAINING',
      maintenance_ticket_id: id,
    });

    await client.query(
      `UPDATE orders SET status = 'DISPENSED' WHERE machine_id = $1 AND status = 'PAID'`,
      [fx.machineId],
    );
    await dsp.completeDraining();
    expect(await machine()).toMatchObject({
      operating_mode: 'MAINTENANCE',
      maintenance_ticket_id: id,
    });
  });

  it('test_FR_MNT_06_kiosk_out_of_service_after_start — mở phiếu tại máy thì danh mục kiosk báo tạm ngưng ngay', async () => {
    const kioskMode = async () =>
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/kiosk/machines/${fx.machineSerial}/catalog`,
        })
      ).json<{ operatingMode: string }>().operatingMode;

    // Mới tạo phiếu thì máy vẫn bán (ADR-0037 mục 1.1).
    const id = await createTicket();
    expect(await kioskMode()).toBe('NORMAL');
    await start(id);
    expect(await kioskMode()).toBe('MAINTENANCE');
    await finish(id);
    expect(await kioskMode()).toBe('NORMAL');

    // Còn khách chờ xịt: DRAINING cũng phải che danh mục với khách mới.
    await flow.paidOrder(0);
    await start(await createTicket());
    expect(await kioskMode()).toBe('DRAINING');
  });

  it('test_FR_MNT_05_start_ticket_idle — máy rảnh vào MAINTENANCE ngay, PASS tự về NORMAL, lịch sử đúng contract', async () => {
    const id = await createTicket();
    await start(id);
    expect((await machine()).operating_mode).toBe('MAINTENANCE');

    await finish(id);
    expect(await machine()).toMatchObject({
      operating_mode: 'NORMAL',
      maintenance_ticket_id: null,
    });

    const { rows } = await client.query<{ to: string; source: string }>(
      `SELECT to_operating_mode AS to, source FROM machine_status_histories
        WHERE machine_id = $1 ORDER BY occurred_at`,
      [fx.machineId],
    );
    expect(rows).toEqual([
      { to: 'DRAINING', source: 'OPERATOR' },
      { to: 'MAINTENANCE', source: 'SYSTEM' },
      { to: 'NORMAL', source: 'OPERATOR' },
    ]);
  });

  it('test_FR_MNT_05_pass_while_draining — PASS khi máy còn DRAINING thì về NORMAL, không rơi vào MAINTENANCE', async () => {
    await flow.paidOrder(0);
    const id = await createTicket();
    await start(id);
    await finish(id);
    expect(await machine()).toMatchObject({
      operating_mode: 'NORMAL',
      maintenance_ticket_id: null,
    });
  });

  it('test_FR_MNT_04_start_only_unfinished — phiếu đã ghi kết quả hoặc đã PASS thì không mở lại được', async () => {
    const id = await createTicket();
    await resolve(id);
    expect((await start(id)).statusCode).toBe(409);
    await postTest(id);
    expect((await start(id)).statusCode).toBe(409);
    expect((await machine()).operating_mode).toBe('NORMAL');
  });

  it('test_FR_MNT_02_assign_operations_staff — chỉ tự nhận phiếu chưa có người; không giao cho người khác (ADR-0066)', async () => {
    const id = await createTicket();
    const claim = (as: typeof ops, assignedTo: string) =>
      as('POST', `/maintenance-tickets/${id}/assign`, { payload: { assignedTo } });
    // Super Admin không còn giao thủ công cho người khác.
    expect((await claim(superAdmin, opsStaff.userId)).statusCode).toBe(403);
    const ok = await claim(ops, opsStaff.userId);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ assignedTo: opsStaff.userId });
    // Phiếu đã có người thì người khác không nhận đè.
    expect((await claim(superAdmin, fx.superAdminId)).statusCode).toBe(409);
  });

  it('test_FR_MNT_14_maintenance_history — nhật ký phân công ghi tên nhân viên, không ghi ID', async () => {
    const id = await createTicket();
    await ops('POST', `/maintenance-tickets/${id}/assign`, {
      payload: { assignedTo: opsStaff.userId },
    });
    const activities = (await ops('GET', `/maintenance-tickets/${id}/activities`)).json<
      { activityType: string; notes: string }[]
    >();
    expect(activities.find((a) => a.activityType === 'ASSIGNED')?.notes).toBe(
      'Phân công cho nhân viên Nhan su OPERATIONS_STAFF',
    );
  });
});

describe('PASS tự mở bán khi máy vào bảo trì nhờ phiếu (ADR-0037 mục 1.1, ADR-0042)', () => {
  it('phiếu chưa mở tại máy không được ghi kết quả xử lý', async () => {
    const id = await createTicket();
    const res = await ops('POST', `/maintenance-tickets/${id}/resolve`, {
      payload: { diagnosis: 'Vòi nghẹt', correctiveAction: 'Thay vòi' },
    });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().details.messageKey).toBe('mnt.startRequired');
    // Máy có người phụ trách nên phiếu tự giao cho họ (ADR-0066, ADR-0068).
    expect((await ops('GET', `/maintenance-tickets/${id}`)).json().status).toBe('ASSIGNED');
    await start(id);
    expect((await ops('GET', `/maintenance-tickets/${id}`)).json().assignedTo).toBe(
      opsStaff.userId,
    );
  });
  it('test_FR_MNT_12_forced_maintenance_not_auto_restored — ép bảo trì rồi phiếu cũ PASS thì máy vẫn dừng', async () => {
    const id = await createTicket();
    await start(id);
    const forced = await setMode({ operatingMode: 'MAINTENANCE', force: true, reason: 'Chai vỡ' });
    expect(forced.statusCode, forced.body).toBe(200);
    expect((await machine()).maintenance_ticket_id).toBeNull();

    await finish(id);
    expect((await machine()).operating_mode).toBe('MAINTENANCE');

    // Đã có PASS sau lần vào MAINTENANCE: Operations Staff tự đưa về được.
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(200);
  });

  it('test_FR_MNT_12_other_unfinished_ticket — còn phiếu khác chưa xong thì không tự mở bán', async () => {
    const first = await createTicket();
    const second = await createTicket();
    await start(first);
    await client.query(`UPDATE maintenance_tickets SET status = 'WAITING_PART' WHERE id = $1`, [
      second,
    ]);
    await finish(first);
    expect((await machine()).operating_mode).toBe('MAINTENANCE');
    expect((await setMode({ operatingMode: 'NORMAL' })).json()).toMatchObject({
      code: 'MACHINE_IN_MAINTENANCE',
    });

    // ADR-0042: phiếu đưa máy vào bảo trì đã PASS, phiếu chưa xong cuối cùng PASS thì tự mở bán.
    await finish(second);
    expect(await machine()).toMatchObject({
      operating_mode: 'NORMAL',
      maintenance_ticket_id: null,
    });
  });

  it('test_FR_MNT_12_last_pass_restores — phiếu mới chưa bắt đầu chặn mở bán, PASS nó xong thì máy tự về NORMAL', async () => {
    const owner = await createTicket();
    await start(owner);
    // Như phiếu tự tạo từ cảnh báo trong lúc bảo trì: chưa ai bắt đầu.
    const later = await createTicket();
    await finish(owner);
    expect(await machine()).toMatchObject({
      operating_mode: 'MAINTENANCE',
      maintenance_ticket_id: owner,
    });

    await finish(later);
    expect((await machine()).operating_mode).toBe('NORMAL');
  });

  it('test_FR_MNT_12_owner_not_passed_keeps_maintenance — phiếu khác PASS trước phiếu đưa máy vào bảo trì thì máy vẫn dừng', async () => {
    const owner = await createTicket();
    await start(owner);
    const other = await createTicket();
    await finish(other);
    expect((await machine()).operating_mode).toBe('MAINTENANCE');

    await finish(owner);
    expect((await machine()).operating_mode).toBe('NORMAL');
  });

  it('test_FR_MNT_11_fail_keeps_maintenance — FAIL giữ máy trong bảo trì, phiếu quay lại xử lý', async () => {
    const id = await createTicket();
    await start(id);
    await resolve(id);
    expect((await postTest(id, 'FAIL')).json()).toMatchObject({ status: 'IN_PROGRESS' });
    expect(await machine()).toMatchObject({
      operating_mode: 'MAINTENANCE',
      maintenance_ticket_id: id,
    });
    await finish(id);
    expect((await machine()).operating_mode).toBe('NORMAL');
  });
  it('không hoàn tất checklist nếu chưa tự xác nhận đã test máy sau xử lý', async () => {
    const id = await createTicket();
    await start(id);
    await resolve(id);
    for (const confirmation of [{}, { machineTestConfirmed: false }]) {
      const result = await ops('POST', `/maintenance-tickets/${id}/post-test`, {
        payload: { ...confirmation, checklistCompleted: true, result: 'PASS' },
      });
      expect(result.statusCode).toBe(400);
    }
    expect((await postTest(id)).statusCode).toBe(200);
  });
});

describe('Tự tạo phiếu khi nhân viên tự chuyển máy sang bảo trì (FR-MNT-05 AC7, ADR-0050)', () => {
  async function tickets() {
    const { rows } = await client.query<{
      id: string;
      category: string;
      status: string;
      priority: string;
      description: string | null;
      assigned_to: string | null;
    }>(
      `SELECT id, category, status, priority, diagnosis AS description, assigned_to FROM maintenance_tickets
        WHERE machine_id = $1 ORDER BY created_at`,
      [fx.machineId],
    );
    return rows;
  }
  const activities = async (id: string) =>
    (
      await client.query<{ activity_type: string; to_status: string; actor_id: string }>(
        `SELECT activity_type, to_status, actor_id FROM maintenance_activities
          WHERE ticket_id = $1 ORDER BY created_at, activity_type`,
        [id],
      )
    ).rows;

  it('test_FR_MNT_05_operator_mode_creates_ticket — chuyển bằng nút tự tạo phiếu, PASS thì máy tự mở bán lại', async () => {
    const res = await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra vòi' });
    expect(res.statusCode, res.body).toBe(200);
    const [ticket, ...rest] = await tickets();
    expect(rest).toEqual([]);
    expect(ticket).toMatchObject({
      category: 'OPERATOR_MAINTENANCE',
      status: 'ASSIGNED',
      priority: 'MEDIUM',
      description: 'Kiểm tra vòi',
      assigned_to: opsStaff.userId,
    });
    expect(await machine()).toMatchObject({
      operating_mode: 'MAINTENANCE',
      maintenance_ticket_id: ticket!.id,
    });
    expect(await activities(ticket!.id)).toEqual([
      { activity_type: 'CREATED', to_status: 'ASSIGNED', actor_id: opsStaff.userId },
    ]);
    const audit = await client.query(
      `SELECT actor_id FROM audit_logs WHERE action = 'mnt.ticket.created' AND target_id = $1`,
      [ticket!.id],
    );
    expect(audit.rows).toEqual([{ actor_id: opsStaff.userId }]);

    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(409);
    expect((await start(ticket!.id)).statusCode).toBe(200);
    await finish(ticket!.id);
    expect(await machine()).toMatchObject({
      operating_mode: 'NORMAL',
      maintenance_ticket_id: null,
    });
  });

  it('test_FR_MNT_17_force_creates_ticket — ép bảo trì tạo phiếu ưu tiên cao, giao và báo người phụ trách máy', async () => {
    await client.query(`UPDATE machines SET operations_staff_id = $2 WHERE id = $1`, [
      fx.machineId,
      inventoryStaff.userId,
    ]);
    // Người ép không phụ trách máy nữa nên dùng Super Admin (ADR-0068).
    const superToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
    const res = await superAdmin('PUT', `/machines/${fx.machineId}/mode`, {
      payload: { operatingMode: 'MAINTENANCE', force: true, reason: 'Chai vỡ' },
      headers: { 'x-reauth-token': await reauth(app, superToken, TEST_PASSWORD) },
    });
    expect(res.statusCode, res.body).toBe(200);
    const [ticket, ...rest] = await tickets();
    expect(rest).toEqual([]);
    expect(ticket).toMatchObject({
      category: 'OPERATOR_MAINTENANCE',
      status: 'ASSIGNED',
      priority: 'HIGH',
      description: 'Chai vỡ',
      assigned_to: inventoryStaff.userId,
    });
    expect((await machine()).maintenance_ticket_id).toBe(ticket!.id);
    const notified = await client.query(
      `SELECT recipient_user_id FROM notifications
        WHERE type = 'MAINTENANCE_TICKET_ASSIGNED' AND reference_id = $1`,
      [ticket!.id],
    );
    expect(notified.rows).toEqual([{ recipient_user_id: inventoryStaff.userId }]);
  });

  it('test_FR_MNT_05_no_duplicate_ticket — bấm lại hoặc ép sau khi đã yêu cầu vẫn dùng phiếu cũ', async () => {
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    const [ticket] = await tickets();
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Bấm lại' });
    await setMode({ operatingMode: 'MAINTENANCE', force: true, reason: 'Ép' });
    expect((await tickets()).map((row) => row.id)).toEqual([ticket!.id]);
    expect((await machine()).maintenance_ticket_id).toBe(ticket!.id);
  });

  it('test_FR_MNT_05_open_ticket_reused — máy đã có phiếu khác chưa xong thì không tạo thêm', async () => {
    const id = await createTicket();
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    expect((await tickets()).map((row) => row.id)).toEqual([id]);
    expect((await machine()).maintenance_ticket_id).toBeNull();
  });

  it('test_FR_MNT_05_stuck_machine_gets_ticket — máy đang bảo trì mà không có phiếu: bấm bảo trì lần nữa thì có phiếu', async () => {
    await client.query(`UPDATE machines SET operating_mode = 'MAINTENANCE' WHERE id = $1`, [
      fx.machineId,
    ]);
    const res = await setMode({ operatingMode: 'MAINTENANCE', reason: 'Gỡ kẹt' });
    expect(res.statusCode, res.body).toBe(200);
    const [ticket] = await tickets();
    expect(await machine()).toMatchObject({
      operating_mode: 'MAINTENANCE',
      maintenance_ticket_id: ticket!.id,
    });
    await finish(ticket!.id);
    expect((await machine()).operating_mode).toBe('NORMAL');
  });

  it('test_FR_MNT_05_cancel_draining_closes_ticket — rút yêu cầu khi máy còn DRAINING thì phiếu tự đóng', async () => {
    await flow.paidOrder(0);
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    expect((await machine()).operating_mode).toBe('DRAINING');
    const res = await setMode({ operatingMode: 'NORMAL' });
    expect(res.statusCode, res.body).toBe(200);
    const [ticket] = await tickets();
    expect(ticket).toMatchObject({ category: 'OPERATOR_MAINTENANCE', status: 'CLOSED' });
    expect((await activities(ticket!.id)).map((row) => row.activity_type).sort()).toEqual([
      'CANCELLED',
      'CREATED',
    ]);
    expect(await machine()).toMatchObject({
      operating_mode: 'NORMAL',
      maintenance_ticket_id: null,
    });
  });

  it('test_FR_MNT_05_cancel_draining_keeps_started — phiếu đã có người làm thì không tự đóng, vẫn chặn mở bán', async () => {
    await flow.paidOrder(0);
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    const [ticket] = await tickets();
    expect((await start(ticket!.id)).statusCode).toBe(200);
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(409);
    expect((await tickets())[0]!.status).toBe('IN_PROGRESS');
  });
});

describe('Về NORMAL cần PASS sau lần vào MAINTENANCE gần nhất (FR-MNT-12, ADR-0037 mục 1.3)', () => {
  it('test_FR_MNT_12_restore_normal — không có phiếu nào thì bị chặn, kể cả khi đi vòng qua DISABLED', async () => {
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    expect((await machine()).operating_mode).toBe('MAINTENANCE');
    // Bỏ phiếu tự tạo (ADR-0050) để chỉ còn điều kiện "đã vào bảo trì mà chưa có PASS", như dữ liệu cũ.
    await client.query(`UPDATE machines SET maintenance_ticket_id = NULL WHERE id = $1`, [
      fx.machineId,
    ]);
    await client.query(
      `DELETE FROM maintenance_activities
        WHERE ticket_id IN (SELECT id FROM maintenance_tickets WHERE machine_id = $1)`,
      [fx.machineId],
    );
    await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);

    const direct = await setMode({ operatingMode: 'NORMAL' });
    expect(direct.statusCode).toBe(409);
    expect(direct.json()).toMatchObject({ code: 'MACHINE_IN_MAINTENANCE' });

    expect((await setMode({ operatingMode: 'DISABLED', reason: 'Tạm tắt' })).statusCode).toBe(200);
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(409);

    await passMaintenance(client, fx);
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(200);
  });

  it('test_FR_MNT_12_old_pass_not_reusable — PASS của lần trước không dùng được cho lần bảo trì sau', async () => {
    await passMaintenance(client, fx);
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(409);
  });

  it('test_FR_MNT_12_pass_not_resubmittable — gửi lại PASS hay ghi lại kết quả cho phiếu đã PASS bị từ chối', async () => {
    const id = await createTicket();
    await finish(id);
    const before = await client.query<{ at: Date }>(
      `SELECT post_tested_at AS at FROM maintenance_tickets WHERE id = $1`,
      [id],
    );
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });

    expect((await postTest(id)).statusCode).toBe(409);
    expect((await resolve(id)).statusCode).toBe(409);
    const after = await client.query<{ at: Date }>(
      `SELECT post_tested_at AS at FROM maintenance_tickets WHERE id = $1`,
      [id],
    );
    expect(after.rows[0]!.at).toEqual(before.rows[0]!.at);
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(409);
  });

  it('test_FR_MNT_13_close_without_result — chưa ghi kết quả xử lý thì không PASS được', async () => {
    const id = await createTicket({ description: 'Nghi nghẹt vòi' });
    expect((await postTest(id)).statusCode).toBe(400);
  });

  it('test_FR_MNT_12_draining_needs_no_pass — máy mới chỉ DRAINING thì về NORMAL được', async () => {
    await flow.paidOrder(0);
    await setMode({ operatingMode: 'MAINTENANCE', reason: 'Kiểm tra' });
    expect((await machine()).operating_mode).toBe('DRAINING');
    expect((await setMode({ operatingMode: 'NORMAL' })).statusCode).toBe(200);
  });
});

describe('Đạt kiểm tra sau bảo trì phải thấy đủ bình (FR-MNT-21, ADR-0065 mục 4)', () => {
  /** Bản tin công tắc bình của slot thứ `index` (0 là slot số 1), cũ `ageSec` giây tính tới lúc máy chủ nhận. */
  const presence = (index: number, value: 0 | 1, ageSec = 0) =>
    client.query(
      `INSERT INTO sensor_readings (machine_id, slot_id, reading_type, numeric_value, measured_at,
                                    received_at)
       VALUES ($1, $2, 'BOTTLE_PRESENCE', $3, now() - make_interval(secs => $4),
               now() - make_interval(secs => $4))`,
      [fx.machineId, fx.slots[index], value, ageSec],
    );

  afterEach(async () => {
    await client.query(
      `DELETE FROM sensor_readings WHERE machine_id = $1 AND reading_type = 'BOTTLE_PRESENCE'`,
      [fx.machineId],
    );
  });

  it('test_FR_MNT_21_pass_requires_bottles_present — slot có chai mà công tắc báo không có bình thì không đạt', async () => {
    const id = await createTicket();
    expect((await resolve(id)).statusCode).toBe(200);
    // Người sửa rút bình slot số 2 và chưa lắp lại.
    await presence(1, 0);

    const blocked = await postTest(id);
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect(blocked.json()).toMatchObject({ code: 'BOTTLE_NOT_DETECTED' });
    expect(blocked.json<{ message: string }>().message).toContain('#2');
    expect((await ops('GET', `/maintenance-tickets/${id}`)).json()).not.toMatchObject({
      postTestResult: 'PASS',
    });

    // Lắp lại bình: bản tin mới nhất báo có bình thì đạt được.
    await presence(1, 1);
    const passed = await postTest(id);
    expect(passed.statusCode, passed.body).toBe(200);
    expect(passed.json()).toMatchObject({ postTestResult: 'PASS' });
  });

  it('test_FR_MNT_21_unknown_presence_does_not_block — bản tin cũ (máy chưa xác nhận được) không chặn, như FR-INV-43', async () => {
    const id = await createTicket();
    expect((await resolve(id)).statusCode).toBe(200);
    await presence(1, 0, SPEC_CONSTRAINTS.MACHINE_OFFLINE_SEC + 60);
    const passed = await postTest(id);
    expect(passed.statusCode, passed.body).toBe(200);
  });

  it('test_FR_MNT_21_fail_not_blocked — ghi FAIL không cần đủ bình', async () => {
    const id = await createTicket();
    expect((await resolve(id)).statusCode).toBe(200);
    await presence(1, 0);
    const failed = await postTest(id, 'FAIL');
    expect(failed.statusCode, failed.body).toBe(200);
  });
});

describe('Vô hiệu hóa máy phải có lý do (FR-MCH-11, ADR-0065 mục 1)', () => {
  it('test_FR_MCH_11_disable_requires_reason — thiếu lý do trả REASON_REQUIRED, máy giữ nguyên chế độ', async () => {
    for (const reason of [undefined, '   ']) {
      const res = await setMode({ operatingMode: 'DISABLED', ...(reason ? { reason } : {}) });
      expect(res.statusCode, res.body).toBe(400);
      expect(res.json()).toMatchObject({ code: 'REASON_REQUIRED' });
    }
    expect(await machine()).toMatchObject({ operating_mode: 'NORMAL' });
    const ok = await setMode({ operatingMode: 'DISABLED', reason: 'Địa điểm đóng cửa' });
    expect(ok.statusCode, ok.body).toBe(200);
  });
});

describe('Ảnh bằng chứng bảo trì (FR-MNT-15, ADR-0036)', () => {
  async function upload(id: string, file: Buffer, token = opsToken) {
    const boundary = '----scentstation-test-boundary';
    return app.inject({
      method: 'POST',
      url: `/api/v1/maintenance-tickets/${id}/evidence?notes=${encodeURIComponent('Sau khi thay vòi')}`,
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        authorization: `Bearer ${token}`,
      },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\n` +
            'Content-Type: image/jpeg\r\n\r\n',
        ),
        file,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
  }

  it('test_FR_MNT_15_notes_images — lưu ảnh kèm ghi chú, kể cả sau khi PASS; từ chối tệp không phải ảnh và người không có quyền', async () => {
    const id = await createTicket();
    const photo = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 10, g: 90, b: 60 } },
    })
      .jpeg()
      .toBuffer();

    const ok = await upload(id, photo);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      activityType: 'EVIDENCE_UPLOADED',
      notes: 'Sau khi thay vòi',
      attachments: [{ contentType: 'image/webp' }],
    });
    expect((await upload(id, Buffer.from('không phải ảnh'))).statusCode).toBe(415);

    const inventoryToken = (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken;
    expect((await upload(id, photo, inventoryToken)).statusCode).toBe(403);

    // Web và app tải ảnh checklist sau khi gửi PASS.
    await finish(id);
    expect((await upload(id, photo)).statusCode).toBe(200);
    const activities = await ops('GET', `/maintenance-tickets/${id}/activities`);
    expect(
      activities
        .json<{ activityType: string }[]>()
        .filter((a) => a.activityType === 'EVIDENCE_UPLOADED'),
    ).toHaveLength(2);
  });
});

describe('Kiểm tra định kỳ (FR-MNT-18, FR-MNT-19)', () => {
  const setDue = (offsetMs: number) =>
    client.query(`UPDATE machines SET next_periodic_maintenance_at = $1 WHERE id = $2`, [
      new Date(Date.now() + offsetMs),
      fx.machineId,
    ]);

  async function periodicTickets() {
    const { rows } = await client.query<{
      id: string;
      status: string;
      assigned_to: string | null;
      due_at: Date;
    }>(
      `SELECT id, status, assigned_to, due_at FROM maintenance_tickets
        WHERE machine_id = $1 AND category = 'PERIODIC_INSPECTION'`,
      [fx.machineId],
    );
    return rows;
  }

  it('test_FR_MNT_18_default_schedule — máy mới có mốc kiểm tra theo PERIODIC_MAINTENANCE_DEFAULT_DAYS', async () => {
    const { rows } = await client.query<{ days: number; interval_days: number }>(
      `INSERT INTO machines (location_id, serial_number, display_name)
       SELECT location_id, $1, 'Máy mới' FROM machines WHERE id = $2
       RETURNING round(extract(epoch FROM next_periodic_maintenance_at - now()) / 86400)::int AS days,
                 periodic_maintenance_interval_days AS interval_days`,
      [`NEW-${fx.runId}`, fx.machineId],
    );
    await purgeBottleEvents(client);
    await client.query(`DELETE FROM machines WHERE serial_number = $1`, [`NEW-${fx.runId}`]);
    const expected = SPEC_CONSTRAINTS.PERIODIC_MAINTENANCE_DEFAULT_DAYS;
    expect(rows[0]).toEqual({ days: expected, interval_days: expected });
  });

  it('test_FR_MNT_18_update_schedule — bỏ trống mốc thì giữ mốc cũ, người phụ trách phải xử lý được bảo trì', async () => {
    const put = (body: Record<string, unknown>) =>
      superAdmin('PUT', `/machines/${fx.machineId}/periodic-maintenance`, { payload: body });
    const before = (await machine()).next_at;

    const ok = await put({ staffId: opsStaff.userId, intervalDays: 15, nextDueAt: null });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      periodicMaintenanceStaffId: opsStaff.userId,
      periodicMaintenanceIntervalDays: 15,
    });
    expect((await machine()).next_at).toEqual(before);

    expect((await put({ staffId: inventoryStaff.userId, intervalDays: 15 })).statusCode).toBe(400);
    const denied = await ops('PUT', `/machines/${fx.machineId}/periodic-maintenance`, {
      payload: { staffId: null, intervalDays: 15 },
    });
    expect(denied.statusCode).toBe(403);
  });

  it('test_FR_MNT_19_unassigned_machine — máy chưa gán nhân viên vẫn có phiếu, chỉ báo Super Admin (ADR-0068)', async () => {
    await client.query(`UPDATE machines SET operations_staff_id = NULL WHERE id = $1`, [
      fx.machineId,
    ]);
    await setDue(DAY_MS);
    await mnt.runPeriodicMaintenance();

    expect(await periodicTickets()).toMatchObject([{ status: 'OPEN', assigned_to: null }]);
    expect(await notificationsOf(fx.superAdminId, 'PERIODIC_MAINTENANCE_REMINDER')).toBe(1);
    expect(await notificationsOf(opsStaff.userId, 'PERIODIC_MAINTENANCE_REMINDER')).toBe(0);
    expect(await notificationsOf(inventoryStaff.userId, 'PERIODIC_MAINTENANCE_REMINDER')).toBe(0);
  });

  it('test_FR_MNT_19_assigned_machine — giao phiếu cho người phụ trách; người không còn quyền thì coi như chưa gán', async () => {
    const assign = (userId: string) =>
      client.query(`UPDATE machines SET operations_staff_id = $1 WHERE id = $2`, [
        userId,
        fx.machineId,
      ]);
    await setDue(DAY_MS);
    await assign(opsStaff.userId);
    await mnt.runPeriodicMaintenance();
    expect(await periodicTickets()).toMatchObject([
      { status: 'ASSIGNED', assigned_to: opsStaff.userId },
    ]);

    await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);
    await setDue(2 * DAY_MS);
    await assign(inventoryStaff.userId);
    await mnt.runPeriodicMaintenance();
    expect(await periodicTickets()).toMatchObject([{ status: 'OPEN', assigned_to: null }]);
  });

  it('test_FR_MNT_19_reminds_once — mỗi mốc chỉ nhắc một lần, kể cả mốc lẻ micro giây', async () => {
    await client.query(
      `UPDATE machines
          SET next_periodic_maintenance_at = date_trunc('second', now()) + interval '1 day 0.123456 second'
        WHERE id = $1`,
      [fx.machineId],
    );
    await mnt.runPeriodicMaintenance();
    await mnt.runPeriodicMaintenance();
    expect(await notificationsOf(opsStaff.userId, 'PERIODIC_MAINTENANCE_REMINDER')).toBe(1);
  });

  it('test_FR_MNT_19_concurrent_jobs — hai job chạy song song chỉ tạo một phiếu, nhắc một lần', async () => {
    await setDue(DAY_MS);
    await Promise.all([mnt.runPeriodicMaintenance(), mnt.runPeriodicMaintenance()]);
    expect(await periodicTickets()).toHaveLength(1);
    expect(await notificationsOf(opsStaff.userId, 'PERIODIC_MAINTENANCE_REMINDER')).toBe(1);
  });

  it.each(['WAITING_PART', 'RESOLVED', 'REOPENED'])(
    'test_FR_MNT_19_no_duplicate_ticket — còn phiếu %s chưa PASS thì không tạo thêm',
    async (status) => {
      await setDue(DAY_MS);
      await mnt.runPeriodicMaintenance();
      await client.query(
        `UPDATE maintenance_tickets SET status = $1::ticket_status WHERE machine_id = $2`,
        [status, fx.machineId],
      );
      await setDue(2 * DAY_MS);
      await mnt.runPeriodicMaintenance();
      expect(await periodicTickets()).toHaveLength(1);
    },
  );

  it('test_FR_MNT_19_skips_disabled_and_far_machines — bỏ qua máy DISABLED và máy chưa tới hạn nhắc', async () => {
    await setDue((SPEC_CONSTRAINTS.PERIODIC_MAINTENANCE_REMIND_DAYS + 1) * DAY_MS);
    await mnt.runPeriodicMaintenance();
    await setDue(DAY_MS);
    await client.query(`UPDATE machines SET operating_mode = 'DISABLED' WHERE id = $1`, [
      fx.machineId,
    ]);
    await mnt.runPeriodicMaintenance();
    expect(await periodicTickets()).toEqual([]);
  });

  it('test_FR_MNT_18_next_due_after_pass — PASS thì mốc kế tiếp tính từ lúc hoàn thành; phiếu thường không đổi lịch', async () => {
    const repair = await createTicket();
    const before = (await machine()).next_at;
    await finish(repair);
    expect((await machine()).next_at).toEqual(before);

    await client.query(
      `UPDATE machines SET periodic_maintenance_interval_days = 10 WHERE id = $1`,
      [fx.machineId],
    );
    await setDue(-DAY_MS);
    await mnt.runPeriodicMaintenance();
    await finish((await periodicTickets())[0]!.id);
    const { last_at: last, next_at: next } = await machine();
    expect(last).not.toBeNull();
    expect(next.getTime() - last!.getTime()).toBe(10 * DAY_MS);
    await mnt.runPeriodicMaintenance();
    expect(await periodicTickets()).toHaveLength(1);
  });
});

describe('Phiếu quá hạn và nâng mức cảnh báo (FR-ALR-14)', () => {
  const overdueTicket = (assignedTo?: string) =>
    createTicket({ dueAt: new Date(Date.now() - HOUR_MS).toISOString() }).then(async (id) => {
      if (assignedTo) {
        await client.query(`UPDATE maintenance_tickets SET assigned_to = $1 WHERE id = $2`, [
          assignedTo,
          id,
        ]);
      }
      return id;
    });

  async function alertsOf(type: string) {
    const { rows } = await client.query<{
      id: string;
      status: string;
      severity: string;
      occurrence_count: number;
      escalated_at: Date | null;
    }>(
      `SELECT id, status, severity, occurrence_count, escalated_at FROM alerts
        WHERE machine_id = $1 AND type = $2 ORDER BY created_at`,
      [fx.machineId, type],
    );
    return rows;
  }

  it('test_FR_ALR_14_overdue_ticket — sinh cảnh báo, nhắc lại theo chu kỳ, PASS thì tự kết thúc', async () => {
    const id = await overdueTicket(opsStaff.userId);
    await Promise.all([mnt.remindOverdueTickets(), mnt.remindOverdueTickets()]);
    await mnt.remindOverdueTickets();
    expect(await alertsOf('MAINTENANCE_OVERDUE')).toMatchObject([
      { status: 'OPEN', severity: 'WARNING', occurrence_count: 1 },
    ]);
    expect(await notificationsOf(opsStaff.userId, 'MAINTENANCE_OVERDUE')).toBe(1);

    const remindHours = SPEC_CONSTRAINTS.MAINTENANCE_OVERDUE_REMIND_HOURS;
    await client.query(`UPDATE alerts SET last_occurred_at = $1 WHERE machine_id = $2`, [
      new Date(Date.now() - remindHours * HOUR_MS - 1000),
      fx.machineId,
    ]);
    await mnt.remindOverdueTickets();
    expect(await alertsOf('MAINTENANCE_OVERDUE')).toMatchObject([{ occurrence_count: 2 }]);
    expect(await notificationsOf(opsStaff.userId, 'MAINTENANCE_OVERDUE')).toBe(2);

    await finish(id);
    expect(await alertsOf('MAINTENANCE_OVERDUE')).toMatchObject([{ status: 'RESOLVED' }]);
    await mnt.remindOverdueTickets();
    expect(await alertsOf('MAINTENANCE_OVERDUE')).toHaveLength(1);
  });

  it('test_FR_ALR_14_overdue_internal — phiếu chưa giao thì báo mọi người xử lý được, không báo thương hiệu', async () => {
    const countBrandAlerts = async () =>
      (
        await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM notifications
            WHERE brand_id = ANY($1::uuid[]) AND type IN ('ALERT_RAISED', 'MAINTENANCE_OVERDUE')`,
          [[fx.brandA, fx.brandB]],
        )
      ).rows[0]!.n;
    const before = await countBrandAlerts();
    await overdueTicket();
    await mnt.remindOverdueTickets();
    expect(await notificationsOf(opsStaff.userId, 'MAINTENANCE_OVERDUE')).toBe(1);
    expect(await notificationsOf(inventoryStaff.userId, 'MAINTENANCE_OVERDUE')).toBe(0);
    expect(await countBrandAlerts()).toBe(before);
  });

  it('test_FR_ALR_14_escalate_overdue — quá hạn thì tăng một bậc và báo Super Admin đúng một lần', async () => {
    const hours = SPEC_CONSTRAINTS.ALERT_ESCALATE_AFTER_HOURS;
    const raise = (type: string, severity: 'WARNING' | 'CRITICAL', ageHours: number) =>
      alr.raiseAlert({
        machineId: fx.machineId,
        type,
        severity,
        deduplicationKey: `${type}:${randomUUID()}`,
        title: type,
        at: new Date(Date.now() - ageHours * HOUR_MS),
      });
    await raise('TEST_OLD', 'WARNING', hours + 1);
    await raise('TEST_CRITICAL', 'CRITICAL', hours + 1);
    await raise('TEST_NEW', 'WARNING', hours - 1);
    await raise('TEST_DONE', 'WARNING', hours + 1);
    await client.query(
      `UPDATE alerts SET status = 'RESOLVED' WHERE machine_id = $1 AND type = 'TEST_DONE'`,
      [fx.machineId],
    );
    await client.query(
      `UPDATE alerts SET status = 'ACKNOWLEDGED' WHERE machine_id = $1 AND type = 'TEST_OLD'`,
      [fx.machineId],
    );

    await Promise.all([alr.escalateOverdueAlerts(), alr.escalateOverdueAlerts()]);
    await alr.escalateOverdueAlerts();

    expect(await alertsOf('TEST_OLD')).toMatchObject([{ severity: 'HIGH' }]);
    expect((await alertsOf('TEST_OLD'))[0]!.escalated_at).not.toBeNull();
    expect(await alertsOf('TEST_CRITICAL')).toMatchObject([{ severity: 'CRITICAL' }]);
    expect(await alertsOf('TEST_NEW')).toMatchObject([{ severity: 'WARNING', escalated_at: null }]);
    expect(await alertsOf('TEST_DONE')).toMatchObject([
      { severity: 'WARNING', escalated_at: null },
    ]);

    const { rows } = await client.query<{ subject: string }>(
      `SELECT n.subject FROM notifications n JOIN alerts a ON a.id::text = n.reference_id
        WHERE n.type = 'ALERT_ESCALATED' AND n.recipient_user_id = $1 AND a.machine_id = $2
        ORDER BY n.subject`,
      [fx.superAdminId, fx.machineId],
    );
    expect(rows.map((r) => r.subject)).toEqual([
      'Cảnh báo quá hạn xử lý: TEST_CRITICAL',
      'Cảnh báo quá hạn xử lý: TEST_OLD',
    ]);
    expect(await notificationsOf(opsStaff.userId, 'ALERT_ESCALATED')).toBe(0);
  });
});
