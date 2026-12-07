/**
 * FR-RPT-13 (ADR-0038 mục 6.1): chia thời gian một máy tồn tại trong khoảng báo cáo thành bốn phần, dựng
 * lại từ lịch sử trạng thái. Hàm thuần — không đọc CSDL — để kiểm riêng phép tính.
 */

import type {
  MachineConnectionStatus,
  MachineOperatingMode,
} from '../../shared/db/types.generated.js';

/** Một dòng `machine_status_histories`: dòng kết nối và dòng chế độ tách nhau (FR-MCH-13). */
export interface StatusChange {
  readonly at: Date;
  readonly connection: MachineConnectionStatus | null;
  readonly mode: MachineOperatingMode | null;
}

export interface UptimeInput {
  /** Bao gồm. */
  readonly start: Date;
  /** Không bao gồm. */
  readonly end: Date;
  /** Trạng thái ngay tại `start`. */
  readonly connection: MachineConnectionStatus;
  readonly mode: MachineOperatingMode;
  /** Thay đổi sau `start`, xếp theo thời gian; thay đổi ngoài `(start, end)` bị bỏ qua. */
  readonly changes: readonly StatusChange[];
}

export interface UptimeSplit {
  readonly periodMs: number;
  readonly sellableMs: number;
  readonly offlineMs: number;
  readonly maintenanceMs: number;
  readonly disabledMs: number;
}

type Bucket = 'sellable' | 'offline' | 'maintenance' | 'disabled';

/**
 * Bốn phần chia hết thời gian, không chồng nhau. Chế độ quyết định trước: máy DISABLED, DRAINING hay
 * MAINTENANCE thì không bán dù đang kết nối; chỉ ở NORMAL thì kết nối mới phân biệt bán được hay mất kết
 * nối.
 */
function bucketOf(connection: MachineConnectionStatus, mode: MachineOperatingMode): Bucket {
  if (mode === 'DISABLED') return 'disabled';
  if (mode === 'DRAINING' || mode === 'MAINTENANCE') return 'maintenance';
  return connection === 'ONLINE' ? 'sellable' : 'offline';
}

export function splitUptime(input: UptimeInput): UptimeSplit {
  const totals: Record<Bucket, number> = { sellable: 0, offline: 0, maintenance: 0, disabled: 0 };
  const startMs = input.start.getTime();
  const endMs = input.end.getTime();
  if (endMs <= startMs) {
    return { periodMs: 0, sellableMs: 0, offlineMs: 0, maintenanceMs: 0, disabledMs: 0 };
  }

  let connection = input.connection;
  let mode = input.mode;
  let cursor = startMs;
  for (const change of input.changes) {
    const at = change.at.getTime();
    if (at <= startMs) {
      // Thay đổi đúng tại `start` đã nằm trong trạng thái đầu khoảng; vẫn áp để chắc chắn.
      connection = change.connection ?? connection;
      mode = change.mode ?? mode;
      continue;
    }
    if (at >= endMs) break;
    totals[bucketOf(connection, mode)] += at - cursor;
    cursor = at;
    connection = change.connection ?? connection;
    mode = change.mode ?? mode;
  }
  totals[bucketOf(connection, mode)] += endMs - cursor;

  return {
    periodMs: endMs - startMs,
    sellableMs: totals.sellable,
    offlineMs: totals.offline,
    maintenanceMs: totals.maintenance,
    disabledMs: totals.disabled,
  };
}

/** Phút làm tròn tới phút gần nhất. */
export function toMinutes(ms: number): number {
  return Math.round(ms / 60_000);
}

/** `sellable / period × 100`, làm tròn 1 chữ số; `null` khi máy không tồn tại trong khoảng. */
export function availabilityPercent(split: UptimeSplit): number | null {
  if (split.periodMs <= 0) return null;
  return Math.round((split.sellableMs / split.periodMs) * 1000) / 10;
}
