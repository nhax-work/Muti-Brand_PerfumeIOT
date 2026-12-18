import { describe, expect, it } from 'vitest';
import { MqttMonitor } from '../../apps/api/src/adapters/mqtt/mqtt.monitor.js';
import type { MqttClientAdapter } from '../../apps/api/src/adapters/mqtt/mqtt.client.js';
import { buildKioskDiagnostics } from '../../apps/api/src/modules/ord/kiosk-diagnostics.js';
import { OrdService } from '../../apps/api/src/modules/ord/ord.service.js';
import type { OrdQueries } from '../../apps/api/src/modules/ord/ord.queries.js';

const at = new Date('2026-12-18T00:00:00Z');
function fixture() {
  const monitor = new MqttMonitor({ now: () => at });
  monitor.configure();
  monitor.record('scentstation/M001/heartbeat', 'IN', 'ACCEPTED', {
    firmware_version: 'esp-test',
    configuration_version: 12,
    operating_mode: 'NORMAL',
    uptime_sec: 0,
  });
  monitor.record('scentstation/M001/telemetry', 'IN', 'ACCEPTED', {
    door_open: true,
    power_status: 'AC',
    door_alarm: {
      sensor_present: true,
      inputs_valid: true,
      door_1_open: false,
      door_2_open: true,
      authorized: false,
      buzzer_on: true,
    },
    driver: {
      healthy: true,
      fault_code: 'NONE',
      pcf_expected: 65535,
      pcf_actual: 65535,
      i2c_detail: 0,
    },
    slots: [
      {
        slot_number: 1,
        actuator_status: 'IDLE',
        bottle_presence: { state: 'PRESENT', sample_valid: true, sample_age_ms: 0 },
      },
    ],
  });
  return monitor;
}
describe('Thông số MQTT trên kiosk', () => {
  it('dùng đúng heartbeat/telemetry của web và tách hai cửa, không đưa lệnh vào danh mục', () => {
    const monitor = fixture();
    monitor.record('scentstation/M001/command', 'OUT', 'SENT', {
      command_token: 'private-token',
      signature: 'private-signature',
      slot_number: 1,
      command_type: 'DISPENSE',
    });
    const snapshot = monitor.snapshot('M001', true);
    const result = buildKioskDiagnostics(snapshot);
    expect(result.telemetry?.fields).toEqual(snapshot.latestTelemetry?.fields);
    expect(result.telemetry?.fields).toMatchObject({
      door_1_open: false,
      door_2_open: true,
      slot_1_actuator_status: 'IDLE',
      slot_1_bottle_state: 'PRESENT',
    });
    expect(result.heartbeat?.fields.uptime_sec).toBe(0);
    expect(result.brokerState).toBe('CONNECTED');
    expect(JSON.stringify(result)).not.toMatch(/private-token|private-signature|command_ref/);
    expect(buildKioskDiagnostics(monitor.snapshot('M002', true)).telemetry).toBeNull();
  });
  it('bản tin bị từ chối không thay thế số đo hợp lệ; buffer trống không suy ra trạng thái máy', () => {
    const monitor = fixture();
    monitor.record('scentstation/M001/telemetry', 'IN', 'REJECTED', {
      door_alarm: { door_1_open: true, door_2_open: false },
    });
    expect(
      buildKioskDiagnostics(monitor.snapshot('M001', false)).telemetry?.fields.door_1_open,
    ).toBe(false);
    const empty = buildKioskDiagnostics(new MqttMonitor({ now: () => at }).snapshot('M001', false));
    expect(empty).toEqual({
      observedAt: at.toISOString(),
      brokerState: 'DISABLED',
      heartbeat: null,
      telemetry: null,
    });
  });
  it('catalog trả đúng máy, hai cửa độc lập và dữ liệu giám sát cùng nguồn', async () => {
    const monitor = fixture();
    const requested: string[] = [];
    const queries = {
      findMachineBySerial: async () => ({
        id: 'machine-1',
        serialNumber: 'M001',
        status: 'ONLINE',
        operatingMode: 'NORMAL',
      }),
      listSlotOffers: async () => [],
      latestBottleReadings: async () => [],
      latestDoorReadings: async () => [
        { reading_type: 'DOOR_1_OPEN', numeric_value: '0', measured_at: at, received_at: at },
        { reading_type: 'DOOR_2_OPEN', numeric_value: '1', measured_at: at, received_at: at },
      ],
    };
    const service = new OrdService(
      queries as unknown as OrdQueries,
      undefined as never,
      undefined as never,
      undefined as never,
      { constraint: () => 90 } as never,
      { now: () => at },
      undefined as never,
      undefined,
      {
        diagnostics: (serial: string) => {
          requested.push(serial);
          return monitor.snapshot(serial, true);
        },
      } as MqttClientAdapter,
    );
    const catalog = await service.getKioskCatalog('M001');
    expect(requested).toEqual(['M001']);
    expect(catalog.doors?.map((door) => door.status)).toEqual(['CLOSED', 'OPEN']);
    expect(catalog.diagnostics?.telemetry?.fields.door_2_open).toBe(true);
  });
});
