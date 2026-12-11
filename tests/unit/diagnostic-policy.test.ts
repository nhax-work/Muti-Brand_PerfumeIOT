import { describe, expect, it } from 'vitest';
import {
  diagnosticMachineAllowed,
  diagnosticSlotAllowed,
} from '../../apps/api/src/shared/device/diagnostic-policy.js';
import { TelemetryMessage, telemetrySlots } from '../../apps/api/src/modules/iot/iot.messages.js';

describe('Quyền chạy chẩn đoán và slot gửi xuống ESP', () => {
  it.each(['NORMAL', 'MAINTENANCE'])('cho chẩn đoán ở %s', (mode) => {
    expect(diagnosticMachineAllowed(mode)).toBe(true);
  });
  it.each(['DISABLED', 'DRAINING', 'unknown'])('không chen chẩn đoán khi máy ở %s', (mode) => {
    expect(diagnosticMachineAllowed(mode)).toBe(false);
  });
  it('slot bảo trì có liều vẫn được chẩn đoán, slot DISABLED hoặc liều hỏng thì không', () => {
    expect(diagnosticSlotAllowed('MAINTENANCE', '0.12')).toBe(true);
    expect(diagnosticSlotAllowed('AVAILABLE', 0.12)).toBe(true);
    expect(diagnosticSlotAllowed('DISABLED', 0.12)).toBe(false);
    for (const dose of [null, 0, -1, 'bad', Infinity]) {
      expect(diagnosticSlotAllowed('MAINTENANCE', dose)).toBe(false);
    }
  });
});

const base = {
  schema_version: 1,
  machine_serial: 'M001',
  ts: '2026-12-09T00:00:00Z',
  door_open: false,
  power_status: 'AC',
  slots: [
    { slot_number: 1, actuator_status: 'IDLE' },
    { slot_number: 2, actuator_status: 'IDLE' },
  ],
};
const driver = {
  healthy: false,
  hard_timeout: false,
  fault_code: 'READ_MISMATCH',
  pcf_expected: 65503,
  pcf_actual: 64543,
  i2c_detail: 0,
};
describe('Telemetry driver chung', () => {
  it('đọc được bản tin cũ và giữ nguyên trạng thái của slot', () => {
    const message = TelemetryMessage.parse(base);
    expect(telemetrySlots(message)).toEqual(base.slots);
  });
  it('driver lỗi khóa mọi tải dù trạng thái slot còn IDLE, giữ snapshot đầu tiên', () => {
    const message = TelemetryMessage.parse({ ...base, driver });
    expect(telemetrySlots(message).map((s) => s.actuator_status)).toEqual(['FAULT', 'FAULT']);
    expect(message.driver).toEqual(driver);
    expect(message.slots[0]?.actuator_status).toBe('IDLE'); // No mutation of received evidence.
  });
  it('hard cutoff vẫn là FAULT dù client để healthy=true', () => {
    const message = TelemetryMessage.parse({
      ...base,
      driver: { ...driver, healthy: true, hard_timeout: true, fault_code: 'HARD_TIMEOUT' },
    });
    expect(telemetrySlots(message).every((s) => s.actuator_status === 'FAULT')).toBe(true);
  });
  it('từ chối số đọc PCF ngoài 16 bit', () => {
    expect(
      TelemetryMessage.safeParse({ ...base, driver: { ...driver, pcf_actual: 65536 } }).success,
    ).toBe(false);
  });
});
