import type { RentalInvoiceStage } from './api';

/** Màu và chữ của nhãn hóa đơn (FR-SLT-41): danh sách hóa đơn và tổng quan theo thương hiệu dùng chung. */
export const STAGE_TAGS: Record<RentalInvoiceStage, { color: string; labelKey: string }> = {
  AWAITING_PAYMENT: { color: 'gold', labelKey: 'ui.stageAwaitingPayment' },
  AWAITING_STOCK: { color: 'blue', labelKey: 'ui.stageAwaitingStock' },
  ACTIVE: { color: 'green', labelKey: 'ui.stageActive' },
  EXPIRING: { color: 'gold', labelKey: 'ui.stageExpiring' },
  GRACE: { color: 'orange', labelKey: 'ui.stageGrace' },
  LIQUIDATED: { color: 'purple', labelKey: 'ui.stageLiquidated' },
  ENDED: { color: 'default', labelKey: 'ui.stageEnded' },
  CANCELLED: { color: 'default', labelKey: 'ui.stageCancelled' },
};
