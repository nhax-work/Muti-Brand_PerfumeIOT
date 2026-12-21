import type { MessageKey } from '@scentstation/i18n';
import { Badge } from 'antd';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { useAuth } from '@/shared/auth';
import { useBrandHasRentedSlot } from '@/shared/brand-rental-gate';
import { RentSlotRequiredCard } from '@/shared/RentSlotRequiredCard';
import { useI18n } from '@/shared/i18n';
import { PRODUCT_PARAM, RETURN_TO_PARAM, safeReturnTo } from '@/shared/return-to';
import { Page, PageHead, PageSwitch } from '@/shared/ui';
import { BatchesTab } from './BatchesTab';
import { BottlesTab } from './BottlesTab';
import { EmptyBottleIssuesTab } from './EmptyBottleIssuesTab';
import { FootageRequestsTab } from './FootageRequestsTab';
import { InventoryReportTab } from './InventoryReportTab';
import { RefillTab } from './RefillTab';
import { ShipmentsTab } from './ShipmentsTab';
import { useRefillWorklist } from './api';

const ALL_TABS = [
  'empty-bottles',
  'shipments',
  'batches',
  'bottles',
  'refill',
  'footage',
  'inventoryReport',
] as const;
type ShipmentTab = (typeof ALL_TABS)[number];

const TAB_LABELS: Record<ShipmentTab, MessageKey> = {
  'empty-bottles': 'ui.emptyBottleIssues',
  shipments: 'ui.shipmentDeclarations',
  batches: 'ui.inventoryBatches',
  bottles: 'ui.bottlesTab',
  refill: 'ui.refillSessions',
  footage: 'ui.footageRequests',
  inventoryReport: 'ui.inventoryReport',
};

/**
 * Kho: khai báo gửi hàng (FR-INV-22 ÷ 28), lô và giấy tờ chính hãng (FR-INV-33 ÷ 35), phiếu nạp
 * (FR-INV-29 ÷ 32), phiếu chiết (FR-INV-40), và báo cáo tồn kho (FR-INV-21). Nút thao tác hiện theo quyền mà máy chủ cũng kiểm (ADR-0017 mục 7) — máy chủ
 * mới là nơi chặn (FE5).
 */
export default function ShipmentsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const can = (permission: string) => user?.permissions.includes(permission) ?? false;
  const isBrand = user?.brandId != null;
  const rentalGate = useBrandHasRentedSlot(isBrand);

  // Tới từ modal cấu hình slot: `?declare=1&product=…&returnTo=…` mở sẵn pop-up khai báo,
  // `?tab=batches` mở thẳng tab lô hàng để nộp giấy tờ. Đọc một lần rồi xóa khỏi URL. Thủ Kho vào thẳng
  // tab nạp, nơi có danh sách việc cần nạp (ADR-0026).
  const [searchParams, setSearchParams] = useSearchParams();
  const [entry] = useState(() => ({
    tab: searchParams.get('tab') ?? (!isBrand && can('inventory.manage') ? 'refill' : 'shipments'),
    declare:
      searchParams.get('declare') === '1'
        ? {
            productId: searchParams.get(PRODUCT_PARAM) ?? undefined,
            returnTo: safeReturnTo(searchParams.get(RETURN_TO_PARAM)),
          }
        : undefined,
  }));
  // ADR-0032: yêu cầu trích hình camera phiếu nạp — nhân sự machine.operate và Brand Admin.
  const tabs = ALL_TABS.filter((key) => key !== 'footage' || can('machine.operate') || isBrand);
  const known = (key: string): ShipmentTab => tabs.find((k) => k === key) ?? 'shipments';
  const [tab, setTab] = useState<ShipmentTab>(() => known(entry.tab));
  // Pop-up khai báo chỉ mở sẵn ở lần vào đầu: chuyển phần rồi quay lại thì không tự mở nữa.
  const [declare, setDeclare] = useState(entry.declare);
  const selectTab = (key: ShipmentTab) => {
    setDeclare(undefined);
    setTab(key);
  };
  const worklist = useRefillWorklist(can('inventory.manage'));
  const workCount = worklist.data?.items.length ?? 0;
  // Đang ở sẵn trang này mà bấm thông báo hay nút trên thanh nhắc thì vẫn phải đổi tab.
  const requestedTab = searchParams.get('tab');
  if (requestedTab && known(requestedTab) !== tab) setTab(known(requestedTab));
  useEffect(() => {
    if (searchParams.size > 0) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  return (
    <RequireRole
      allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'INVENTORY_STAFF', 'BRAND_ADMIN']}
    >
      <Page>
        <PageHead title={t('ui.shipments')} />
        {rentalGate.needsSlot ? (
          <RentSlotRequiredCard />
        ) : (
          <>
            <PageSwitch<ShipmentTab>
              label={t('ui.shipments')}
              value={tab}
              onChange={selectTab}
              options={tabs.map((key) => ({
                value: key,
                label:
                  key === 'refill' && workCount > 0 ? (
                    <span className="switch-label">
                      {t(TAB_LABELS[key])}
                      <Badge count={workCount} size="small" color="var(--text-2)" />
                    </span>
                  ) : (
                    t(TAB_LABELS[key])
                  ),
              }))}
            />
            {tab === 'empty-bottles' && (
              <EmptyBottleIssuesTab
                canRequest={isBrand && can('inventory.declare')}
                canIssue={!isBrand && can('inventory.manage')}
              />
            )}
            {tab === 'shipments' && (
              <ShipmentsTab
                canDeclare={isBrand && can('inventory.declare')}
                canReceive={can('inventory.manage')}
                initialDeclare={declare}
              />
            )}
            {tab === 'batches' && (
              <BatchesTab
                canCreate={can('inventory.manage')}
                canSubmit={isBrand && can('inventory.declare')}
                canReview={can('inventory.verify')}
              />
            )}
            {tab === 'bottles' && (
              <BottlesTab
                canManage={can('inventory.manage')}
                canAdjust={can('inventory.adjust')}
                isPlatform={!isBrand}
                canSeeMachines={can('machine.view')}
              />
            )}
            {tab === 'refill' && (
              <RefillTab
                canOperate={can('inventory.manage')}
                canTest={can('machine.test')}
                canSeeMachines={can('machine.view')}
                canHandleEvidence={can('machine.operate')}
                isBrand={isBrand}
                currentUserId={user?.id ?? null}
              />
            )}
            {tab === 'footage' && (
              <FootageRequestsTab
                canOperate={can('machine.operate')}
                isBrand={isBrand}
                currentUserId={user?.id ?? null}
              />
            )}
            {tab === 'inventoryReport' && <InventoryReportTab />}
          </>
        )}
      </Page>
    </RequireRole>
  );
}
