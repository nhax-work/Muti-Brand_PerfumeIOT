/**
 * Catalog tiếng Việt — NGUỒN SỰ THẬT của tập khóa.
 *
 * `packages/i18n/src/en/index.ts` khai báo `const en: typeof vi`, nên thiếu hay thừa một khóa ở bản
 * tiếng Anh là lỗi biên dịch chứ không phải lỗi phát hiện lúc chạy. Thêm khóa ở đây thì phải thêm
 * ở `en/` trong cùng commit (spec/PROJECT.md Mục 3).
 */

import { allergen } from './allergen.js';
import {
  alertSeverity,
  alertStatus,
  alertType,
  alr,
  notificationChannel,
  notificationStatus,
} from './alr.js';
import { auth } from './auth.js';
import { bnd, brandComplaintCategory, brandComplaintStatus } from './bnd.js';
import {
  actorType,
  auditSeverity,
  auditTarget,
  auditAction,
  brandPayoutStatus,
  commandStatus,
  credentialStatus,
  dispenseType,
  orderCode,
  paymentStatus,
  revenueOwner,
  statusSource,
} from './codes.js';
import { common } from './common.js';
import {
  authenticityStatus,
  bottleStatus,
  inv,
  refillSessionStatus,
  refillWorkBlocker,
  refillWorkKind,
  shipmentStatus,
  emptyBottleIssueStatus,
} from './inv.js';
import { dsp } from './dsp.js';
import { evd, evidenceKind, footageRequestStatus } from './evd.js';
import { kiosk } from './kiosk.js';
import {
  machineOperatingMode,
  machineStatus,
  mch,
  salesStopReason,
  slotRentalStatus,
  slotStatus,
  slotBottleEventKind,
} from './mch.js';
import {
  bottleReturnMethod,
  exp,
  returnDamageNoCompensationReason,
  returnDamageReportStatus,
} from './exp.js';
import { maintenanceActivity, mnt, ticketCategory, ticketPriority, ticketStatus } from './mnt.js';
import { ord } from './ord.js';
import { prd } from './prd.js';
import { rev } from './rev.js';
import { refillRequestReason, refillRequestStatus, rfq } from './rfq.js';
import {
  machineDecommissionReason,
  machineOutageStatus,
  rentalRelocationStatus,
  slotInterestLevel,
  slt,
  storageCompensationStatus,
} from './slt.js';
import { ui } from './ui.js';
import { usr } from './usr.js';
import { validation } from './validation.js';

export const vi = {
  common,
  validation,
  auth,
  mch,
  alr,
  alertSeverity,
  alertStatus,
  alertType,
  notificationStatus,
  notificationChannel,
  slotStatus,
  machineStatus,
  machineOperatingMode,
  salesStopReason,
  slotRentalStatus,
  orderCode,
  actorType,
  paymentStatus,
  auditSeverity,
  auditTarget,
  auditAction,
  revenueOwner,
  credentialStatus,
  statusSource,
  commandStatus,
  dispenseType,
  brandPayoutStatus,
  bnd,
  brandComplaintStatus,
  brandComplaintCategory,
  prd,
  allergen,
  slt,
  machineDecommissionReason,
  machineOutageStatus,
  rentalRelocationStatus,
  returnDamageNoCompensationReason,
  returnDamageReportStatus,
  slotInterestLevel,
  storageCompensationStatus,
  ord,
  dsp,
  rev,
  usr,
  ui,
  kiosk,
  inv,
  shipmentStatus,
  emptyBottleIssueStatus,
  authenticityStatus,
  refillSessionStatus,
  refillWorkKind,
  refillWorkBlocker,
  bottleStatus,
  rfq,
  refillRequestStatus,
  refillRequestReason,
  mnt,
  maintenanceActivity,
  ticketCategory,
  ticketStatus,
  ticketPriority,
  exp,
  bottleReturnMethod,
  evd,
  evidenceKind,
  footageRequestStatus,
  slotBottleEventKind,
} as const;
