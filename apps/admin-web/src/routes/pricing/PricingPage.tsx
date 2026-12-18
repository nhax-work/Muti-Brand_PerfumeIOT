import { useState } from 'react';
import { RequireRole } from '@/app/guards/RequireRole';
import { useI18n } from '@/shared/i18n';
import { Page, PageHead, PageSwitch } from '@/shared/ui';
import { PackagesTab } from './components/PackagesTab';
import { PlansTab } from './components/PlansTab';
import { SlotPricesTab } from './components/SlotPricesTab';

type PricingSection = 'packages' | 'plans' | 'slots';

/**
 * Bảng giá thuê slot của Platform Super Admin (FR-SLT-30 ÷ 32, ADR-0006): gói thuê, gói bảo quản và
 * giá niêm yết từng slot. Mọi thay đổi chỉ áp cho lượt mua sau — hóa đơn đã tạo giữ ảnh chụp giá
 * (FR-SLT-33), máy chủ bảo đảm điều đó.
 */
export default function PricingPage() {
  const { t } = useI18n();
  const [section, setSection] = useState<PricingSection>('packages');

  return (
    <RequireRole allow={['PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead title={t('ui.pricing')} />
        <PageSwitch<PricingSection>
          label={t('ui.pricing')}
          value={section}
          onChange={setSection}
          options={[
            { value: 'packages', label: t('ui.pricingPackagesTab') },
            { value: 'plans', label: t('ui.pricingPlansTab') },
            { value: 'slots', label: t('ui.pricingSlotPricesTab') },
          ]}
        />
        {section === 'packages' && <PackagesTab />}
        {section === 'plans' && <PlansTab />}
        {section === 'slots' && <SlotPricesTab />}
      </Page>
    </RequireRole>
  );
}
