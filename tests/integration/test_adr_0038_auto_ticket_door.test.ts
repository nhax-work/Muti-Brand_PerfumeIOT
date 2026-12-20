/**
 * ADR-0038 mục 1 và 3 trên PostgreSQL thật:
 *   - FR-ALR-13: phiếu bảo trì tự tạo từ cảnh báo nghiêm trọng, mỗi cảnh báo tối đa một phiếu
 *     (`uq_ticket_source_alert`), máy mất kết nối chỉ có phiếu sau `OFFLINE_TICKET_AFTER_MIN`.
 *   - FR-ALR-05: telemetry `actuator_status = FAULT` sinh cảnh báo qua đường IOT thật.
 *   - FR-ALR-18: cửa mở ngoài phiếu nạp, phiếu bảo trì đang xử lý và chế độ bảo trì thì cảnh báo ngay.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AlrService } from '../../apps/api/src/modules/alr/index.js';
import { IotService } from '../../apps/api/src/modules/iot/iot.service.js';
import { AutoTicketService } from '../../apps/api/src/modules/mnt/index.js';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';
import { createTestApp } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  type IsolationFixture,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let alr: AlrService;
let iot: IotService;
let autoTickets: AutoTicketService;

const MINUTE = 60 * 1000;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  app = await createTestApp();
  alr = app.get(AlrService);
  iot = app.get(IotService);
  autoTickets = app.get(AutoTicketService);
}, 60_000);

afterEach(async () => {
  // Phiếu tự tạo trỏ tới cảnh báo — xóa phiếu trước.
  await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM sensor_readings WHERE machine_id = $1`, [fx.machineId]);
  await purgeBottleEvents(client);
  await client.query(`DELETE FROM refill_sessions WHERE machine_id = $1`, [fx.machineId]);
  await client.query(
    `UPDATE machines
        SET operating_mode = 'NORMAL', status = 'ONLINE', last_seen_at = now(),
            operations_staff_id = NULL
      WHERE id = $1`,
    [fx.machineId],
  );
});

afterAll(async () => {
  if (client && fx) await cleanupIsolationFixture(client, fx);
  await app?.close();
  await client?.end();
});

interface TicketRow {
  id: string;
  source_alert_id: string;
  category: string;
  priority: string;
  status: string;
  due_at: Date;
  assigned_to: string | null;
}

async function ticketsOfMachine(): Promise<TicketRow[]> {
  const res = await client.query<TicketRow>(
    `SELECT id, source_alert_id, category, priority, status, due_at, assigned_to
       FROM maintenance_tickets WHERE machine_id = $1 ORDER BY created_at`,
    [fx.machineId],
  );
  return res.rows;
}

async function alertsOfType(type: string): Promise<Array<{ id: string; brand_id: string | null }>> {
  const res = await client.query<{ id: string; brand_id: string | null }>(
    `SELECT id, brand_id FROM alerts WHERE machine_id = $1 AND type = $2 ORDER BY created_at`,
    [fx.machineId, type],
  );
  return res.rows;
}

function consecutiveFailures(key = `CONSECUTIVE_DISPENSE_FAILURES:${fx.slots[0]}`) {
  return alr.raiseAlert({
    brandId: fx.brandA,
    machineId: fx.machineId,
    slotId: fx.slots[0],
    type: 'CONSECUTIVE_DISPENSE_FAILURES',
    severity: 'HIGH',
    deduplicationKey: key,
    title: 'Slot 1 xịt lỗi liên tiếp',
  });
}

function telemetry(at: Date, doorOpen: boolean, slot1: 'IDLE' | 'RUNNING' | 'FAULT' = 'IDLE') {
  return iot.telemetry({
    schema_version: 1,
    machine_serial: fx.machineSerial,
    ts: at.toISOString(),
    door_open: doorOpen,
    power_status: 'AC',
    slots: [{ slot_number: 1, actuator_status: slot1 }],
  });
}

describe('ADR-0038 mục 1 — phiếu bảo trì tự tạo (FR-ALR-13)', () => {
  it('test_FR_ALR_13_auto_maintenance_ticket: cảnh báo lỗi liên tiếp tạo đúng một phiếu, không đổi chế độ máy', async () => {
    const before = Date.now();
    expect(await consecutiveFailures()).toBe(true);
    // Lần xảy ra lặp lại gộp vào cảnh báo đang mở (FR-ALR-07) — không thêm phiếu.
    expect(await consecutiveFailures()).toBe(false);

    const [alert] = await alertsOfType('CONSECUTIVE_DISPENSE_FAILURES');
    const tickets = await ticketsOfMachine();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      source_alert_id: alert!.id,
      category: 'CONSECUTIVE_DISPENSE_FAILURES',
      priority: 'HIGH',
      status: 'OPEN',
      assigned_to: null,
    });
    const dueMs = SPEC_CONSTRAINTS.AUTO_TICKET_DUE_HOURS * 60 * MINUTE;
    expect(tickets[0]!.due_at.getTime()).toBeGreaterThanOrEqual(before + dueMs - MINUTE);
    expect(tickets[0]!.due_at.getTime()).toBeLessThanOrEqual(Date.now() + dueMs + MINUTE);

    const machine = await client.query(`SELECT operating_mode FROM machines WHERE id = $1`, [
      fx.machineId,
    ]);
    expect(machine.rows[0].operating_mode).toBe('NORMAL');

    // Phiếu hệ thống tạo: AuditLog SYSTEM, không có hoạt động do người tạo.
    const audit = await client.query(
      `SELECT actor_type FROM audit_logs WHERE target_id = $1 AND action = 'mnt.ticket.created'`,
      [tickets[0]!.id],
    );
    expect(audit.rows).toEqual([{ actor_type: 'SYSTEM' }]);
  });

  it('test_FR_ALR_13_ticket_assigned_to_periodic_staff: máy có người phụ trách thì phiếu giao ngay cho người đó', async () => {
    await client.query(`UPDATE machines SET operations_staff_id = $2 WHERE id = $1`, [
      fx.machineId,
      fx.superAdminId,
    ]);
    await consecutiveFailures();
    const [ticket] = await ticketsOfMachine();
    expect(ticket).toMatchObject({ status: 'ASSIGNED', assigned_to: fx.superAdminId });
    const notice = await client.query(
      `SELECT recipient_user_id FROM notifications
        WHERE type = 'MAINTENANCE_TICKET_AUTO_CREATED' AND reference_id = $1`,
      [ticket!.id],
    );
    expect(notice.rows).toEqual([{ recipient_user_id: fx.superAdminId }]);
  });

  it('test_FR_ALR_13_non_critical_alert_no_ticket: loại cảnh báo không cấu hình nghiêm trọng thì không có phiếu', async () => {
    for (const type of ['DOOR_OPEN_TOO_LONG', 'LOW_STOCK', 'MACHINE_OFFLINE']) {
      await alr.raiseAlert({
        machineId: fx.machineId,
        type,
        severity: 'HIGH',
        deduplicationKey: `${type}:${fx.machineId}:${randomUUID()}`,
        title: type,
      });
    }
    expect(await ticketsOfMachine()).toHaveLength(0);
  });

  it('test_FR_ALR_13_unfinished_ticket_blocks_duplicate: lỗi cùng loại trên cùng slot còn phiếu chưa xong thì không mở thêm', async () => {
    await consecutiveFailures();
    // Cảnh báo được xử lý xong nhưng phiếu vẫn mở; lỗi lặp lại sinh cảnh báo mới.
    await client.query(
      `UPDATE alerts SET status = 'RESOLVED', resolved_at = now() WHERE machine_id = $1`,
      [fx.machineId],
    );
    expect(await consecutiveFailures()).toBe(true);
    expect(await alertsOfType('CONSECUTIVE_DISPENSE_FAILURES')).toHaveLength(2);
    expect(await ticketsOfMachine()).toHaveLength(1);

    // Phiếu cũ đạt checklist → lỗi mới lại có phiếu.
    await client.query(
      `UPDATE maintenance_tickets SET post_test_result = 'PASS' WHERE machine_id = $1`,
      [fx.machineId],
    );
    await client.query(
      `UPDATE alerts SET status = 'RESOLVED', resolved_at = now() WHERE machine_id = $1`,
      [fx.machineId],
    );
    await consecutiveFailures();
    expect(await ticketsOfMachine()).toHaveLength(2);
  });

  it('test_FR_ALR_13_concurrent_raise_single_ticket: hai lần báo đồng thời chỉ một cảnh báo và một phiếu', async () => {
    const results = await Promise.all([consecutiveFailures(), consecutiveFailures()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await alertsOfType('CONSECUTIVE_DISPENSE_FAILURES')).toHaveLength(1);
    expect(await ticketsOfMachine()).toHaveLength(1);
  });

  it('test_FR_ALR_13_source_alert_unique_index: CSDL chặn phiếu thứ hai cho cùng một cảnh báo', async () => {
    await consecutiveFailures();
    const [ticket] = await ticketsOfMachine();
    await expect(
      client.query(
        `INSERT INTO maintenance_tickets (machine_id, source_alert_id, ticket_number, category,
                                          severity, priority)
         VALUES ($1, $2, $3, 'REPAIR', 'HIGH', 'HIGH')`,
        [fx.machineId, ticket!.source_alert_id, `MNT-TEST-${randomUUID().slice(0, 8)}`],
      ),
    ).rejects.toThrow(/uq_ticket_source_alert/);
  });

  it('test_FR_ALR_13_offline_ticket_after_threshold: máy mất kết nối chỉ có phiếu sau OFFLINE_TICKET_AFTER_MIN phút', async () => {
    const threshold = SPEC_CONSTRAINTS.OFFLINE_TICKET_AFTER_MIN;
    await client.query(
      `UPDATE machines SET status = 'OFFLINE', last_seen_at = now() - make_interval(mins => $2)
        WHERE id = $1`,
      [fx.machineId, threshold - 5],
    );
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'MACHINE_OFFLINE',
      severity: 'HIGH',
      deduplicationKey: `machine-offline:${fx.machineId}`,
      title: 'Máy mất kết nối',
    });
    await autoTickets.openOfflineTickets();
    expect(await ticketsOfMachine()).toHaveLength(0);

    await client.query(
      `UPDATE machines SET last_seen_at = now() - make_interval(mins => $2) WHERE id = $1`,
      [fx.machineId, threshold + 1],
    );
    await Promise.all([autoTickets.openOfflineTickets(), autoTickets.openOfflineTickets()]);
    await autoTickets.openOfflineTickets();
    const tickets = await ticketsOfMachine();
    const [alert] = await alertsOfType('MACHINE_OFFLINE');
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ category: 'MACHINE_OFFLINE', source_alert_id: alert!.id });
  });

  it('test_FR_ALR_13_offline_disabled_machine_skipped: máy DISABLED hoặc đã có lại kết nối thì không có phiếu', async () => {
    await client.query(
      `UPDATE machines SET status = 'OFFLINE', operating_mode = 'DISABLED',
                           last_seen_at = now() - interval '2 hours'
        WHERE id = $1`,
      [fx.machineId],
    );
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'MACHINE_OFFLINE',
      severity: 'HIGH',
      deduplicationKey: `machine-offline:${fx.machineId}`,
      title: 'Máy mất kết nối',
    });
    await autoTickets.openOfflineTickets();
    expect(await ticketsOfMachine()).toHaveLength(0);

    await client.query(
      `UPDATE machines SET status = 'ONLINE', operating_mode = 'NORMAL' WHERE id = $1`,
      [fx.machineId],
    );
    await autoTickets.openOfflineTickets();
    expect(await ticketsOfMachine()).toHaveLength(0);
  });
});

describe('ADR-0038 mục 1.2 — lỗi cơ cấu qua telemetry (FR-ALR-05)', () => {
  it('test_FR_ALR_05_device_error_alert: slot báo FAULT sinh một cảnh báo và một phiếu', async () => {
    const t0 = new Date(Date.now() - 2 * MINUTE);
    expect(await telemetry(t0, false, 'FAULT')).toBe(true);
    expect(await telemetry(new Date(t0.getTime() + MINUTE), false, 'FAULT')).toBe(true);

    const alerts = await alertsOfType('ACTUATOR_FAULT');
    expect(alerts).toHaveLength(1);
    const rental = await client.query<{ brand_id: string }>(
      `SELECT brand_id FROM slot_rentals
        WHERE slot_id = $1 AND status IN ('ACTIVE', 'EXPIRING', 'GRACE')`,
      [fx.slots[0]],
    );
    expect(alerts[0]!.brand_id).toBe(rental.rows[0]?.brand_id ?? null);

    const tickets = await ticketsOfMachine();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      category: 'ACTUATOR_FAULT',
      source_alert_id: alerts[0]!.id,
    });
  });

  it('test_FR_ALR_05_idle_actuator_no_alert: cơ cấu IDLE hoặc RUNNING không sinh cảnh báo', async () => {
    const t0 = new Date(Date.now() - 2 * MINUTE);
    await telemetry(t0, false, 'IDLE');
    await telemetry(new Date(t0.getTime() + MINUTE), false, 'RUNNING');
    expect(await alertsOfType('ACTUATOR_FAULT')).toHaveLength(0);
  });
});

describe('ADR-0038 mục 3 — cửa mở ngoài phiếu (FR-ALR-18)', () => {
  it('test_FR_ALR_18_door_open_without_session_alerts_immediately: mỗi lần mở một cảnh báo, không báo thương hiệu', async () => {
    const t0 = new Date(Date.now() - 10 * MINUTE);
    const at = (m: number) => new Date(t0.getTime() + m * MINUTE);
    await telemetry(at(0), false);
    await telemetry(at(1), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(1);

    // Cửa vẫn mở ở chu kỳ sau — cùng một lần mở.
    await telemetry(at(2), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(1);

    // Đóng rồi mở lại là lần mới.
    await telemetry(at(3), false);
    await telemetry(at(4), true);
    const alerts = await alertsOfType('DOOR_OPEN_UNAUTHORIZED');
    expect(alerts).toHaveLength(2);

    // Cảnh báo an ninh nội bộ: không thông báo thương hiệu, không tạo phiếu.
    const brandNotices = await client.query(
      `SELECT 1 FROM notifications
        WHERE type = 'ALERT_RAISED' AND brand_id = ANY($1::uuid[])
          AND subject LIKE '%Cửa máy bị mở ngoài phiếu%'`,
      [[fx.brandA, fx.brandB]],
    );
    expect(brandNotices.rowCount).toBe(0);
    expect(await ticketsOfMachine()).toHaveLength(0);
  });

  it('test_FR_ALR_18_door_open_first_reading_alerts: bản tin đầu tiên của máy đã báo cửa mở', async () => {
    await telemetry(new Date(Date.now() - MINUTE), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(1);
  });

  it('test_FR_ALR_18_door_open_in_maintenance_mode_no_alert: máy ở chế độ MAINTENANCE', async () => {
    await client.query(`UPDATE machines SET operating_mode = 'MAINTENANCE' WHERE id = $1`, [
      fx.machineId,
    ]);
    await telemetry(new Date(Date.now() - MINUTE), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(0);
  });

  it('test_FR_ALR_18_door_open_with_refill_session_no_alert: máy có phiếu nạp đang mở', async () => {
    await client.query(
      `INSERT INTO refill_sessions (brand_id, machine_id, slot_id, performed_by, status)
       VALUES ($1, $2, $3, $4, 'STARTED')`,
      [fx.brandA, fx.machineId, fx.slots[0], fx.superAdminId],
    );
    await telemetry(new Date(Date.now() - MINUTE), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(0);
  });

  it('test_FR_ALR_18_door_open_with_ticket_in_progress_no_alert: máy có phiếu bảo trì đang xử lý', async () => {
    await client.query(
      `INSERT INTO maintenance_tickets (machine_id, ticket_number, category, severity, priority,
                                        status, started_at)
       VALUES ($1, $2, 'REPAIR', 'HIGH', 'HIGH', 'IN_PROGRESS', now())`,
      [fx.machineId, `MNT-TEST-${randomUUID().slice(0, 8)}`],
    );
    await telemetry(new Date(Date.now() - MINUTE), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(0);
  });

  it('test_FR_ALR_18_door_open_with_ticket_not_started_alerts: phiếu mới tạo chưa bắt đầu không phải lý do mở cửa', async () => {
    await client.query(
      `INSERT INTO maintenance_tickets (machine_id, ticket_number, category, severity, priority, status)
       VALUES ($1, $2, 'REPAIR', 'HIGH', 'HIGH', 'OPEN')`,
      [fx.machineId, `MNT-TEST-${randomUUID().slice(0, 8)}`],
    );
    await telemetry(new Date(Date.now() - MINUTE), true);
    expect(await alertsOfType('DOOR_OPEN_UNAUTHORIZED')).toHaveLength(1);
  });
});
