/**
 * Nội dung cảnh báo tồn của slot (FR-ALR-02, FR-INV-11, FR-INV-12). Dùng chung cho hai nơi sinh cảnh
 * báo: lúc trừ liều (INV, trong transaction đóng lệnh xịt) và job quét định kỳ của ALR. Hai nơi phải
 * cùng `type` và `deduplicationKey`, nếu không một slot có hai cảnh báo cùng mở (trái FR-ALR-07).
 */

import { DEFAULT_LOCALE, translate } from '@scentstation/i18n';

interface SlotStockInput {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly remainingMl: number;
}

export interface LowStockAlertInput extends SlotStockInput {
  readonly thresholdMl: number;
  /** `null` khi slot chưa hiệu chuẩn — không quy ra được số lượt còn lại. */
  readonly sprays: number | null;
}

export interface SlotEmptyAlertInput extends SlotStockInput {
  /** `null` khi slot chưa hiệu chuẩn. */
  readonly dosageMl: number | null;
}

export function lowStockAlert(input: LowStockAlertInput) {
  const { slotId, slotNumber: slot, remainingMl, thresholdMl, sprays } = input;
  const params = { slot, remainingMl, thresholdMl };
  return {
    type: 'LOW_STOCK',
    severity: 'WARNING',
    deduplicationKey: `LOW_STOCK:${slotId}`,
    title: translate(DEFAULT_LOCALE, 'inv.lowStockAlertTitle', params),
    description:
      sprays === null
        ? translate(DEFAULT_LOCALE, 'inv.lowStockAlertUncalibrated', params)
        : translate(DEFAULT_LOCALE, 'inv.lowStockAlertContent', { ...params, sprays }),
  } as const;
}

export function slotEmptyAlert(input: SlotEmptyAlertInput) {
  const { slotId, slotNumber: slot, remainingMl, dosageMl } = input;
  const params = { slot, remainingMl };
  return {
    type: 'SLOT_EMPTY',
    severity: 'HIGH',
    deduplicationKey: `SLOT_EMPTY:${slotId}`,
    title: translate(DEFAULT_LOCALE, 'inv.slotEmptyAlertTitle', params),
    description:
      dosageMl === null
        ? translate(DEFAULT_LOCALE, 'inv.slotEmptyAlertUncalibrated', params)
        : translate(DEFAULT_LOCALE, 'inv.slotEmptyAlertContent', { ...params, dosageMl }),
  } as const;
}
