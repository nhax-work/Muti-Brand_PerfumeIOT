/**
 * Đối chiếu bình theo slot (FR-IOT-16, ADR-0062 mục 3): điều hệ thống ghi đặt cạnh điều công tắc bình báo.
 * Hàm thuần để kiểm thử không cần CSDL; SQL nằm ở `iot.queries.ts`.
 */

import type { Schema } from '@scentstation/contracts';

export type SlotReconciliationDto = Schema<'SlotReconciliation'>;
export type ReportedPresence = SlotReconciliationDto['reportedPresence'];

export interface SlotReconciliationRow {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly bottleId: string | null;
  readonly bottleIdentifier: string | null;
  readonly productName: string | null;
  readonly installedAt: Date | null;
  readonly initialVolumeMl: string | null;
  readonly currentEstimatedMl: string | null;
  readonly calibratedDosageMl: string | null;
  /** BOTTLE_PRESENCE gần nhất: 1 có bình, 0 không có, null máy báo UNKNOWN. */
  readonly presenceValue: string | null;
  readonly presenceMeasuredAt: Date | null;
  readonly presenceReceivedAt: Date | null;
  readonly customerCount: number;
  readonly testCount: number;
}

export interface FreshnessRule {
  /** Máy đang ONLINE. */
  readonly online: boolean;
  readonly now: Date;
  /** MACHINE_OFFLINE_SEC tính bằng mili giây. */
  readonly maxAgeMs: number;
}

/** Cùng quy tắc với cấu hình kiosk (ADR-0060): số đo cũ hoặc máy không ONLINE thì không tin được. */
export function reportedPresence(
  row: SlotReconciliationRow,
  rule: FreshnessRule,
): ReportedPresence {
  if (!rule.online || !row.presenceReceivedAt || row.presenceValue === null) return 'UNKNOWN';
  const age = rule.now.getTime() - row.presenceReceivedAt.getTime();
  if (age < 0 || age > rule.maxAgeMs) return 'UNKNOWN';
  const value = Number(row.presenceValue);
  return value === 1 ? 'PRESENT' : value === 0 ? 'ABSENT' : 'UNKNOWN';
}

export function reconciliationResult(
  systemHasBottle: boolean,
  reported: ReportedPresence,
): SlotReconciliationDto['result'] {
  if (reported === 'UNKNOWN') return 'UNKNOWN';
  return systemHasBottle === (reported === 'PRESENT') ? 'MATCH' : 'MISMATCH';
}

/** Số ml ước tính = số lượt × liều hiệu chuẩn; làm tròn 4 chữ số như cột numeric(14,4). */
function dispensedMl(count: number, dosageMl: string | null): number {
  if (dosageMl === null) return 0;
  return Math.round(count * Number(dosageMl) * 10_000) / 10_000;
}

export function buildSlotReconciliation(
  rows: readonly SlotReconciliationRow[],
  rule: FreshnessRule,
): SlotReconciliationDto[] {
  return rows.map((row) => {
    const systemHasBottle = row.bottleId !== null;
    const reported = reportedPresence(row, rule);
    return {
      slotId: row.slotId,
      slotNumber: row.slotNumber,
      systemHasBottle,
      bottle: row.bottleId
        ? {
            bottleId: row.bottleId,
            identifier: row.bottleIdentifier ?? '',
            productName: row.productName,
            installedAt: row.installedAt ? row.installedAt.toISOString() : null,
            initialVolumeMl: Number(row.initialVolumeMl ?? 0),
          }
        : null,
      reportedPresence: reported,
      reportedAt: row.presenceMeasuredAt ? row.presenceMeasuredAt.toISOString() : null,
      result: reconciliationResult(systemHasBottle, reported),
      customerDispenseCount: row.customerCount,
      testDispenseCount: row.testCount,
      customerDispensedMl: dispensedMl(row.customerCount, row.calibratedDosageMl),
      testDispensedMl: dispensedMl(row.testCount, row.calibratedDosageMl),
      remainingMl:
        systemHasBottle && row.currentEstimatedMl !== null ? Number(row.currentEstimatedMl) : null,
    };
  });
}
