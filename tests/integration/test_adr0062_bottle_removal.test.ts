/**
 * Bình bị rút khỏi slot (ADR-0062 mục 1, 2) trên PostgreSQL thật.
 *
 * Fixture: một máy ONLINE, năm slot đều có chai lắp; slot 1, 2 của thương hiệu A. Telemetry đi qua
 * `IotService.telemetry` như bản tin MQTT đã kiểm schema; số đo BOTTLE_PRESENCE do chính luồng đó ghi.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../../apps/api/src/modules/auth/index.js';
import { DspService } from '../../apps/api/src/modules/dsp/index.js';
import { InvService } from '../../apps/api/src/modules/inv/index.js';
import { IotService } from '../../apps/api/src/modules/iot/iot.service.js';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { kioskFlow, useTestSigningKey } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';
import { purgeBottleEvents } from './helpers/bottle-events.js';
import { multipartForm, testImage } from './helpers/multipart.js';

type Presence = 'PRESENT' | 'ABSENT' | 'UNKNOWN';

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let iot: IotService;
let asSuper: ReturnType<typeof asUser>;
let asBrandA: ReturnType<typeof asUser>;
let flow: ReturnType<typeof kioskFlow>;

beforeAll(async () => {
  useTestSigningKey();
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  app = await createTestApp();
  iot = app.get(IotService);
  asSuper = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  asBrandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  flow = kioskFlow(app, raw, fx);
}, 60_000);

afterAll(async () => {
  await app?.close();
  if (fx) {
    await flow?.cleanup();
    await raw.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
    await raw.query(`DELETE FROM sensor_readings WHERE machine_id = $1`, [fx.machineId]);
    await cleanupIsolationFixture(raw, fx);
  }
  await raw?.end();
});

beforeEach(async () => {
  await raw.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
  await raw.query(`DELETE FROM sensor_readings WHERE machine_id = $1`, [fx.machineId]);
  await purgeBottleEvents(raw);
  await raw.query(`DELETE FROM refill_sessions WHERE machine_id = $1`, [fx.machineId]);
  await raw.query(
    `UPDATE machine_slots SET bottle_check_required_at = NULL WHERE machine_id = $1`,
    [fx.machineId],
  );
  await raw.query(
    `UPDATE machines SET operating_mode = 'NORMAL', status = 'ONLINE' WHERE id = $1`,
    [fx.machineId],
  );
  for (let i = 0; i < fx.slots.length; i++) {
    await raw.query(`UPDATE machine_slots SET active_bottle_id = $1 WHERE id = $2`, [
      fx.bottles[i],
      fx.slots[i],
    ]);
  }
});

/** Bản tin telemetry: slot số `slotNumber` báo `state`, các slot khác không kèm công tắc. */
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
        bottle_presence:
          state === 'UNKNOWN'
            ? { state, sample_valid: false, sample_age_ms: null }
            : { state, sample_valid: true, sample_age_ms: 10 },
      },
    ],
  });
  expect(ok).toBe(true);
}

async function lockOf(slotIndex: number): Promise<Date | null> {
  const { rows } = await raw.query<{ at: Date | null }>(
    `SELECT bottle_check_required_at AS at FROM machine_slots WHERE id = $1`,
    [fx.slots[slotIndex]],
  );
  return rows[0]!.at;
}

async function bottleAlerts(slotIndex: number) {
  const { rows } = await raw.query<{ severity: string; brand_id: string | null }>(
    `SELECT severity, brand_id FROM alerts WHERE slot_id = $1 AND type = 'BOTTLE_REMOVED'`,
    [fx.slots[slotIndex]],
  );
  return rows;
}

describe('Khóa slot khi bình bị rút (FR-MCH-21, FR-ALR-19, ADR-0062 mục 1)', () => {
  it('test_FR_MCH_21_absent_locks_slot_with_bottle', async () => {
    await report(1, 'ABSENT');
    expect(await lockOf(0)).not.toBeNull();
    // Slot khác không bị ảnh hưởng.
    expect(await lockOf(1)).toBeNull();
  });

  it('test_FR_ALR_19_bottle_removed_alert_once_per_removal', async () => {
    await report(1, 'ABSENT');
    await report(1, 'ABSENT');
    const alerts = await bottleAlerts(0);
    expect(alerts).toHaveLength(1);
    // Báo nền tảng và đúng thương hiệu của slot (BR-012).
    expect(alerts[0]).toMatchObject({ severity: 'HIGH', brand_id: fx.brandA });
    const { rows } = await raw.query(
      `SELECT 1 FROM notifications WHERE brand_id = $1 AND type = 'ALERT_RAISED'`,
      [fx.brandB],
    );
    expect(rows).toHaveLength(0);
  });

  it('test_FR_MCH_21_unknown_and_present_never_lock', async () => {
    await report(1, 'UNKNOWN');
    await report(2, 'PRESENT');
    expect(await lockOf(0)).toBeNull();
    expect(await lockOf(1)).toBeNull();
    expect(await bottleAlerts(0)).toHaveLength(0);
  });

  it('test_FR_MCH_21_absent_without_bottle_does_not_lock', async () => {
    await raw.query(`UPDATE machine_slots SET active_bottle_id = NULL WHERE id = $1`, [
      fx.slots[0],
    ]);
    await report(1, 'ABSENT');
    expect(await lockOf(0)).toBeNull();
  });

  it('test_FR_MCH_21_open_refill_session_skips_lock', async () => {
    await raw.query(
      `INSERT INTO refill_sessions (brand_id, machine_id, slot_id, performed_by)
       VALUES ($1, $2, $3, $4)`,
      [fx.brandA, fx.machineId, fx.slots[0], fx.superAdminId],
    );
    await report(1, 'ABSENT');
    expect(await lockOf(0)).toBeNull();
    expect(await bottleAlerts(0)).toHaveLength(0);
  });

  it('test_FR_ALR_19_maintenance_locks_without_alert', async () => {
    await raw.query(`UPDATE machines SET operating_mode = 'MAINTENANCE' WHERE id = $1`, [
      fx.machineId,
    ]);
    await report(1, 'ABSENT');
    expect(await lockOf(0)).not.toBeNull();
    expect(await bottleAlerts(0)).toHaveLength(0);
  });

  it('test_FR_MCH_21_locked_slot_not_sold', async () => {
    await report(1, 'ABSENT');
    const catalog = await app.inject({
      method: 'GET',
      url: `/api/v1/kiosk/machines/${fx.machineSerial}/catalog`,
    });
    const item = catalog
      .json<{ items: { slotId: string; available: boolean }[] }>()
      .items.find((i) => i.slotId === fx.slots[0]);
    expect(item).toMatchObject({ available: false });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/kiosk/orders',
      headers: { 'idempotency-key': randomUUID() },
      payload: { machineSerial: fx.machineSerial, slotId: fx.slots[0] },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'SLOT_UNAVAILABLE' });
  });

  it('test_FR_MCH_21_paid_order_on_locked_slot_fails_for_manual_review', async () => {
    const order = await flow.createOrder(0);
    await flow.pay(order);
    await report(1, 'ABSENT');
    await raw.query(`UPDATE orders SET ready_confirmed_at = now() WHERE id = $1`, [order.id]);
    await app.get(DspService).armQueuedOrders();
    expect(await flow.orderRow(order.id)).toMatchObject({
      status: 'FAILED',
      failure_code: 'SLOT_UNAVAILABLE',
      needs_manual_review: true,
    });
    const { rows } = await raw.query(`SELECT 1 FROM dispense_commands WHERE order_id = $1`, [
      order.id,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('test_FR_MCH_21_device_configuration_disables_locked_slot', async () => {
    await report(1, 'ABSENT');
    const published: { payload: { slots: { slot_number: number; enabled: boolean }[] } }[] = [];
    await iot.pushConfiguration(fx.machineId, async (m) => {
      published.push(m);
    });
    const slots = published[0]!.payload.slots;
    expect(slots.find((s) => s.slot_number === 1)?.enabled).toBe(false);
    expect(slots.find((s) => s.slot_number === 2)?.enabled).toBe(true);
  });
});

describe('Mở khóa bằng mã tem (FR-MCH-21)', () => {
  // ADR-0066 mục 4: mở khóa kèm ảnh tem chụp tại máy.
  const confirm = async (sealCode: string, as = asSuper) =>
    as('POST', `/slots/${fx.slots[0]}/bottle-check`, {
      ...multipartForm({ sealCode }, { photo: { data: await testImage() } }),
    });

  it('test_FR_MCH_21_unlock_rejected_while_absent', async () => {
    await report(1, 'ABSENT');
    const res = await confirm(fx.sealCodes[0]!);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'BOTTLE_NOT_DETECTED' });
    expect(await lockOf(0)).not.toBeNull();
  });

  it('test_FR_MCH_21_unlock_rejects_wrong_seal_code', async () => {
    await report(1, 'ABSENT');
    await report(1, 'PRESENT');
    const res = await confirm('ZZZZZ-ZZZZZ');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'SEAL_CODE_INVALID' });
    expect(await lockOf(0)).not.toBeNull();
  });

  it('test_FR_MCH_21_unlock_with_seal_code_clears_lock_and_audits', async () => {
    await report(1, 'ABSENT');
    await report(1, 'PRESENT');
    const res = await confirm(fx.sealCodes[0]!.toLowerCase());
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ id: fx.slots[0], bottleCheckRequiredAt: null });
    expect(await lockOf(0)).toBeNull();
    const { rows } = await raw.query(
      `SELECT actor_id FROM audit_logs
        WHERE action = 'mch.slot.bottle_check_confirmed' AND target_id = $1`,
      [fx.slots[0]],
    );
    expect(rows).toEqual([{ actor_id: fx.superAdminId }]);
  });

  it('test_FR_MCH_21_unlock_accepts_unknown_switch', async () => {
    await report(1, 'ABSENT');
    await report(1, 'UNKNOWN');
    const res = await confirm(fx.sealCodes[0]!);
    expect(res.statusCode, res.body).toBe(200);
    expect(await lockOf(0)).toBeNull();
  });

  it('test_FR_MCH_21_brand_admin_cannot_unlock', async () => {
    await report(1, 'ABSENT');
    await report(1, 'PRESENT');
    const res = await confirm(fx.sealCodes[0]!, asBrandA);
    expect(res.statusCode).toBe(403);
    expect(await lockOf(0)).not.toBeNull();
  });
});

describe('Đóng phiếu nạp phải thấy bình (FR-INV-43, ADR-0062 mục 2)', () => {
  let inv: InvService;
  let actor: AuthenticatedUser;

  beforeAll(async () => {
    inv = app.get(InvService);
    actor = {
      userId: fx.superAdminId,
      email: fx.superAdminEmail,
      fullName: 'Super Admin',
      roles: ['PLATFORM_SUPER_ADMIN'],
      permissions: new Set(['inventory.manage']),
      brandId: null,
      sessionId: randomUUID(),
      mustChangePassword: false,
      emailVerificationPending: false,
      permissionVersion: 1,
      scope: { type: 'PLATFORM' },
    };
    // Chai đang lắp ở slot 1 thành chai trong kho để lắp lại (ADR-0038 mục 5.4), lô đã duyệt giấy tờ.
    await raw.query(
      `UPDATE inventory_batches SET authenticity_status = 'APPROVED',
              authenticity_document_url = 'https://example.com/a.pdf',
              authenticity_submitted_by = $2, authenticity_submitted_at = now(),
              authenticity_verified_by = $2, authenticity_verified_at = now()
        WHERE id = (SELECT batch_id FROM bottles WHERE id = $1)`,
      [fx.bottles[0], fx.superAdminId],
    );
  });

  /** Mở phiếu cho slot 1 với chai 1 trong kho; `during` chạy trong lúc phiếu mở. */
  async function refill(during: () => Promise<void>) {
    await raw.query(`UPDATE machine_slots SET active_bottle_id = NULL WHERE id = $1`, [
      fx.slots[0],
    ]);
    await raw.query(`UPDATE bottles SET status = 'IN_STOCK', installed_at = NULL WHERE id = $1`, [
      fx.bottles[0],
    ]);
    const session = await inv.openRefillSession(actor, { slotId: fx.slots[0]! });
    await during();
    return inv.closeRefillSession(actor, session.id, {
      machineTestConfirmed: true,
      newBottleId: fx.bottles[0]!,
      sealCode: fx.sealCodes[0]!,
    });
  }

  it('test_FR_INV_43_close_rejected_when_switch_reports_absent', async () => {
    await expect(refill(() => report(1, 'ABSENT'))).rejects.toMatchObject({
      code: 'BOTTLE_NOT_DETECTED',
    });
    const { rows } = await raw.query(`SELECT status FROM refill_sessions WHERE slot_id = $1`, [
      fx.slots[0],
    ]);
    expect(rows).toEqual([{ status: 'STARTED' }]);
  });

  it('test_FR_INV_43_close_records_presence_and_swap_evidence', async () => {
    const closed = await refill(async () => {
      await report(1, 'PRESENT');
      await report(1, 'ABSENT');
      await report(1, 'PRESENT');
    });
    expect(closed).toMatchObject({
      status: 'COMPLETED',
      bottlePresenceAtClose: 'PRESENT',
      bottleSwapObserved: true,
    });
  });

  it('test_FR_INV_43_present_without_swap_is_recorded', async () => {
    const closed = await refill(() => report(1, 'PRESENT'));
    expect(closed).toMatchObject({ bottlePresenceAtClose: 'PRESENT', bottleSwapObserved: false });
  });

  it('test_FR_INV_43_unknown_switch_closes_and_says_so', async () => {
    const closed = await refill(() => report(1, 'UNKNOWN'));
    expect(closed).toMatchObject({ bottlePresenceAtClose: 'UNKNOWN', bottleSwapObserved: false });
  });

  it('test_FR_INV_43_stale_reading_counts_as_unknown', async () => {
    const closed = await refill(async () => {
      await raw.query(
        `INSERT INTO sensor_readings (machine_id, slot_id, reading_type, numeric_value, measured_at,
                                      received_at)
         VALUES ($1, $2, 'BOTTLE_PRESENCE', 0, now() - interval '10 minutes',
                 now() - interval '10 minutes')`,
        [fx.machineId, fx.slots[0]],
      );
    });
    expect(closed).toMatchObject({ bottlePresenceAtClose: 'UNKNOWN' });
  });

  it('test_FR_MCH_21_closing_refill_clears_lock', async () => {
    await raw.query(`UPDATE machine_slots SET bottle_check_required_at = now() WHERE id = $1`, [
      fx.slots[0],
    ]);
    await refill(() => report(1, 'PRESENT'));
    expect(await lockOf(0)).toBeNull();
  });
});
