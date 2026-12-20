/** MQTT → PostgreSQL thật: heartbeat, telemetry, khử trùng event và cấu hình 5 slot. */
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MqttClientAdapter } from '../../apps/api/src/adapters/mqtt/index.js';
import { AlrService } from '../../apps/api/src/modules/alr/index.js';
import { BottleCheckService } from '../../apps/api/src/modules/mch/index.js';
import { IotMqttGateway } from '../../apps/api/src/modules/iot/iot.mqtt.js';
import {
  IotService,
  type DeviceConfiguration,
} from '../../apps/api/src/modules/iot/iot.service.js';
import { APP_CONFIG, type AppConfig } from '../../apps/api/src/shared/config/index.js';
import { DATABASE, type Database } from '../../apps/api/src/shared/db/index.js';
import { DoorAccessStore } from '../../apps/api/src/shared/device/door-access.js';
import { createTestApp } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let iot: IotService;
let config: AppConfig;
let now: Date;
const handlers = new Map<string, (topic: string, payload: Buffer) => Promise<void> | void>();

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  app = await createTestApp();
  config = app.get(APP_CONFIG);
  now = new Date();
  iot = new IotService(
    app.get<Database>(DATABASE),
    { now: () => now },
    config,
    app.get(AlrService),
    new DoorAccessStore({ now: () => now }),
    app.get(BottleCheckService),
  );
  const adapter = app.get(MqttClientAdapter);
  vi.spyOn(adapter, 'subscribe').mockImplementation((pattern, _qos, handle) => {
    handlers.set(pattern, handle);
  });
  new IotMqttGateway(adapter, iot).start();
  await client.query('UPDATE machines SET simulator_enabled = false, status = $2 WHERE id = $1', [
    fx.machineId,
    'OFFLINE',
  ]);
}, 60_000);

afterAll(async () => {
  if (client && fx) {
    for (const table of ['sensor_readings', 'device_events', 'alerts']) {
      await client.query(`DELETE FROM ${table} WHERE machine_id = $1`, [fx.machineId]);
    }
    await cleanupIsolationFixture(client, fx);
  }
  await app?.close();
  await client?.end();
});

async function deliver(suffix: string, extra: Record<string, unknown>, serial = fx.machineSerial) {
  const message = {
    schema_version: 1,
    machine_serial: fx.machineSerial,
    ts: now.toISOString(),
    ...extra,
  };
  await handlers.get(`scentstation/+/${suffix}`)!(
    `scentstation/${serial}/${suffix}`,
    Buffer.from(JSON.stringify(message)),
  );
}

describe('IOT — MQTT ingestion and configuration', () => {
  it('lưu chi tiết mất liên lạc, khôi phục và khởi động lại mà không kết luận mất điện', async () => {
    await iot.heartbeat({
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: now.toISOString(),
      firmware_version: 'test',
      configuration_version: 0,
      operating_mode: 'NORMAL',
      uptime_sec: 1000,
    });
    now = new Date(now.getTime() + config.constraint('MACHINE_OFFLINE_SEC') * 1000 + 1000);
    await iot.sweepConnections();
    await iot.sweepConnections();
    const lost = await client.query(
      "SELECT payload FROM device_events WHERE machine_id=$1 AND event_type='CONNECTION_LOST'",
      [fx.machineId],
    );
    expect(lost.rowCount).toBe(1);
    expect(lost.rows[0].payload).toMatchObject({
      source: 'SERVER',
      cause: 'UNKNOWN',
      evidence: 'HEARTBEAT_TIMEOUT',
    });
    expect(lost.rows[0].payload.heartbeat_gap_sec).toBeGreaterThanOrEqual(
      config.constraint('MACHINE_OFFLINE_SEC'),
    );
    now = new Date(now.getTime() + 1000);
    await iot.heartbeat({
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: now.toISOString(),
      firmware_version: 'test',
      configuration_version: 0,
      operating_mode: 'NORMAL',
      uptime_sec: 2,
    });
    const events = await client.query(
      "SELECT event_type,payload FROM device_events WHERE machine_id=$1 AND event_type IN ('CONNECTION_RESTORED','DEVICE_RESTARTED')",
      [fx.machineId],
    );
    expect(events.rows.some((e) => e.event_type === 'CONNECTION_RESTORED')).toBe(true);
    expect(events.rows.find((e) => e.event_type === 'DEVICE_RESTARTED')?.payload).toMatchObject({
      cause: 'UNKNOWN',
      evidence: 'UPTIME_RESET',
      previous_uptime_sec: 1000,
      uptime_sec: 2,
    });
    await client.query(
      "DELETE FROM device_events WHERE machine_id=$1 AND payload->>'source'='SERVER'",
      [fx.machineId],
    );
    await client.query('DELETE FROM alerts WHERE machine_id=$1', [fx.machineId]);
    await client.query(
      "UPDATE machines SET status='OFFLINE',last_seen_at=NULL,last_uptime_sec=NULL WHERE id=$1",
      [fx.machineId],
    );
  });
  it('test_FR_IOT_01_heartbeat_updates_connection_without_overwriting_operator_mode', async () => {
    await client.query('UPDATE machines SET operating_mode = $2 WHERE id = $1', [
      fx.machineId,
      'MAINTENANCE',
    ]);
    await deliver('heartbeat', {
      firmware_version: 'esp-5slot-test',
      configuration_version: 0,
      operating_mode: 'NORMAL',
    });
    const row = (
      await client.query(
        'SELECT status, last_seen_at, firmware_version, operating_mode FROM machines WHERE id = $1',
        [fx.machineId],
      )
    ).rows[0];
    expect(row).toMatchObject({
      status: 'ONLINE',
      firmware_version: 'esp-5slot-test',
      operating_mode: 'MAINTENANCE',
    });
    expect(row.last_seen_at.getTime()).toBe(now.getTime());
    const histories = await client.query(
      'SELECT to_connection_status FROM machine_status_histories WHERE machine_id = $1 AND source = $2',
      [fx.machineId, 'HEARTBEAT'],
    );
    expect(histories.rows).toContainEqual({ to_connection_status: 'ONLINE' });
  });

  it('test_FR_IOT_09_topic_mismatch_cannot_update_another_machine', async () => {
    await deliver(
      'heartbeat',
      { firmware_version: 'spoofed', configuration_version: 1, operating_mode: 'NORMAL' },
      'ANOTHER-MACHINE',
    );
    expect(
      (await client.query('SELECT firmware_version FROM machines WHERE id = $1', [fx.machineId]))
        .rows[0].firmware_version,
    ).toBe('esp-5slot-test');
  });

  it('test_FR_IOT_04_records_five_actuators_without_overwriting_inventory', async () => {
    const before = await client.query(
      'SELECT estimated_remaining_ml FROM machine_slots WHERE machine_id = $1 ORDER BY slot_number',
      [fx.machineId],
    );
    await deliver('telemetry', {
      door_open: false,
      power_status: 'AC',
      slots: [1, 2, 3, 4, 5].map((slot) => ({
        slot_number: slot,
        actuator_status: 'IDLE',
        estimated_remaining_ml: 999,
      })),
    });
    const readings = await client.query(
      'SELECT slot_id, measured_at FROM sensor_readings WHERE machine_id = $1 AND reading_type = $2',
      [fx.machineId, 'ACTUATOR_STATUS'],
    );
    expect(readings.rowCount).toBe(5);
    expect(new Set(readings.rows.map((r) => r.slot_id))).toEqual(new Set(fx.slots));
    expect(readings.rows[0].measured_at.getTime()).toBe(now.getTime());
    const after = await client.query(
      'SELECT estimated_remaining_ml FROM machine_slots WHERE machine_id = $1 ORDER BY slot_number',
      [fx.machineId],
    );
    expect(after.rows).toEqual(before.rows);
  });

  it('test_FR_IOT_04_unknown_slot_rejects_entire_telemetry_message', async () => {
    const count = async () =>
      (
        await client.query('SELECT count(*) FROM sensor_readings WHERE machine_id = $1', [
          fx.machineId,
        ])
      ).rows[0].count;
    const before = await count();
    await deliver('telemetry', {
      door_open: true,
      power_status: 'AC',
      slots: [
        { slot_number: 1, actuator_status: 'IDLE' },
        { slot_number: 99, actuator_status: 'RUNNING' },
      ],
    });
    expect(await count()).toBe(before);
  });

  it('test_FR_IOT_10_replayed_event_is_stored_once', async () => {
    const event = {
      device_event_id: `${fx.machineSerial}-test-1`,
      event_type: 'BOOT',
      payload: { delivery_sensor_present: false },
    };
    await deliver('event', event);
    await deliver('event', event);
    const result = await client.query(
      'SELECT payload FROM device_events WHERE machine_id = $1 AND device_event_id = $2',
      [fx.machineId, event.device_event_id],
    );
    expect(result.rowCount).toBe(1);
    expect(result.rows[0].payload.delivery_sensor_present).toBe(false);
  });

  it('test_FR_IOT_02_03_marks_unstable_then_offline_and_records_alert_once', async () => {
    now = new Date(
      now.getTime() +
        config.constraint('HEARTBEAT_INTERVAL_SEC') *
          config.constraint('MACHINE_UNSTABLE_MISSED') *
          1000,
    );
    await iot.sweepConnections();
    expect(
      (await client.query('SELECT status FROM machines WHERE id = $1', [fx.machineId])).rows[0]
        .status,
    ).toBe('UNSTABLE');
    now = new Date(now.getTime() + config.constraint('MACHINE_OFFLINE_SEC') * 1000);
    await iot.sweepConnections();
    await iot.sweepConnections();
    expect(
      (await client.query('SELECT status FROM machines WHERE id = $1', [fx.machineId])).rows[0]
        .status,
    ).toBe('OFFLINE');
    expect(
      (
        await client.query('SELECT count(*) FROM alerts WHERE machine_id = $1 AND type = $2', [
          fx.machineId,
          'MACHINE_OFFLINE',
        ])
      ).rows[0].count,
    ).toBe('1');
  });

  it('test_FR_IOT_06_publishes_five_slot_configuration_and_retries_failed_publish', async () => {
    const publish = vi.fn(async (_message: DeviceConfiguration) => {});
    await iot.syncConfigurations(publish);
    const messages = () =>
      publish.mock.calls.map(([m]) => m).filter((m) => m.machineSerial === fx.machineSerial);
    expect(messages()[0]?.payload.slots).toHaveLength(5);
    expect(messages()[0]?.payload.operating_mode).toBe('MAINTENANCE');
    await iot.syncConfigurations(publish);
    expect(messages()).toHaveLength(1);
    await client.query('UPDATE machines SET operating_mode = $2 WHERE id = $1', [
      fx.machineId,
      'NORMAL',
    ]);
    await expect(
      iot.syncConfigurations(async () => {
        throw new Error('broker disconnected');
      }),
    ).rejects.toThrow('broker disconnected');
    await iot.syncConfigurations(publish);
    expect(messages()).toHaveLength(2);
    expect(messages()[1]!.payload.configuration_version).toBeGreaterThan(
      messages()[0]!.payload.configuration_version,
    );
  });

  it('test_FR_IOT_06_device_version_ahead_after_db_reset — thiết bị giữ version cao hơn CSDL thì lần đẩy sau vượt nó', async () => {
    await client.query('UPDATE machines SET configuration_version = 5 WHERE id = $1', [
      fx.machineId,
    ]);
    await deliver('heartbeat', {
      firmware_version: 'esp-5slot-test',
      configuration_version: 42742,
      operating_mode: 'MAINTENANCE',
    });
    const publish = vi.fn(async (_message: DeviceConfiguration) => {});
    await iot.syncConfigurations(publish);
    const sent = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.machineSerial === fx.machineSerial);
    expect(sent?.payload).toMatchObject({ configuration_version: 42743, operating_mode: 'NORMAL' });

    // Version thiết bị thấp hơn (bản tin cũ đến trễ) không kéo CSDL lùi lại.
    await deliver('heartbeat', {
      firmware_version: 'esp-5slot-test',
      configuration_version: 7,
      operating_mode: 'NORMAL',
    });
    expect(
      (
        await client.query('SELECT configuration_version FROM machines WHERE id = $1', [
          fx.machineId,
        ])
      ).rows[0].configuration_version,
    ).toBe(42743);
  });
});

it('test_FR_IOT_05_wifi_switch_events_are_durable_deduplicated_and_ignore_old_telemetry', async () => {
  await client.query(
    "DELETE FROM sensor_readings WHERE machine_id = $1 AND reading_type = 'WIFI_STATUS'",
    [fx.machineId],
  );
  await client.query(
    "DELETE FROM device_events WHERE machine_id = $1 AND event_type IN ('WIFI_BACKUP_CONNECTED', 'WIFI_PRIMARY_RESTORED')",
    [fx.machineId],
  );
  const start = now.getTime();
  const send = async (offset: number, role: 'PRIMARY' | 'BACKUP', ssid: string) => {
    now = new Date(start + offset);
    await iot.telemetry({
      schema_version: 1,
      machine_serial: fx.machineSerial,
      ts: now.toISOString(),
      door_open: false,
      power_status: 'AC',
      slots: [],
      wifi: { connected: true, role, ssid },
    });
  };
  await send(0, 'PRIMARY', 'Main');
  await send(1000, 'BACKUP', 'Backup');
  await send(2000, 'BACKUP', 'Backup');
  await send(3000, 'PRIMARY', 'Main');
  // Bản tin cũ tới muộn không được ghi một lần chuyển mạng giả.
  now = new Date(start + 4000);
  await iot.telemetry({
    schema_version: 1,
    machine_serial: fx.machineSerial,
    ts: new Date(start + 1500).toISOString(),
    door_open: false,
    power_status: 'AC',
    slots: [],
    wifi: { connected: true, role: 'BACKUP', ssid: 'Backup' },
  });
  await send(5000, 'PRIMARY', 'Main');
  const events = await client.query(
    "SELECT event_type, payload FROM device_events WHERE machine_id = $1 AND event_type IN ('WIFI_BACKUP_CONNECTED', 'WIFI_PRIMARY_RESTORED') ORDER BY occurred_at",
    [fx.machineId],
  );
  expect(events.rows).toEqual([
    {
      event_type: 'WIFI_BACKUP_CONNECTED',
      payload: expect.objectContaining({
        source: 'SERVER',
        evidence: 'WIFI_TELEMETRY',
        previous_ssid: 'Main',
        ssid: 'Backup',
      }),
    },
    {
      event_type: 'WIFI_PRIMARY_RESTORED',
      payload: expect.objectContaining({
        source: 'SERVER',
        evidence: 'WIFI_TELEMETRY',
        previous_ssid: 'Backup',
        ssid: 'Main',
      }),
    },
  ]);
});

describe('IOT — tin di chúc MQTT (ADR-0062 mục 8)', () => {
  const status = async () =>
    (await client.query('SELECT status FROM machines WHERE id = $1', [fx.machineId])).rows[0]
      .status as string;
  const heartbeat = (connectionId?: string) =>
    deliver('heartbeat', {
      firmware_version: 'will-test',
      configuration_version: 0,
      operating_mode: 'NORMAL',
      ...(connectionId ? { connection_id: connectionId } : {}),
    });
  const will = (connectionId: string) =>
    deliver('status', { state: 'OFFLINE', connection_id: connectionId });
  const offlineAlerts = async () =>
    Number(
      (
        await client.query('SELECT count(*) FROM alerts WHERE machine_id = $1 AND type = $2', [
          fx.machineId,
          'MACHINE_OFFLINE',
        ])
      ).rows[0].count,
    );

  beforeEach(async () => {
    await client.query('DELETE FROM alerts WHERE machine_id = $1', [fx.machineId]);
    await client.query(
      "DELETE FROM device_events WHERE machine_id = $1 AND payload->>'source' = 'SERVER'",
      [fx.machineId],
    );
    now = new Date(now.getTime() + 1000);
  });

  it('test_FR_IOT_03_broker_will_marks_offline_without_waiting_offline_threshold', async () => {
    await heartbeat('a1b2c3d4e5f60718');
    expect(await status()).toBe('ONLINE');
    now = new Date(now.getTime() + 1000);
    await will('a1b2c3d4e5f60718');
    expect(await status()).toBe('OFFLINE');
    const lost = await client.query(
      "SELECT payload FROM device_events WHERE machine_id = $1 AND event_type = 'CONNECTION_LOST'",
      [fx.machineId],
    );
    expect(lost.rows).toHaveLength(1);
    expect(lost.rows[0].payload).toMatchObject({
      source: 'SERVER',
      previous_status: 'ONLINE',
      status: 'OFFLINE',
      evidence: 'BROKER_WILL',
      connection_id: 'a1b2c3d4e5f60718',
      heartbeat_gap_sec: 1,
    });
    const history = await client.query(
      `SELECT from_connection_status, to_connection_status FROM machine_status_histories
        WHERE machine_id = $1 AND source = 'SYSTEM' AND occurred_at = $2`,
      [fx.machineId, now],
    );
    expect(history.rows).toEqual([
      { from_connection_status: 'ONLINE', to_connection_status: 'OFFLINE' },
    ]);
    expect(await offlineAlerts()).toBe(1);
    // Broker phát lại (QoS 1) cùng tin: máy đã OFFLINE, không thêm sự kiện hay cảnh báo.
    await will('a1b2c3d4e5f60718');
    expect(await offlineAlerts()).toBe(1);
  });

  it('test_FR_IOT_03_sweep_never_restores_online_after_will — chỉ heartbeat mới đưa máy về ONLINE', async () => {
    await heartbeat('0badc0de0badc0de');
    await will('0badc0de0badc0de');
    expect(await status()).toBe('OFFLINE');
    // last_seen_at vẫn mới hơn mọi ngưỡng, nhưng quét định kỳ không được nâng trạng thái.
    await iot.sweepConnections();
    expect(await status()).toBe('OFFLINE');
    now = new Date(now.getTime() + 5_000);
    await heartbeat('feedfacefeedface');
    expect(await status()).toBe('ONLINE');
    const restored = await client.query(
      `SELECT payload FROM device_events
        WHERE machine_id = $1 AND event_type = 'CONNECTION_RESTORED' AND occurred_at = $2`,
      [fx.machineId, now],
    );
    expect(restored.rows).toHaveLength(1);
    expect(restored.rows[0].payload).toMatchObject({
      previous_status: 'OFFLINE',
      evidence: 'HEARTBEAT_RECEIVED',
    });
  });

  it('test_FR_IOT_03_stale_will_of_old_connection_is_ignored', async () => {
    await heartbeat('1111111111111111');
    // Máy khởi động lại nhanh: heartbeat của kết nối mới tới trước di chúc của kết nối cũ.
    await heartbeat('2222222222222222');
    await will('1111111111111111');
    expect(await status()).toBe('ONLINE');
    expect(await offlineAlerts()).toBe(0);
  });

  it('test_FR_IOT_03_will_ignored_when_heartbeat_has_no_connection_id', async () => {
    // Firmware cũ không gửi connection_id; backend vừa khởi động lại cũng chưa biết mã nào.
    await heartbeat();
    await will('3333333333333333');
    expect(await status()).toBe('ONLINE');
  });

  it('test_FR_IOT_09_will_on_another_machine_topic_is_rejected', async () => {
    await heartbeat('4444444444444444');
    await deliver('status', { state: 'OFFLINE', connection_id: '4444444444444444' }, 'ANOTHER');
    await deliver('status', { state: 'ONLINE', connection_id: '4444444444444444' });
    await deliver('status', { state: 'OFFLINE', connection_id: 'NOT-HEX' });
    expect(await status()).toBe('ONLINE');
  });
});
