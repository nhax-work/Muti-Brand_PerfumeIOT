import { describe, expect, it } from 'vitest';
import {
  buildSlotReconciliation,
  reconciliationResult,
  reportedPresence,
  type SlotReconciliationRow,
} from '../../apps/api/src/modules/iot/slot-reconciliation.js';

const NOW = new Date('2026-12-19T10:00:00Z');
const RULE = { online: true, now: NOW, maxAgeMs: 90_000 };

function row(overrides: Partial<SlotReconciliationRow> = {}): SlotReconciliationRow {
  return {
    slotId: 's-1',
    slotNumber: 1,
    bottleId: 'b-1',
    bottleIdentifier: 'BTL-1',
    productName: 'Aurore',
    installedAt: new Date('2026-12-01T00:00:00Z'),
    initialVolumeMl: '50.0000',
    currentEstimatedMl: '47.6400',
    calibratedDosageMl: '0.1200',
    presenceValue: '1.000000',
    presenceMeasuredAt: new Date(NOW.getTime() - 5_000),
    presenceReceivedAt: new Date(NOW.getTime() - 5_000),
    customerCount: 0,
    testCount: 0,
    ...overrides,
  };
}

describe('Đối chiếu bình theo slot (FR-IOT-16)', () => {
  it('test_FR_IOT_16_presence_needs_online_machine_and_fresh_reading', () => {
    expect(reportedPresence(row(), RULE)).toBe('PRESENT');
    expect(reportedPresence(row({ presenceValue: '0.000000' }), RULE)).toBe('ABSENT');
    expect(reportedPresence(row({ presenceValue: null }), RULE)).toBe('UNKNOWN');
    expect(reportedPresence(row(), { ...RULE, online: false })).toBe('UNKNOWN');
    const old = new Date(NOW.getTime() - 90_001);
    expect(reportedPresence(row({ presenceReceivedAt: old }), RULE)).toBe('UNKNOWN');
    // Đồng hồ lệch về tương lai cũng không tin.
    const future = new Date(NOW.getTime() + 1_000);
    expect(reportedPresence(row({ presenceReceivedAt: future }), RULE)).toBe('UNKNOWN');
    expect(reportedPresence(row({ presenceReceivedAt: null }), RULE)).toBe('UNKNOWN');
  });

  it('test_FR_IOT_16_result_table', () => {
    expect(reconciliationResult(true, 'PRESENT')).toBe('MATCH');
    expect(reconciliationResult(false, 'ABSENT')).toBe('MATCH');
    expect(reconciliationResult(true, 'ABSENT')).toBe('MISMATCH');
    expect(reconciliationResult(false, 'PRESENT')).toBe('MISMATCH');
    expect(reconciliationResult(true, 'UNKNOWN')).toBe('UNKNOWN');
    expect(reconciliationResult(false, 'UNKNOWN')).toBe('UNKNOWN');
  });

  it('test_FR_IOT_16_dispensed_ml_is_count_times_dosage', () => {
    const [item] = buildSlotReconciliation([row({ customerCount: 3, testCount: 2 })], RULE);
    expect(item).toMatchObject({
      customerDispensedMl: 0.36,
      testDispensedMl: 0.24,
      remainingMl: 47.64,
      bottle: { bottleId: 'b-1', identifier: 'BTL-1', initialVolumeMl: 50 },
    });
    const [uncalibrated] = buildSlotReconciliation(
      [row({ customerCount: 3, calibratedDosageMl: null })],
      RULE,
    );
    expect(uncalibrated!.customerDispensedMl).toBe(0);
  });

  it('test_FR_IOT_16_no_bottle_has_no_stock', () => {
    const [item] = buildSlotReconciliation(
      [row({ bottleId: null, bottleIdentifier: null, presenceValue: '0' })],
      RULE,
    );
    expect(item).toMatchObject({
      systemHasBottle: false,
      bottle: null,
      remainingMl: null,
      result: 'MATCH',
    });
  });
});
