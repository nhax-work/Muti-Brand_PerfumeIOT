/**
 * Mặt tiền của module ALR. Module khác CHỈ import từ file này (QT3, ADR-0003).
 */
export { AlrModule } from './alr.module.js';
export { AlrService } from './alr.service.js';
export type { NotificationChannel } from './alr.queries.js';
export { lowStockAlert, slotEmptyAlert } from './stock-alerts.js';
