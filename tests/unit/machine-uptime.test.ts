/**
 * FR-RPT-13 (ADR-0038 mục 6.1): chia thời gian máy tồn tại thành bán được, mất kết nối, bảo trì, vô hiệu hóa.
 */

import { describe, expect, it } from 'vitest';
import {
  availabilityPercent,
  splitUptime,
  toMinutes,
} from '../../apps/api/src/modules/rpt/machine-uptime.js';

const T0 = new Date('2026-12-01T00:00:00Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

describe('splitUptime (FR-RPT-13)', () => {
  it('test_FR_RPT_13_mode_takes_precedence_over_connection — bảo trì khi đang mất kết nối tính là bảo trì', () => {
    const split = splitUptime({
      start: T0,
      end: at(100),
      connection: 'ONLINE',
      mode: 'NORMAL',
      changes: [
        { at: at(10), connection: 'UNSTABLE', mode: null },
        { at: at(20), connection: null, mode: 'DRAINING' },
        { at: at(30), connection: 'ONLINE', mode: null },
        { at: at(40), connection: null, mode: 'NORMAL' },
        { at: at(60), connection: null, mode: 'DISABLED' },
        { at: at(70), connection: 'OFFLINE', mode: null },
        { at: at(80), connection: null, mode: 'NORMAL' },
      ],
    });
    expect(split).toEqual({
      periodMs: 100 * 60_000,
      sellableMs: 30 * 60_000,
      offlineMs: 10 * 60_000 + 20 * 60_000,
      maintenanceMs: 20 * 60_000,
      disabledMs: 20 * 60_000,
    });
    expect(availabilityPercent(split)).toBe(30);
  });

  it('test_FR_RPT_13_changes_outside_window_ignored — thay đổi sau end không tính, tại start áp ngay', () => {
    const split = splitUptime({
      start: T0,
      end: at(60),
      connection: 'OFFLINE',
      mode: 'NORMAL',
      changes: [
        { at: T0, connection: 'ONLINE', mode: null },
        { at: at(90), connection: 'OFFLINE', mode: null },
      ],
    });
    expect(toMinutes(split.sellableMs)).toBe(60);
    expect(split.offlineMs).toBe(0);
  });

  it('test_FR_RPT_13_empty_period — máy không tồn tại trong khoảng thì tỷ lệ null', () => {
    const split = splitUptime({
      start: at(10),
      end: at(10),
      connection: 'ONLINE',
      mode: 'NORMAL',
      changes: [],
    });
    expect(split.periodMs).toBe(0);
    expect(availabilityPercent(split)).toBeNull();
  });
});
