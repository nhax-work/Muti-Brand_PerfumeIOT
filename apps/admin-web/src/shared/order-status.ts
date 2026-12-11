import type { OrderStatus } from '@scentstation/contracts';
import type { MessageKey } from '@scentstation/i18n';

/** Nhãn trạng thái đơn — dùng chung cho trang Đơn hàng và biểu đồ ở Tổng quan. */
export const ORDER_STATUS_LABEL: Record<OrderStatus, MessageKey> = {
  CREATED: 'ui.orderCreated',
  PENDING_PAYMENT: 'ui.orderPendingPayment',
  PAID: 'ui.orderPaid',
  DISPENSE_REQUESTED: 'ui.orderDispenseRequested',
  DISPENSED: 'ui.orderDispensed',
  FAILED: 'ui.orderFailed',
  EXPIRED: 'ui.orderExpired',
  REFUND_PENDING: 'ui.orderRefundPending',
  REFUNDED: 'ui.orderRefunded',
  FORFEITED: 'ui.orderForfeited',
};
