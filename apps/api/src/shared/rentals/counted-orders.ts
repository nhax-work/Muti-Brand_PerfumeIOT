import type { OrderStatus } from '../db/types.generated.js';

/**
 * Đơn được tính tiền (FR-SLT-18, ADR-0013 mục 3): khách đã nhận lượt xịt, hoặc đã bỏ lượt (FR-ORD-27 vẫn ghi
 * doanh thu). Kỳ chi trả, bảng đối soát, báo cáo và mức quan tâm của slot dùng chung tập này để không lệch
 * nhau. Luôn kèm điều kiện `paid_at IS NOT NULL`.
 */
export const REVENUE_ORDER_STATUSES: readonly OrderStatus[] = ['DISPENSED', 'FORFEITED'];
