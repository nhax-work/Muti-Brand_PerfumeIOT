import { isMessageKey } from '@scentstation/i18n';
import type { Translate } from './i18n/context';

type CodeNamespace =
  | 'orderCode'
  | 'alertType'
  | 'actorType'
  | 'paymentStatus'
  | 'auditSeverity'
  | 'auditTarget'
  | 'revenueOwner'
  | 'credentialStatus'
  | 'statusSource'
  | 'machineStatus'
  | 'machineOperatingMode'
  | 'commandStatus'
  | 'dispenseType'
  | 'brandPayoutStatus'
  | 'brandComplaintStatus'
  | 'brandComplaintCategory'
  | 'machineDecommissionReason'
  | 'machineOutageStatus'
  | 'rentalRelocationStatus'
  | 'returnDamageNoCompensationReason'
  | 'returnDamageReportStatus'
  | 'storageCompensationStatus'
  | 'bottleStatus'
  | 'refillRequestStatus'
  | 'refillRequestReason';

/**
 * Nhãn dễ hiểu cho một mã máy chủ trả về (mã lỗi, lý do, trạng thái…). Mã chưa có trong catalog —
 * ví dụ máy chủ thêm mã mới trước khi web cập nhật — thì hiện nguyên mã thay vì một khóa i18n hỏng.
 */
export function codeLabel(
  t: Translate,
  namespace: CodeNamespace,
  code: string | null | undefined,
): string {
  if (!code) return '—';
  const key = `${namespace}.${code}`;
  return isMessageKey(key) ? t(key) : code;
}

/**
 * Nhãn của mã hành động nhật ký (`auth.login.succeeded` → "Đăng nhập"). Khóa i18n đổi dấu chấm thành
 * gạch dưới vì khóa chỉ có hai tầng; mã chưa có nhãn thì hiện nguyên mã.
 */
export function auditActionLabel(t: Translate, action: string | null | undefined): string {
  if (!action) return '—';
  const key = `auditAction.${action.replaceAll('.', '_')}`;
  return isMessageKey(key) ? t(key) : action;
}
