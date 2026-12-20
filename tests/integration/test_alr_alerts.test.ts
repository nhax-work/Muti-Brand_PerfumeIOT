/**
 * Kiểm thử tích hợp 5 loại cảnh báo, vòng đời, deduplication và multi-brand privacy (FR-ALR-01 ÷ 12, BR-012).
 * Chạy trên PostgreSQL thật.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AlrService } from '../../apps/api/src/modules/alr/index.js';
import { DOSE_CONSUMER, type DoseConsumer } from '../../apps/api/src/modules/dsp/index.js';
import { APP_CONFIG, type AppConfig } from '../../apps/api/src/shared/config/index.js';
import { DATABASE, type Database } from '../../apps/api/src/shared/db/index.js';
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

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let alr: AlrService;

let opsStaff: PlatformStaff;
let opsToken: string;
let ops: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  opsStaff = await seedPlatformStaff(client, fx, 'OPERATIONS_STAFF', ['alert.handle']);
  app = await createTestApp();
  alr = app.get(AlrService);

  opsToken = (await login(app, opsStaff.email, TEST_PASSWORD)).accessToken;
  ops = asUser(app, opsToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

afterEach(async () => {
  // Phiếu tự tạo từ cảnh báo (FR-ALR-13) trỏ tới cảnh báo — xóa trước.
  await client.query(
    `DELETE FROM maintenance_tickets
      WHERE source_alert_id IN (SELECT id FROM alerts WHERE machine_id = $1)`,
    [fx.machineId],
  );
  await client.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`UPDATE machines SET operating_mode = 'NORMAL' WHERE id = $1`, [fx.machineId]);
  await purgeBottleEvents(client);
  await client.query(`DELETE FROM refill_sessions WHERE machine_id = $1`, [fx.machineId]);
  await client.query(`DELETE FROM sensor_readings WHERE machine_id = $1`, [fx.machineId]);
});

afterAll(async () => {
  await cleanupIsolationFixture(client, fx);
  await opsStaff.cleanup();
  await app.close();
  await client.end();
});

describe('ALR Alerts Integration Tests', () => {
  it('test_FR_ALR_01_offline_alert: Cảnh báo máy mất kết nối OFFLINE khi quá hạn gửi telemetry', async () => {
    // Phát sinh cảnh báo khi máy quá hạn gửi telemetry
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'MACHINE_OFFLINE',
      severity: 'CRITICAL',
      deduplicationKey: `OFFLINE:${fx.machineId}`,
      title: 'Máy mất kết nối',
      description: 'Thiết bị không gửi telemetry quá 5 phút',
    });

    // Kiểm tra cảnh báo được sinh
    const res = await ops('GET', `/alerts?machineId=${fx.machineId}&status=OPEN`);
    expect(res.statusCode).toBe(200);
    const body = res.json<{ items: Array<{ type: string; severity: string; title: string }> }>();
    const offlineAlert = body.items.find((a) => a.type === 'MACHINE_OFFLINE');
    expect(offlineAlert).toBeDefined();
    expect(offlineAlert?.severity).toBe('CRITICAL');
  });

  describe('job quét tồn slot', () => {
    // Fixture: slot hiệu chuẩn 0,12 ml/lượt, ngưỡng 5 ml, chai còn 48 ml.
    afterEach(async () => {
      await client.query(
        `UPDATE machine_slots SET calibrated_dosage_ml = 0.12, low_stock_threshold_ml = 5,
                                  estimated_remaining_ml = 48, status = 'AVAILABLE'
          WHERE id = $1`,
        [fx.slots[0]],
      );
      await client.query(
        `UPDATE bottles SET current_estimated_ml = 48, status = 'INSTALLED' WHERE id = $1`,
        [fx.bottles[0]],
      );
    });

    async function setStock(
      ml: string,
      thresholdMl: string | null,
      dosageMl: string | null = '0.12',
    ) {
      await client.query(`UPDATE bottles SET current_estimated_ml = $1 WHERE id = $2`, [
        ml,
        fx.bottles[0],
      ]);
      await client.query(
        `UPDATE machine_slots SET low_stock_threshold_ml = $1, calibrated_dosage_ml = $2
          WHERE id = $3`,
        [thresholdMl, dosageMl, fx.slots[0]],
      );
    }

    async function stockAlerts() {
      const { rows } = await client.query<{
        type: string;
        severity: string;
        title: string;
        description: string;
        occurrence_count: number;
      }>(
        `SELECT type, severity, title, description, occurrence_count
           FROM alerts WHERE slot_id = $1 ORDER BY type`,
        [fx.slots[0]],
      );
      return rows;
    }

    it('test_FR_ALR_02_slot_stock_alert: sắp hết theo ngưỡng của từng slot, không phải 10 ml chung', async () => {
      // Dưới 10 ml nhưng trên ngưỡng 5 ml của slot: không báo.
      await setStock('8', '5');
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toEqual([]);

      // Trên 10 ml nhưng dưới ngưỡng 15 ml của slot: có báo.
      await setStock('12', '15');
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toMatchObject([
        {
          type: 'LOW_STOCK',
          severity: 'WARNING',
          title: 'Slot 1 sắp hết nước hoa',
          description: 'Slot 1 còn 12 ml (khoảng 100 lượt), dưới ngưỡng 15 ml.',
        },
      ]);
    });

    it('test_FR_INV_11_low_stock_alert: bằng ngưỡng hoặc chưa đặt ngưỡng thì job không báo', async () => {
      await setStock('5', '5');
      await alr.sweepLowStockAlerts();
      await setStock('4', null);
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toEqual([]);
    });

    it('test_FR_ALR_02_slot_stock_alert: không đủ một lượt thì báo rỗng, không báo sắp hết', async () => {
      await setStock('0.1', '5');
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toMatchObject([
        {
          type: 'SLOT_EMPTY',
          severity: 'HIGH',
          title: 'Slot 1 đã hết nước hoa',
          description: 'Slot 1 còn 0.1 ml, không đủ một lượt 0.12 ml — slot đã ngừng bán.',
        },
      ]);
    });

    it('test_FR_ALR_02_slot_stock_alert: slot chưa hiệu chuẩn không ghi số lượt hay liều sai', async () => {
      await setStock('4', '5', null);
      await alr.sweepLowStockAlerts();
      await setStock('0', '5', null);
      await alr.sweepLowStockAlerts();
      expect((await stockAlerts()).map((a) => a.description)).toEqual([
        'Slot 1 còn 4 ml, dưới ngưỡng 5 ml.',
        'Chai ở slot 1 đã hết, còn 0 ml.',
      ]);
    });

    it('test_FR_ALR_07_duplicate_alert: lượt xịt đã báo thì job quét không tạo hay đếm thêm', async () => {
      const consumer = app.get<DoseConsumer>(DOSE_CONSUMER);
      const db = app.get<Database>(DATABASE);
      const spray = () =>
        db.transaction().execute((tx) => consumer.consumeDose(tx, fx.slots[0]!, new Date()));

      await setStock('5.05', '5');
      await spray();
      await alr.sweepLowStockAlerts();
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toMatchObject([{ type: 'LOW_STOCK', occurrence_count: 1 }]);

      await setStock('0.2', '5');
      await spray();
      await alr.sweepLowStockAlerts();
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toMatchObject([
        { type: 'LOW_STOCK', occurrence_count: 1 },
        { type: 'SLOT_EMPTY', occurrence_count: 1 },
      ]);
    });

    it('test_FR_ALR_07_duplicate_alert: cảnh báo đã xử lý mà slot vẫn sắp hết thì báo lần mới', async () => {
      await setStock('4', '5');
      await alr.sweepLowStockAlerts();
      await client.query(`UPDATE alerts SET status = 'RESOLVED' WHERE slot_id = $1`, [fx.slots[0]]);
      await alr.sweepLowStockAlerts();
      expect(await stockAlerts()).toMatchObject([{ type: 'LOW_STOCK' }, { type: 'LOW_STOCK' }]);
    });
  });

  it('test_FR_ALR_03_door_open_alert: Cửa mở quá hạn loại trừ khi máy ở MAINTENANCE hoặc có refill_sessions mở', async () => {
    const doorOpenSince = new Date(Date.now() - 6 * 60 * 1000); // Mở 6 phút trước (> 5 phút DOOR_OPEN_ALERT_MIN)
    await client.query(
      `INSERT INTO sensor_readings (id, machine_id, reading_type, numeric_value, measured_at)
       VALUES (gen_random_uuid(), $1, 'DOOR_OPEN', '1', $2)`,
      [fx.machineId, doorOpenSince],
    );

    // 1. Trường hợp bình thường (NORMAL mode, không có phiên nạp): Cảnh báo PHẢI được sinh
    await alr.sweepAlerts();
    let res = await ops('GET', `/alerts?machineId=${fx.machineId}&status=OPEN`);
    let items = res.json<{ items: Array<{ type: string; title?: string }> }>().items;
    const minutes = app.get<AppConfig>(APP_CONFIG).constraint('DOOR_OPEN_ALERT_MIN');
    expect(items.find((a) => a.type === 'DOOR_OPEN_TOO_LONG')?.title).toBe(
      `Cửa máy mở quá ${minutes} phút`,
    );

    // Xóa cảnh báo để test các ngoại lệ
    // Phiếu tự tạo từ cảnh báo (FR-ALR-13) trỏ tới cảnh báo — xóa trước.
    await client.query(
      `DELETE FROM maintenance_tickets
        WHERE source_alert_id IN (SELECT id FROM alerts WHERE machine_id = $1)`,
      [fx.machineId],
    );
    await client.query(`DELETE FROM alerts WHERE machine_id = $1`, [fx.machineId]);

    // 2. Ngoại lệ 1: Máy ở chế độ MAINTENANCE -> KHÔNG được sinh cảnh báo
    await client.query(`UPDATE machines SET operating_mode = 'MAINTENANCE' WHERE id = $1`, [
      fx.machineId,
    ]);
    await alr.sweepAlerts();
    res = await ops('GET', `/alerts?machineId=${fx.machineId}&status=OPEN`);
    items = res.json<{ items: Array<{ type: string }> }>().items;
    expect(items.some((a) => a.type === 'DOOR_OPEN_TOO_LONG')).toBe(false);

    // Đưa máy về NORMAL
    await client.query(`UPDATE machines SET operating_mode = 'NORMAL' WHERE id = $1`, [
      fx.machineId,
    ]);

    // 3. Ngoại lệ 2: Có phiên nạp mở (refill_sessions ở trạng thái STARTED) -> KHÔNG sinh cảnh báo (FR-INV-30 / ADR-0015)
    const sessionId = randomUUID();
    await client.query(
      `INSERT INTO refill_sessions (id, brand_id, machine_id, slot_id, performed_by, status, started_at)
       VALUES ($1, $2, $3, $4, $5, 'STARTED', $6)`,
      [sessionId, fx.brandA, fx.machineId, fx.slots[0], opsStaff.userId, new Date()],
    );

    await alr.sweepAlerts();
    res = await ops('GET', `/alerts?machineId=${fx.machineId}&status=OPEN`);
    items = res.json<{ items: Array<{ type: string }> }>().items;
    expect(items.some((a) => a.type === 'DOOR_OPEN_TOO_LONG')).toBe(false);

    // 4. Khi phiên nạp kết thúc (COMPLETED) mà cửa vẫn mở quá hạn -> Cảnh báo được phục hồi (AC4)
    await client.query(
      `UPDATE refill_sessions SET status = 'COMPLETED', completed_at = $1 WHERE id = $2`,
      [new Date(Date.now() - 6 * 60 * 1000), sessionId],
    );

    await alr.sweepAlerts();
    res = await ops('GET', `/alerts?machineId=${fx.machineId}&status=OPEN`);
    items = res.json<{ items: Array<{ type: string }> }>().items;
    expect(items.some((a) => a.type === 'DOOR_OPEN_TOO_LONG')).toBe(true);
  });

  describe('cửa mở quá hạn: số lần lặp', () => {
    const minutesAgo = (m: number) => new Date(Date.now() - m * 60 * 1000);
    const doorReading = (open: boolean, at: Date) =>
      client.query(
        `INSERT INTO sensor_readings (id, machine_id, reading_type, numeric_value, measured_at)
         VALUES (gen_random_uuid(), $1, 'DOOR_OPEN', $2, $3)`,
        [fx.machineId, open ? '1' : '0', at],
      );
    const setStatus = (status: 'ONLINE' | 'OFFLINE') =>
      client.query(`UPDATE machines SET status = $1 WHERE id = $2`, [status, fx.machineId]);
    const doorAlerts = async () =>
      (
        await client.query<{ occurrence_count: number }>(
          `SELECT occurrence_count FROM alerts
            WHERE machine_id = $1 AND type = 'DOOR_OPEN_TOO_LONG'`,
          [fx.machineId],
        )
      ).rows;

    afterEach(() => setStatus('ONLINE'));

    it('test_FR_ALR_03_offline_machine_skipped: máy mất kết nối thì không sinh, không cộng dồn (AC5)', async () => {
      await doorReading(true, minutesAgo(30));
      await setStatus('OFFLINE');
      await alr.sweepDoorOpenAlerts();
      expect(await doorAlerts()).toEqual([]);

      await setStatus('ONLINE');
      await alr.sweepDoorOpenAlerts();
      await setStatus('OFFLINE');
      await alr.sweepDoorOpenAlerts();
      await alr.sweepDoorOpenAlerts();
      expect(await doorAlerts()).toEqual([{ occurrence_count: 1 }]);
    });

    it('test_FR_ALR_03_one_opening_counts_once: quét nhiều lần vẫn một lần, mở lại mới tăng (AC6)', async () => {
      await doorReading(true, minutesAgo(30));
      await alr.sweepDoorOpenAlerts();
      await alr.sweepDoorOpenAlerts();
      await alr.sweepDoorOpenAlerts();
      expect(await doorAlerts()).toEqual([{ occurrence_count: 1 }]);

      // Lần mở trên được ghi nhận 20 phút trước; sau đó cửa đóng rồi mở lại.
      await client.query(`UPDATE alerts SET last_occurred_at = $1 WHERE machine_id = $2`, [
        minutesAgo(20),
        fx.machineId,
      ]);
      await doorReading(false, minutesAgo(15));
      await doorReading(true, minutesAgo(10));
      await alr.sweepDoorOpenAlerts();
      await alr.sweepDoorOpenAlerts();
      expect(await doorAlerts()).toEqual([{ occurrence_count: 2 }]);
    });
  });

  // FR-ALR-05 kiểm qua telemetry thật ở test_adr_0038_auto_ticket_door.test.ts (ADR-0038 mục 1.2).

  it('test_FR_ALR_06_alert_classification: Phân loại mức độ nghiêm trọng cảnh báo', async () => {
    const severities: Array<'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL'> = [
      'INFO',
      'WARNING',
      'HIGH',
      'CRITICAL',
    ];
    for (const sev of severities) {
      await alr.raiseAlert({
        machineId: fx.machineId,
        type: `TEST_${sev}`,
        severity: sev,
        deduplicationKey: `SEV:${sev}:${fx.machineId}`,
        title: `Cảnh báo mức ${sev}`,
      });
    }

    const res = await ops('GET', `/alerts?machineId=${fx.machineId}`);
    const items = res.json<{ items: Array<{ severity: string }> }>().items;
    for (const sev of severities) {
      expect(items.some((a) => a.severity === sev)).toBe(true);
    }
  });

  it('test_FR_ALR_07_duplicate_alert: Chống sinh trùng lặp (deduplication key) và tăng số lần xuất hiện', async () => {
    const dedupKey = `TEST_DEDUP:${fx.machineId}`;

    // Phát sinh lần 1
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'SENSOR_FAULT',
      severity: 'WARNING',
      deduplicationKey: dedupKey,
      title: 'Lỗi cảm biến nhiệt',
    });

    // Phát sinh lần 2 cùng deduplication key
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'SENSOR_FAULT',
      severity: 'WARNING',
      deduplicationKey: dedupKey,
      title: 'Lỗi cảm biến nhiệt',
    });

    const res = await ops('GET', `/alerts?machineId=${fx.machineId}`);
    const body = res.json<{
      items: Array<{ deduplicationKey?: string; type: string; occurrenceCount: number }>;
    }>();
    const matching = body.items.filter((a) => a.type === 'SENSOR_FAULT');
    expect(matching).toHaveLength(1);
    expect(matching[0]?.occurrenceCount).toBe(2);
  });

  it('test_FR_ALR_08_alert_status: Vòng đời trạng thái cảnh báo (OPEN -> ACKNOWLEDGED -> RESOLVED -> CLOSED)', async () => {
    const dedupKey = `LIFECYCLE:${fx.machineId}`;
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'TEST_LIFECYCLE',
      severity: 'INFO',
      deduplicationKey: dedupKey,
      title: 'Kiểm thử vòng đời cảnh báo',
    });

    // Lấy ID cảnh báo
    const listRes = await ops('GET', `/alerts?machineId=${fx.machineId}`);
    const alertId = listRes
      .json<{ items: Array<{ id: string; type: string }> }>()
      .items.find((a) => a.type === 'TEST_LIFECYCLE')!.id;

    // 1. Tiếp nhận (Acknowledge)
    const ackRes = await ops('POST', `/alerts/${alertId}/acknowledge`);
    expect(ackRes.statusCode).toBe(200);
    expect(ackRes.json<{ status: string }>().status).toBe('ACKNOWLEDGED');

    // Không thể tiếp nhận lại
    const dupAck = await ops('POST', `/alerts/${alertId}/acknowledge`);
    expect(dupAck.statusCode).toBe(409);

    // 2. Không thể đóng khi chưa RESOLVED
    const earlyClose = await ops('POST', `/alerts/${alertId}/close`);
    expect(earlyClose.statusCode).toBe(409);

    // 3. Giải quyết (Resolve)
    const resolveRes = await ops('POST', `/alerts/${alertId}/resolve`, {
      payload: { resolution: 'Đã giải quyết xong.' },
    });
    expect(resolveRes.statusCode).toBe(200);
    expect(resolveRes.json<{ status: string }>().status).toBe('RESOLVED');

    // 4. Đóng cảnh báo (Close)
    const closeRes = await ops('POST', `/alerts/${alertId}/close`);
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json<{ status: string }>().status).toBe('CLOSED');
  });

  it('test_FR_ALR_11_manage_alert: Phân công cảnh báo cho nhân viên vận hành', async () => {
    const dedupKey = `ASSIGN:${fx.machineId}`;
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'TEST_ASSIGN',
      severity: 'WARNING',
      deduplicationKey: dedupKey,
      title: 'Kiểm thử phân công',
    });

    const listRes = await ops('GET', `/alerts?machineId=${fx.machineId}`);
    const alertId = listRes
      .json<{ items: Array<{ id: string; type: string }> }>()
      .items.find((a) => a.type === 'TEST_ASSIGN')!.id;

    const assignRes = await ops('POST', `/alerts/${alertId}/assign`, {
      payload: { assignedTo: opsStaff.userId },
    });
    expect(assignRes.statusCode).toBe(200);
    expect(assignRes.json<{ assignedTo: string }>().assignedTo).toBe(opsStaff.userId);
  });

  it('test_FR_ALR_12_alert_resolution_log: Ghi nhận nội dung và thời điểm hoàn thành xử lý', async () => {
    const dedupKey = `RESOLVE:${fx.machineId}`;
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'TEST_RESOLVE',
      severity: 'HIGH',
      deduplicationKey: dedupKey,
      title: 'Kiểm thử xử lý và ghi nhận',
    });

    const listRes = await ops('GET', `/alerts?machineId=${fx.machineId}`);
    const alertId = listRes
      .json<{ items: Array<{ id: string; type: string }> }>()
      .items.find((a) => a.type === 'TEST_RESOLVE')!.id;

    // Yêu cầu nội dung xử lý không rỗng
    const emptyRes = await ops('POST', `/alerts/${alertId}/resolve`, {
      payload: { resolution: ' ' },
    });
    expect(emptyRes.statusCode).toBe(400);

    const resolveRes = await ops('POST', `/alerts/${alertId}/resolve`, {
      payload: { resolution: 'Đã căn chỉnh lại trục motor.' },
    });
    expect(resolveRes.statusCode).toBe(200);
    const body = resolveRes.json<{ resolution: string; resolvedBy: string; resolvedAt: string }>();
    expect(body.resolution).toBe('Đã căn chỉnh lại trục motor.');
    expect(body.resolvedBy).toBe(opsStaff.userId);
    expect(body.resolvedAt).toBeDefined();
  });

  it('test_FR_ALR_09_affected_brands: Xác định danh sách thương hiệu có slot trên máy bị ảnh hưởng', async () => {
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'MACHINE_OFFLINE',
      severity: 'CRITICAL',
      deduplicationKey: `AFF_BRANDS:${fx.machineId}`,
      title: 'Máy mất kết nối',
    });

    const opsRes = await ops('GET', `/alerts?machineId=${fx.machineId}`);
    expect(opsRes.statusCode).toBe(200);
    const opsAlert = opsRes
      .json<{ items: Array<{ type: string; affectedBrandIds?: string[] }> }>()
      .items.find((a) => a.type === 'MACHINE_OFFLINE');
    expect(opsAlert?.affectedBrandIds).toBeDefined();
    expect(opsAlert?.affectedBrandIds).toContain(fx.brandA);
    expect(opsAlert?.affectedBrandIds).toContain(fx.brandB);
  });

  it('test_FR_ALR_10_brand_alert_notification: Bảo mật multi-brand không làm lộ affectedBrandIds cho Brand Admin (BR-012)', async () => {
    await alr.raiseAlert({
      machineId: fx.machineId,
      type: 'MACHINE_OFFLINE',
      severity: 'CRITICAL',
      deduplicationKey: `PRIVACY_ALR:${fx.machineId}`,
      title: 'Máy ngắt kết nối kiểm thử bảo mật',
    });

    // Brand Admin A xem cảnh báo: THẤY cảnh báo (vì có slot trên máy), nhưng KHÔNG NHẬN trường affectedBrandIds (BR-012)
    const brandARes = await brandA('GET', `/alerts?machineId=${fx.machineId}`);
    expect(brandARes.statusCode).toBe(200);
    const brandAAlert = brandARes
      .json<{ items: Array<{ type: string; affectedBrandIds?: string[] }> }>()
      .items.find((a) => a.type === 'MACHINE_OFFLINE');
    expect(brandAAlert).toBeDefined();
    expect(brandAAlert?.affectedBrandIds).toBeUndefined();

    // Cảnh báo riêng của slot A
    await alr.raiseAlert({
      brandId: fx.brandA,
      machineId: fx.machineId,
      slotId: fx.slots[0],
      type: 'LOW_STOCK',
      severity: 'WARNING',
      deduplicationKey: `SLOT_A_PRIV:${fx.slots[0]}`,
      title: 'Hết nước hoa slot A1',
    });

    // Brand B không thấy cảnh báo của slot A
    const brandBRes = await brandB('GET', `/alerts?machineId=${fx.machineId}`);
    const brandBItems = brandBRes.json<{ items: Array<{ type: string }> }>().items;
    expect(brandBItems.some((a) => a.type === 'LOW_STOCK')).toBe(false);

    // Thông báo trong ứng dụng (FR-ALR-10): cảnh báo mức máy → Brand Admin cả hai thương hiệu có
    // hóa đơn trên máy; cảnh báo của slot A → chỉ Brand Admin A.
    const recipientsOf = async (title: string) => {
      const res = await client.query<{ email: string; channel: string }>(
        `SELECT u.email, n.channel FROM notifications n JOIN users u ON u.id = n.recipient_user_id
          WHERE n.type = 'ALERT_RAISED' AND n.subject LIKE '%' || $1 ORDER BY u.email`,
        [title],
      );
      return res.rows;
    };
    expect(await recipientsOf('Máy ngắt kết nối kiểm thử bảo mật')).toEqual(
      [fx.brandAdminAEmail, fx.brandAdminBEmail]
        .sort()
        .map((email) => ({ email, channel: 'IN_APP' })),
    );
    expect(await recipientsOf('Hết nước hoa slot A1')).toEqual([
      { email: fx.brandAdminAEmail, channel: 'IN_APP' },
    ]);
  });

  it('test_FR_ALR_10_repeat_occurrence_not_renotified — lần lặp gộp vào cảnh báo đang mở không báo thêm', async () => {
    const raise = () =>
      alr.raiseAlert({
        brandId: fx.brandA,
        machineId: fx.machineId,
        slotId: fx.slots[1],
        type: 'CONSECUTIVE_DISPENSE_FAILURES',
        severity: 'HIGH',
        deduplicationKey: `REPEAT_NOTICE:${fx.slots[1]}`,
        title: 'Slot A2 xịt lỗi liên tiếp',
      });
    await raise();
    await raise();

    const res = await client.query<{ reference_id: string }>(
      `SELECT n.reference_id FROM notifications n
        WHERE n.type = 'ALERT_RAISED' AND n.subject LIKE '%Slot A2 xịt lỗi liên tiếp'`,
    );
    expect(res.rowCount).toBe(1);
    const alert = await client.query<{ id: string }>(
      `SELECT id FROM alerts WHERE deduplication_key = $1`,
      [`REPEAT_NOTICE:${fx.slots[1]}`],
    );
    expect(res.rows[0]!.reference_id).toBe(alert.rows[0]!.id);
  });

  it('test_FR_ALR_10_internal_alerts_not_sent_to_brands — quá hạn phiếu khiếu nại không báo thương hiệu', async () => {
    await alr.raiseAlert({
      brandId: fx.brandA,
      machineId: fx.machineId,
      type: 'REFUND_CLAIM_SLA_BREACHED',
      severity: 'HIGH',
      deduplicationKey: `SLA_INTERNAL:${fx.runId}`,
      title: 'Phiếu khiếu nại quá hạn kiểm thử',
    });
    const res = await client.query(
      `SELECT 1 FROM notifications WHERE type = 'ALERT_RAISED'
          AND subject LIKE '%Phiếu khiếu nại quá hạn kiểm thử'`,
    );
    expect(res.rowCount).toBe(0);
  });
});
