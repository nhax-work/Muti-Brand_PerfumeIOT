import { Logger } from '@nestjs/common';
import type { MachineConnectionStatus } from '@scentstation/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MqttMonitor } from '../../apps/api/src/adapters/mqtt/mqtt.monitor.js';
import { MqttClientAdapter } from '../../apps/api/src/adapters/mqtt/mqtt.client.js';
import { buildMqttMonitor } from '../../apps/api/src/modules/iot/iot.monitor.js';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';

const mock = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => void>(),
  connected: true,
  publishAsync: vi.fn(),
}));
vi.mock('mqtt', () => ({
  connect: () => ({
    get connected() {
      return mock.connected;
    },
    on: (event: string, handler: (...args: unknown[]) => void) => {
      mock.handlers.set(event, handler);
    },
    publishAsync: mock.publishAsync,
  }),
}));
afterEach(() => {
  vi.restoreAllMocks();
  mock.handlers.clear();
  mock.publishAsync.mockReset();
  mock.connected = true;
});

function fixture() {
  let now = new Date('2026-12-11T00:00:00Z');
  const monitor = new MqttMonitor({ now: () => now });
  return {
    monitor,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
const heartbeat = {
  firmware_version: 'esp-test',
  configuration_version: 12,
  operating_mode: 'NORMAL',
  uptime_sec: 120,
};
describe('Bộ đệm giám sát MQTT', () => {
  it('giữ thông số máy, cửa, mạng và từng cụm tải theo danh sách cho phép', () => {
    const { monitor } = fixture();
    monitor.record('scentstation/M001/telemetry', 'IN', 'ACCEPTED', {
      ts: '2026-12-11T00:00:00Z',
      door_open: true,
      power_status: 'AC',
      wifi: {
        connected: true,
        ssid: 'Demo',
        role: 'PRIMARY',
        rssi_dbm: -48,
        channel: 6,
        password: 'secret-wifi',
      },
      door_alarm: {
        sensor_present: true,
        inputs_valid: true,
        door_1_open: false,
        door_2_open: true,
        authorized: false,
        buzzer_on: true,
        secret: 'secret-alarm',
      },
      driver: {
        healthy: false,
        fault_code: 'READ_MISMATCH',
        hard_timeout: false,
        pcf_expected: 65535,
        pcf_actual: 65534,
        i2c_detail: 0,
        secret: 'secret-driver',
      },
      slots: [
        { slot_number: 1, actuator_status: 'IDLE', estimated_remaining_ml: 0 },
        {
          slot_number: 5,
          actuator_status: 'FAULT',
          bottle_presence: { state: 'ABSENT', sample_valid: true, sample_age_ms: 0 },
        },
        { slot_number: 6, actuator_status: 'RUNNING', estimated_remaining_ml: 123 },
      ],
    });
    const fields = monitor.snapshot('M001', true).latestTelemetry!.fields;
    expect(fields).toMatchObject({
      device_at: '2026-12-11T00:00:00Z',
      door_open: true,
      power_status: 'AC',
      wifi_connected: true,
      wifi_ssid: 'Demo',
      wifi_role: 'PRIMARY',
      wifi_rssi_dbm: -48,
      wifi_channel: 6,
      sensor_present: true,
      inputs_valid: true,
      door_1_open: false,
      door_2_open: true,
      authorized: false,
      buzzer_on: true,
      driver_healthy: false,
      fault_code: 'READ_MISMATCH',
      hard_timeout: false,
      pcf_expected: 65535,
      pcf_actual: 65534,
      i2c_detail: 0,
      slot_1_actuator_status: 'IDLE',
      slot_1_estimated_remaining_ml: 0,
      slot_5_actuator_status: 'FAULT',
      slot_5_bottle_state: 'ABSENT',
      slot_5_bottle_valid: true,
      slot_5_bottle_age_ms: 0,
    });
    expect(Object.keys(fields).some((key) => key.startsWith('slot_6_'))).toBe(false);
    expect(JSON.stringify(fields)).not.toContain('secret');
  });
  it('chỉ giữ trạng thái bình cho 5 vị trí, không lấy payload cảm biến tùy ý', () => {
    const { monitor } = fixture();
    monitor.record('scentstation/M001/telemetry', 'IN', 'ACCEPTED', {
      slots: [
        {
          slot_number: 1,
          bottle_presence: {
            state: 'PRESENT',
            sample_valid: true,
            sample_age_ms: 3,
            secret: 'discard',
          },
        },
        {
          slot_number: 5,
          bottle_presence: { state: 'ABSENT', sample_valid: true, sample_age_ms: 0 },
        },
        { slot_number: 6, bottle_presence: { state: 'PRESENT' } },
      ],
    });
    const fields = monitor.snapshot('M001', true).latestTelemetry?.fields;
    expect(fields).toEqual({
      slot_1_bottle_state: 'PRESENT',
      slot_1_bottle_valid: true,
      slot_1_bottle_age_ms: 3,
      slot_5_bottle_state: 'ABSENT',
      slot_5_bottle_valid: true,
      slot_5_bottle_age_ms: 0,
    });
  });
  it('giới hạn 100 bản tin mỗi máy, mới nhất trước, bộ đếm và dữ liệu máy khác độc lập', () => {
    const { monitor } = fixture();
    for (let i = 0; i < 105; ++i)
      monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', heartbeat);
    monitor.record('scentstation/M002/event', 'IN', 'REJECTED');
    const view = monitor.snapshot('M001', false);
    expect(view.messages).toHaveLength(100);
    expect(view.messages[0]!.id).toBe('105');
    expect(view.messages.at(-1)!.id).toBe('6');
    expect(view.counters).toEqual({ received: 105, sent: 0, rejected: 0, failed: 0 });
    expect(monitor.snapshot('M002', false).counters.rejected).toBe(1);
  });
  it('thu hồi theo TTL và giới hạn số máy; GET không kéo dài TTL', () => {
    const { monitor, advance } = fixture();
    for (let i = 0; i <= MqttMonitor.MAX_MACHINES; ++i)
      monitor.record(`scentstation/M${i}/event`, 'IN', 'ACCEPTED', { event_type: 'BOOT' });
    expect(monitor.snapshot('M0', false).messages).toHaveLength(0);
    expect(monitor.snapshot('M200', false).messages).toHaveLength(1);
    advance(MqttMonitor.TTL_MS);
    expect(monitor.snapshot('M200', false).messages).toHaveLength(0);
  });
  it('chỉ giữ thông số cho phép và hash đối chiếu; không giữ token/chữ ký/credential/payload lồng', () => {
    const { monitor } = fixture();
    const secret = 'DO-NOT-EXPOSE';
    const raw = {
      command_token: secret,
      signature: secret,
      password: secret,
      payload: { secret },
      slot_number: 1,
      command_type: 'DIAGNOSTIC',
      stage: 'ACK',
    };
    monitor.record('scentstation/M001/command', 'OUT', 'SENT', raw);
    monitor.record('scentstation/M001/command/result', 'IN', 'ACCEPTED', raw);
    monitor.record('scentstation/M001/event', 'IN', 'REJECTED', raw);
    const snapshot = monitor.snapshot('M001', true);
    expect(JSON.stringify(snapshot)).not.toContain(secret);
    expect(snapshot.messages[0]!.fields).toEqual({});
    expect(snapshot.messages[1]!.fields.command_ref).toMatch(/^[a-f0-9]{12}$/);
    expect(snapshot.messages[1]!.fields.command_ref).toBe(snapshot.messages[2]!.fields.command_ref);
  });
  it('không nhận topic ngoài phạm vi hoặc serial chứa wildcard', () => {
    const { monitor } = fixture();
    for (const topic of [
      'other/M001/heartbeat',
      'scentstation/+/heartbeat',
      'scentstation/M001/debug/raw',
    ])
      monitor.record(topic, 'IN', 'ACCEPTED', heartbeat);
    expect(monitor.snapshot('M001', false).messages).toHaveLength(0);
    expect(monitor.snapshot('+', false).messages).toHaveLength(0);
  });
});

describe('Xác nhận cấu hình và độ mới tín hiệu ESP', () => {
  const unstableSec =
    SPEC_CONSTRAINTS.HEARTBEAT_INTERVAL_SEC * SPEC_CONSTRAINTS.MACHINE_UNSTABLE_MISSED;
  const offlineSec = SPEC_CONSTRAINTS.MACHINE_OFFLINE_SEC;
  function setup() {
    const fx = fixture();
    const machine = {
      id: 'machine',
      serial_number: 'M001',
      status: 'ONLINE' as MachineConnectionStatus,
      last_seen_at: new Date('2026-12-11T00:00:00Z') as Date | null,
      firmware_version: 'esp-test',
      configuration_version: 12,
      simulator_enabled: false,
    };
    fx.monitor.configure();
    const view = (connected = true) =>
      buildMqttMonitor(machine, fx.monitor.snapshot('M001', connected), unstableSec, offlineSec);
    return { ...fx, machine, view };
  }
  it('test_FR_IOT_03_monitor_honors_last_will_until_a_new_heartbeat', () => {
    const { monitor, machine, view, advance } = setup();
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', heartbeat);
    expect(view().configuration.state).toBe('SYNCED');
    advance(1000);
    // Backend đã chấp nhận di chúc của kết nối đang dùng; heartbeat vẫn còn rất mới.
    machine.status = 'OFFLINE';
    monitor.record('scentstation/M001/status', 'IN', 'ACCEPTED', { state: 'OFFLINE' });
    expect(view().heartbeat).toMatchObject({ state: 'OFFLINE', ageSec: 1 });
    expect(view().configuration.state).toBe('UNKNOWN');
    advance(1000);
    expect(view().heartbeat.state).toBe('OFFLINE');
    // Chỉ heartbeat được backend ghi nhận mới khôi phục trạng thái và xác nhận cấu hình.
    machine.status = 'ONLINE';
    machine.last_seen_at = new Date('2026-12-11T00:00:02Z');
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', heartbeat);
    expect(view().heartbeat).toMatchObject({ state: 'ONLINE', ageSec: 0 });
    expect(view().configuration.state).toBe('SYNCED');
  });
  it('test_FR_IOT_03_monitor_ignores_stale_will_rejected_by_backend', () => {
    const { monitor, view } = setup();
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', heartbeat);
    monitor.record('scentstation/M001/status', 'IN', 'IGNORED', { state: 'OFFLINE' });
    expect(view().heartbeat.state).toBe('ONLINE');
    expect(view().configuration.state).toBe('SYNCED');
  });
  it.each([
    [unstableSec * 1000 - 1, 'ONLINE'],
    [unstableSec * 1000, 'UNSTABLE'],
    [offlineSec * 1000 - 1, 'UNSTABLE'],
    [offlineSec * 1000, 'OFFLINE'],
  ] as const)('test_FR_IOT_02_03_monitor_threshold_at_%i_ms_is_%s', (elapsed, state) => {
    const { view, advance } = setup();
    advance(elapsed);
    expect(view().heartbeat.state).toBe(state);
  });
  it('test_FR_IOT_02_monitor_does_not_promote_backend_unstable_status', () => {
    const { machine, view } = setup();
    machine.status = 'UNSTABLE';
    expect(view().heartbeat.state).toBe('UNSTABLE');
    expect(view().configuration.state).toBe('UNKNOWN');
  });
  it('publish thành công không phải xác nhận ESP nhận; heartbeat sai version còn chờ', () => {
    const { monitor, view } = setup();
    monitor.record('scentstation/M001/config', 'OUT', 'SENT', { configuration_version: 12 });
    expect(view().configuration).toMatchObject({
      state: 'UNKNOWN',
      publishedVersion: 12,
      reportedVersion: null,
    });
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', {
      ...heartbeat,
      configuration_version: 11,
    });
    expect(view().configuration.state).toBe('PENDING');
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', heartbeat);
    expect(view().configuration.state).toBe('SYNCED');
    expect(view(false).configuration.state).toBe('UNKNOWN');
  });
  it('heartbeat cũ không xác nhận đồng bộ và không phụ thuộc giờ thiết bị', () => {
    const { monitor, view, advance } = setup();
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', {
      ...heartbeat,
      ts: '2099-01-01T00:00:00Z',
    });
    advance(unstableSec * 1000);
    expect(view().heartbeat.state).toBe('UNSTABLE');
    expect(view().configuration.state).toBe('UNKNOWN');
    advance((offlineSec - unstableSec) * 1000);
    expect(view().heartbeat.state).toBe('OFFLINE');
  });
  it('không có heartbeat là UNKNOWN; ESP version cao hơn server được cảnh báo', () => {
    const { monitor, view, machine } = setup();
    monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', {
      ...heartbeat,
      configuration_version: 13,
    });
    expect(view().configuration.state).toBe('AHEAD');
    machine.last_seen_at = null;
    expect(view().heartbeat.state).toBe('UNKNOWN');
    expect(view().configuration.state).toBe('UNKNOWN');
  });
});

describe('Adapter giám sát cùng luồng MQTT thật', () => {
  it('ghi SENT sau publish hoàn tất; lỗi publish được ghi FAILED và vẫn throw cho retry', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const adapter = new MqttClientAdapter();
    adapter.connect('mqtt://user:private-password@broker', 'monitor-test');
    mock.handlers.get('connect')!();
    await adapter.publish(
      'scentstation/M001/config',
      { configuration_version: 12, signature: 'secret' },
      { qos: 1, retain: true },
    );
    expect(adapter.diagnostics('M001').messages[0]!.status).toBe('SENT');
    mock.publishAsync.mockRejectedValueOnce(new Error('private-publish-error'));
    await expect(adapter.publish('scentstation/M001/config', {}, { qos: 1 })).rejects.toThrow();
    const snapshot = adapter.diagnostics('M001');
    expect(snapshot.counters).toEqual({ received: 0, sent: 1, rejected: 0, failed: 1 });
    expect(JSON.stringify(snapshot)).not.toMatch(/private-password|private-publish-error|secret/);
  });
  it('schema/serial/nghiệp vụ bị từ chối không thay heartbeat; lỗi handler vẫn được ném để MQTT không ACK', async () => {
    const adapter = new MqttClientAdapter();
    const topic = 'scentstation/M001/heartbeat';
    const raw = Buffer.from(JSON.stringify(heartbeat));
    await adapter.observeInbound(topic, raw, async () => false);
    expect(adapter.diagnostics('M001').latestHeartbeat).toBeNull();
    await adapter.observeInbound(topic, raw, async () => true);
    expect(adapter.diagnostics('M001').latestHeartbeat).not.toBeNull();
    await expect(
      adapter.observeInbound(topic, raw, async () => {
        throw new Error('db-failed');
      }),
    ).rejects.toThrow('db-failed');
    expect(adapter.diagnostics('M001').messages[0]!.status).toBe('FAILED');
  });
});
