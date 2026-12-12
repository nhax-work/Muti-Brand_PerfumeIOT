import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const base = 'arduino/bench';
const local = readFileSync(`${base}/Test5PumpValves/Test5PumpValves.ino`, 'utf8');
const cloud = readFileSync(`${base}/Test5PumpValvesCloud/Test5PumpValvesCloud.ino`, 'utf8');

describe('Firmware cloud bàn thử breadboard', () => {
  it('dùng cùng chân với sơ đồ và sketch test Serial', () => {
    for (const group of ['BUTTON', 'PUMP', 'VALVE', 'LIGHT']) {
      const pattern = new RegExp(`\\b${group}_PINS\\[SLOT_COUNT\\] = \\{([^}]+)\\}`);
      const expected = pattern.exec(local)?.[1];
      expect(expected).toBeDefined();
      expect(pattern.exec(cloud)?.[1]).toBe(expected);
    }
  });

  it('chỉ nhận lệnh khách hợp lệ và chờ nhấn đúng nút', () => {
    expect(cloud).toContain('!verifyCommand(doc)');
    expect(cloud).toContain('topic("command") && !retained');
    expect(cloud).toContain('String(doc["dispense_type"] | "") != "CUSTOMER"');
    expect(cloud).toContain('state == DeviceState::WAITING && activeSlot == i');
  });

  it('mặc định khóa tải, không báo thành công khi test khô và hạ cả hai ngõ khi quá giờ', () => {
    expect(cloud).toContain('constexpr bool ENABLE_LOADS = false;');
    const dryRun = cloud.indexOf('if (!ENABLE_LOADS) {');
    const start = cloud.indexOf('if (!prepareValve(activeSlot');
    expect(dryRun).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(dryRun);
    expect(cloud.slice(dryRun, start)).toContain('rejectCommand(commandToken, "ACTUATOR_FAULT")');
    const cutoff = cloud.slice(
      cloud.indexOf('void ARDUINO_ISR_ATTR cutOffPumps'),
      cloud.indexOf('void stopOutputs'),
    );
    expect(cutoff).toContain('gpio_ll_set_level(&GPIO, PUMP_PINS[i], LOW)');
    expect(cutoff).toContain('gpio_ll_set_level(&GPIO, VALVE_PINS[i], LOW)');
  });
});
