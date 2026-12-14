import { describe, expect, it } from 'vitest';
import {
  EventMessage,
  HeartbeatMessage,
  TelemetryMessage,
  BottlePresence,
} from '../../apps/api/src/modules/iot/iot.messages.js';
import { deviceOperatingMode } from '../../apps/api/src/modules/iot/iot.service.js';

const common = { schema_version: 1, machine_serial: 'M001', ts: '2026-10-09T10:00:00Z' };
describe('Bottle presence payload', () => {
  it('known states require a fresh valid sample; unknown handles startup and failed reads', () => {
    for (const state of ['PRESENT', 'ABSENT']) {
      expect(
        BottlePresence.safeParse({ state, sample_valid: true, sample_age_ms: 100 }).success,
      ).toBe(true);
      for (const change of [
        { sample_valid: false },
        { sample_age_ms: null },
        { sample_age_ms: 101 },
      ])
        expect(
          BottlePresence.safeParse({ state, sample_valid: true, sample_age_ms: 0, ...change })
            .success,
        ).toBe(false);
    }
    expect(
      BottlePresence.safeParse({ state: 'UNKNOWN', sample_valid: false, sample_age_ms: null })
        .success,
    ).toBe(true);
    expect(
      BottlePresence.safeParse({ state: 'UNKNOWN', sample_valid: true, sample_age_ms: 0 }).success,
    ).toBe(true);
  });
  it('telemetry keeps the bottle state and strips unrelated nested fields', () => {
    const parsed = TelemetryMessage.parse({
      ...common,
      door_open: false,
      power_status: 'AC',
      slots: [
        {
          slot_number: 1,
          actuator_status: 'IDLE',
          bottle_presence: {
            state: 'ABSENT',
            sample_valid: true,
            sample_age_ms: 2,
            secret: 'discard',
          },
        },
      ],
    });
    expect(parsed.slots[0]?.bottle_presence?.state).toBe('ABSENT');
    expect(JSON.stringify(parsed)).not.toContain('discard');
  });
});
describe('MQTT device payload validation', () => {
  it('rejects invalid schema, timestamps and operating modes', () => {
    const heartbeat = {
      ...common,
      firmware_version: '1.0',
      configuration_version: 1,
      operating_mode: 'NORMAL',
    };
    expect(HeartbeatMessage.safeParse(heartbeat).success).toBe(true);
    for (const fields of [
      { schema_version: 2 },
      { ts: 'not-a-date' },
      { operating_mode: 'OTHER' },
    ]) {
      expect(HeartbeatMessage.safeParse({ ...heartbeat, ...fields }).success).toBe(false);
    }
  });
  it('rejects duplicate slots and invalid actuator status', () => {
    const slot = { slot_number: 1, actuator_status: 'IDLE' };
    const telemetry = { ...common, door_open: false, power_status: 'AC', slots: [slot] };
    expect(TelemetryMessage.safeParse(telemetry).success).toBe(true);
    expect(TelemetryMessage.safeParse({ ...telemetry, slots: [slot, slot] }).success).toBe(false);
    expect(
      TelemetryMessage.safeParse({ ...telemetry, slots: [{ ...slot, actuator_status: 'UNKNOWN' }] })
        .success,
    ).toBe(false);
  });
  it('requires a stable event identifier and a supported event type', () => {
    expect(
      EventMessage.safeParse({ ...common, device_event_id: 'M001-1-1', event_type: 'BOOT' })
        .success,
    ).toBe(true);
    expect(EventMessage.safeParse({ ...common, event_type: 'BOOT' }).success).toBe(false);
    expect(
      EventMessage.safeParse({ ...common, device_event_id: 'M001-1-1', event_type: 'BUTTON_WRONG' })
        .success,
    ).toBe(false);
  });
  it('accepts optional Wi-Fi from new firmware and strips password fields', () => {
    const message = TelemetryMessage.parse({
      ...common,
      door_open: false,
      power_status: 'AC',
      slots: [],
      wifi: {
        connected: true,
        ssid: 'Xi Muoi',
        role: 'BACKUP',
        rssi_dbm: -48,
        channel: 6,
        password: 'must-not-be-stored',
      },
    });
    expect(message.wifi).toEqual({
      connected: true,
      ssid: 'Xi Muoi',
      role: 'BACKUP',
      rssi_dbm: -48,
      channel: 6,
    });
    expect(JSON.stringify(message)).not.toContain('must-not-be-stored');
  });
  it.each([
    { connected: true, ssid: null, role: 'PRIMARY' },
    { connected: false, ssid: 'old-SSID', role: 'UNKNOWN' },
    { connected: true, ssid: '', role: 'PRIMARY' },
    { connected: true, ssid: 'x'.repeat(33), role: 'PRIMARY' },
    { connected: true, ssid: 'main', role: 'OTHER' },
    { connected: true, ssid: 'main', role: 'PRIMARY', rssi_dbm: 30 },
    { connected: true, ssid: 'main', role: 'PRIMARY', channel: 0 },
  ])('rejects malformed Wi-Fi snapshot %j', (wifi) => {
    expect(
      TelemetryMessage.safeParse({
        ...common,
        door_open: false,
        power_status: 'AC',
        slots: [],
        wifi,
      }).success,
    ).toBe(false);
  });
});

describe('Cấu hình gửi xuống thiết bị (mqtt.md §7)', () => {
  it('test_FR_MCH_09_draining_published_as_normal — DRAINING chỉ tồn tại ở backend', () => {
    expect(deviceOperatingMode('DRAINING')).toBe('NORMAL');
    expect(deviceOperatingMode('NORMAL')).toBe('NORMAL');
    expect(deviceOperatingMode('MAINTENANCE')).toBe('MAINTENANCE');
    expect(deviceOperatingMode('DISABLED')).toBe('DISABLED');
  });
});
