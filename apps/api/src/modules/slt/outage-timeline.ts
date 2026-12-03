/**
 * Dựng các lần máy ngừng bán từ lịch sử trạng thái (FR-SLT-57, ADR-0037 mục 5.1). Hàm thuần.
 *
 * Máy ngừng bán khi kết nối khác ONLINE hoặc chế độ khác NORMAL — cùng luật với `salesStopReason`, trừ
 * phiếu nạp đang mở. Nguyên nhân nối tiếp hoặc chồng nhau là một lần ngừng. Đoạn máy ở MAINTENANCE trong
 * lúc làm phiếu kiểm tra định kỳ không tính, kể cả khi máy mất kết nối đúng lúc đó.
 */

import type {
  MachineConnectionStatus,
  MachineOperatingMode,
} from '../../shared/db/types.generated.js';

export interface MachineState {
  readonly connection: MachineConnectionStatus;
  readonly mode: MachineOperatingMode;
}

/** Một dòng lịch sử: chỉ một trong hai trục đổi, trục kia `null`. */
export interface MachineStateChange {
  readonly at: Date;
  readonly connection: MachineConnectionStatus | null;
  readonly mode: MachineOperatingMode | null;
}

/** Khoảng làm một phiếu kiểm tra định kỳ; `to = null` là chưa xong. */
export interface InspectionWindow {
  readonly from: Date;
  readonly to: Date | null;
}

export interface OutageSegment {
  readonly startedAt: Date;
  /** `null` khi tới `until` máy vẫn chưa bán lại. */
  readonly endedAt: Date | null;
}

export interface OutageTimelineInput {
  /** Mốc bắt đầu dựng, và trạng thái máy ngay tại mốc đó. */
  readonly from: Date;
  readonly initial: MachineState;
  readonly changes: readonly MachineStateChange[];
  readonly inspections: readonly InspectionWindow[];
  readonly until: Date;
  /**
   * `from` là lúc bắt đầu của lần ngừng đã ghi. Ngược lại, nếu máy đã ngừng sẵn ở mốc này thì lần đó bắt
   * đầu từ trước nên không tính.
   */
  readonly startsWithOutage: boolean;
}

export function outageSegments(input: OutageTimelineInput): OutageSegment[] {
  const start = input.from.getTime();
  const end = input.until.getTime();
  const changes = [...input.changes]
    .filter((c) => c.at.getTime() <= end)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const points = new Set([start]);
  for (const c of changes) points.add(c.at.getTime());
  for (const w of input.inspections) {
    points.add(w.from.getTime());
    if (w.to) points.add(w.to.getTime());
  }

  const segments: OutageSegment[] = [];
  let state = input.initial;
  let next = 0;
  let openedAt: number | null = null;
  // Lần ngừng có sẵn ở mốc bắt đầu bị bỏ qua cho tới khi máy bán lại hoặc vào đoạn được tách.
  let ignoring = false;

  for (const point of [...points].filter((p) => p >= start && p <= end).sort((a, b) => a - b)) {
    // Áp mọi thay đổi cùng lúc rồi mới xét, để hai nguyên nhân nối nhau không bị cắt thành hai lần.
    for (; next < changes.length && changes[next]!.at.getTime() <= point; next++) {
      const change = changes[next]!;
      state = {
        connection: change.connection ?? state.connection,
        mode: change.mode ?? state.mode,
      };
    }
    const stopped = isStopped(state, point, input.inspections);
    if (point === start && stopped && !input.startsWithOutage) {
      ignoring = true;
    } else if (!stopped) {
      ignoring = false;
      if (openedAt !== null) {
        segments.push({ startedAt: new Date(openedAt), endedAt: new Date(point) });
        openedAt = null;
      }
    } else if (openedAt === null && !ignoring) {
      openedAt = point;
    }
  }
  if (openedAt !== null) segments.push({ startedAt: new Date(openedAt), endedAt: null });
  return segments;
}

function isStopped(
  state: MachineState,
  at: number,
  inspections: readonly InspectionWindow[],
): boolean {
  if (state.connection === 'ONLINE' && state.mode === 'NORMAL') return false;
  if (state.mode !== 'MAINTENANCE') return true;
  return !inspections.some((w) => w.from.getTime() <= at && (w.to === null || at < w.to.getTime()));
}

/** Số ngày bù cho phần thời gian giao nhau, làm tròn lên; 0 khi chưa quá ngưỡng (FR-SLT-58). */
export function compensatedDays(overlapMs: number, minHours: number): number {
  const HOUR_MS = 60 * 60 * 1000;
  return overlapMs > minHours * HOUR_MS ? Math.ceil(overlapMs / (24 * HOUR_MS)) : 0;
}
