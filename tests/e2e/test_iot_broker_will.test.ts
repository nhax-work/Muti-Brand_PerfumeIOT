/**
 * Broker thật phát tin di chúc khi kết nối thiết bị đứt mà không có DISCONNECT (ADR-0062 mục 8,
 * mqtt.md §2.1). Mô phỏng thiết bị bằng mqtt.js; không thay thế thử rút điện ESP32 thật.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { connectAsync, type MqttClient } from 'mqtt';
import { expect, it } from 'vitest';
import { MqttClientAdapter } from '../../apps/api/src/adapters/mqtt/index.js';
import { IotMqttGateway } from '../../apps/api/src/modules/iot/iot.mqtt.js';
import { createTestApp } from '../integration/helpers/app.js';
import { openRawClient } from '../integration/helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
} from '../integration/helpers/seed-isolation.js';

it('test_FR_IOT_03_real_broker_will_marks_offline_and_stale_will_is_ignored', async () => {
  const db = await openRawClient();
  const fx = await seedIsolationFixture(db);
  const app = await createTestApp();
  const broker = process.env['MQTT_URL_TEST'] ?? 'mqtt://127.0.0.1:1883';
  const topic = `scentstation/${fx.machineSerial}`;
  const devices: MqttClient[] = [];
  const status = async () =>
    (await db.query('SELECT status FROM machines WHERE id = $1', [fx.machineId])).rows[0]
      .status as string;

  // Giống firmware: client id và connection_id mới mỗi lần kết nối, di chúc QoS 1 không retain.
  const connectDevice = async () => {
    const connectionId = randomBytes(8).toString('hex');
    const device = await connectAsync(broker, {
      clientId: `machine-${fx.machineSerial}-${connectionId}`,
      keepalive: 15,
      clean: true,
      will: {
        topic: `${topic}/status`,
        payload: Buffer.from(
          JSON.stringify({
            schema_version: 1,
            machine_serial: fx.machineSerial,
            ts: new Date().toISOString(),
            state: 'OFFLINE',
            connection_id: connectionId,
          }),
        ),
        qos: 1,
        retain: false,
      },
    });
    devices.push(device);
    const heartbeat = () =>
      device.publishAsync(
        `${topic}/heartbeat`,
        JSON.stringify({
          schema_version: 1,
          machine_serial: fx.machineSerial,
          ts: new Date().toISOString(),
          firmware_version: 'will-broker-test',
          configuration_version: 0,
          operating_mode: 'NORMAL',
          connection_id: connectionId,
        }),
      );
    return { device, connectionId, heartbeat };
  };
  // Mất điện/Wi-Fi: socket đứt, không có gói DISCONNECT.
  const cutPower = (device: MqttClient) => device.stream.destroy();
  const lostEvents = async () =>
    (
      await db.query(
        "SELECT payload FROM device_events WHERE machine_id = $1 AND event_type = 'CONNECTION_LOST'",
        [fx.machineId],
      )
    ).rows.map((row) => row.payload as Record<string, unknown>);

  try {
    await db.query(
      "UPDATE machines SET simulator_enabled = false, status = 'OFFLINE' WHERE id = $1",
      [fx.machineId],
    );
    const adapter = app.get(MqttClientAdapter);
    app.get(IotMqttGateway).start();
    adapter.connect(broker, `will-api-${randomUUID()}`);
    await expect.poll(() => adapter.connected, { timeout: 10000 }).toBe(true);

    const first = await connectDevice();
    await expect
      .poll(
        async () => {
          await first.heartbeat();
          return status();
        },
        { timeout: 10000 },
      )
      .toBe('ONLINE');

    // Kết nối mới gửi heartbeat trước, rồi kết nối cũ mới đứt: di chúc cũ không được hạ máy.
    const second = await connectDevice();
    await second.heartbeat();
    await expect
      .poll(
        async () =>
          (
            await db.query(
              "SELECT count(*) FROM machine_status_histories WHERE machine_id = $1 AND source = 'HEARTBEAT'",
              [fx.machineId],
            )
          ).rows[0].count,
      )
      .not.toBe('0');
    // Heartbeat QoS 0 không có xác nhận: chờ chắc chắn backend đã ghi nhận mã kết nối mới.
    await new Promise((resolve) => setTimeout(resolve, 500));
    cutPower(first.device);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await status()).toBe('ONLINE');
    expect(await lostEvents()).toHaveLength(0);

    // Kết nối đang dùng đứt: OFFLINE ngay, không chờ MACHINE_OFFLINE_SEC (90 giây).
    cutPower(second.device);
    await expect.poll(status, { timeout: 5000 }).toBe('OFFLINE');
    expect(await lostEvents()).toEqual([
      expect.objectContaining({ evidence: 'BROKER_WILL', connection_id: second.connectionId }),
    ]);

    // Ngắt có chủ đích (đổi Wi-Fi) gửi DISCONNECT: broker bỏ di chúc.
    const third = await connectDevice();
    await expect
      .poll(
        async () => {
          await third.heartbeat();
          return status();
        },
        { timeout: 10000 },
      )
      .toBe('ONLINE');
    await third.device.endAsync();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await status()).toBe('ONLINE');
  } finally {
    for (const device of devices) device.end(true);
    await app.close();
    await db.query(
      "DELETE FROM device_events WHERE machine_id = $1 AND payload->>'source' = 'SERVER'",
      [fx.machineId],
    );
    await db.query('DELETE FROM alerts WHERE machine_id = $1', [fx.machineId]);
    await cleanupIsolationFixture(db, fx);
    await db.end();
  }
}, 60_000);
