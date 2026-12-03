/** Dựng lần máy ngừng bán từ lịch sử trạng thái (FR-SLT-57, ADR-0037 mục 5.1). */

import { describe, expect, it } from 'vitest';
import {
  compensatedDays,
  outageSegments,
  type MachineStateChange,
  type OutageTimelineInput,
} from '../../apps/api/src/modules/slt/outage-timeline.js';

const at = (hour: number) => new Date(Date.UTC(2026, 11, 1) + hour * 3_600_000);
const connection = (
  hour: number,
  value: NonNullable<MachineStateChange['connection']>,
): MachineStateChange => ({ at: at(hour), connection: value, mode: null });
const mode = (
  hour: number,
  value: NonNullable<MachineStateChange['mode']>,
): MachineStateChange => ({ at: at(hour), connection: null, mode: value });

/** Dựng rồi đổi về giờ tính từ mốc bắt đầu, cho dễ đọc. */
function hours(input: Partial<OutageTimelineInput>): (readonly [number, number | null])[] {
  const toHour = (d: Date) => (d.getTime() - at(0).getTime()) / 3_600_000;
  return outageSegments({
    from: at(0),
    initial: { connection: 'ONLINE', mode: 'NORMAL' },
    changes: [],
    inspections: [],
    until: at(200),
    startsWithOutage: false,
    ...input,
  }).map((s) => [toHour(s.startedAt), s.endedAt && toHour(s.endedAt)] as const);
}

describe('test_FR_SLT_57_outage_timeline', () => {
  it('mất kết nối rồi có lại là một lần; UNSTABLE cũng là ngừng bán như kiosk', () => {
    expect(
      hours({
        changes: [connection(10, 'UNSTABLE'), connection(12, 'OFFLINE'), connection(40, 'ONLINE')],
      }),
    ).toEqual([[10, 40]]);
  });

  it('hai nguyên nhân chồng nhau hoặc nối nhau là một lần', () => {
    expect(
      hours({
        changes: [
          connection(10, 'OFFLINE'),
          mode(20, 'DRAINING'),
          connection(30, 'ONLINE'),
          mode(31, 'MAINTENANCE'),
          mode(50, 'NORMAL'),
        ],
      }),
    ).toEqual([[10, 50]]);
    // Kết nối lại đúng lúc chuyển bảo trì: không có lúc nào bán được.
    expect(
      hours({
        changes: [
          connection(10, 'OFFLINE'),
          connection(30, 'ONLINE'),
          mode(30, 'MAINTENANCE'),
          mode(50, 'NORMAL'),
        ],
      }),
    ).toEqual([[10, 50]]);
  });

  it('bán lại ở giữa thì là hai lần; lần cuối chưa kết thúc', () => {
    expect(
      hours({
        changes: [connection(10, 'OFFLINE'), connection(20, 'ONLINE'), mode(60, 'DISABLED')],
      }),
    ).toEqual([
      [10, 20],
      [60, null],
    ]);
  });

  it('tách đoạn bảo trì trong lúc làm phiếu định kỳ, kể cả khi mất kết nối đúng lúc đó', () => {
    const inspections = [{ from: at(20), to: at(40) }];
    expect(
      hours({
        inspections,
        changes: [
          mode(20, 'DRAINING'),
          mode(21, 'MAINTENANCE'),
          connection(25, 'OFFLINE'),
          connection(35, 'ONLINE'),
          mode(40, 'NORMAL'),
        ],
      }),
    ).toEqual([[20, 21]]);
    // Đang ngừng sẵn rồi mới làm phiếu định kỳ: phần trước và phần sau là hai lần.
    expect(
      hours({
        inspections,
        changes: [mode(5, 'MAINTENANCE'), mode(70, 'NORMAL')],
      }),
    ).toEqual([
      [5, 20],
      [40, 70],
    ]);
  });

  it('phiếu định kỳ chưa xong vẫn đang được tách; máy không ở MAINTENANCE thì không tách', () => {
    expect(
      hours({ inspections: [{ from: at(20), to: null }], changes: [mode(20, 'MAINTENANCE')] }),
    ).toEqual([]);
    expect(
      hours({ inspections: [{ from: at(20), to: null }], changes: [connection(30, 'OFFLINE')] }),
    ).toEqual([[30, null]]);
  });

  it('lần ngừng có sẵn trước mốc theo dõi không tính; lần sau đó vẫn tính', () => {
    expect(
      hours({
        initial: { connection: 'OFFLINE', mode: 'NORMAL' },
        changes: [
          mode(5, 'MAINTENANCE'),
          mode(8, 'NORMAL'),
          connection(10, 'ONLINE'),
          connection(50, 'OFFLINE'),
        ],
      }),
    ).toEqual([[50, null]]);
  });

  it('dựng tiếp lần đang mở cho tới lúc bán lại', () => {
    expect(
      hours({
        startsWithOutage: true,
        // Mốc bị cắt còn mili giây nên lần đổi trùng mốc bắt đầu vẫn nằm trong danh sách.
        changes: [connection(0, 'OFFLINE'), connection(90, 'ONLINE')],
      }),
    ).toEqual([[0, 90]]);
  });
});

describe('test_FR_SLT_58_compensated_days', () => {
  const HOUR = 3_600_000;
  it('đúng 24 giờ thì không bù, hơn 24 giờ thì làm tròn lên', () => {
    expect(compensatedDays(24 * HOUR, 24)).toBe(0);
    expect(compensatedDays(24 * HOUR + 0.001, 24)).toBe(2);
    expect(compensatedDays(47 * HOUR, 24)).toBe(2);
    expect(compensatedDays(48 * HOUR, 24)).toBe(2);
    expect(compensatedDays(49 * HOUR, 24)).toBe(3);
    expect(compensatedDays(0, 24)).toBe(0);
  });
});
