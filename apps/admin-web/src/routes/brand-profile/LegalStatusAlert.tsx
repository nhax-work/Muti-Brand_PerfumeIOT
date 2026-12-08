import { Alert } from 'antd';
import type { ReactNode } from 'react';
import { useI18n } from '@/shared/i18n';
import type { Brand } from './api';
import { legalDeclared } from './legal';

/**
 * Nhắc Brand Admin về pháp nhân (FR-BND-09, FR-BND-10): kỳ chi trả chỉ chuyển tiền khi pháp nhân đã
 * được xác minh (ADR-0013). Chưa khai đủ → cần làm; đã khai, chờ duyệt → chỉ báo. Đã xác minh thì ẩn.
 */
export function LegalStatusAlert({ brand, action }: { brand: Brand; action?: ReactNode }) {
  const { t } = useI18n();
  if (brand.legalVerifiedAt) return null;

  const declared = legalDeclared(brand);
  return (
    <Alert
      type={declared ? 'info' : 'warning'}
      showIcon
      style={{ marginBottom: 16 }}
      message={t(declared ? 'ui.brandLegalPendingTitle' : 'ui.brandLegalRequiredTitle')}
      description={t(declared ? 'ui.brandLegalPendingDesc' : 'ui.brandLegalRequiredDesc')}
      action={declared ? undefined : action}
    />
  );
}
