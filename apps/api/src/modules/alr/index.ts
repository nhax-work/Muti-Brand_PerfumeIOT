/**
 * Mặt tiền của module ALR. Module khác CHỈ import từ file này (QT3, ADR-0003).
 */
export { AlrModule } from './alr.module.js';
export {
  AlrService,
  BOTTLE_REMOVED,
  DOOR_OPEN_UNAUTHORIZED,
  type AlertRaisedHandler,
  type RaisedAlert,
} from './alr.service.js';
export type { NotificationChannel, NotificationTarget } from './alr.queries.js';
export { lowStockAlert, slotEmptyAlert } from './stock-alerts.js';
