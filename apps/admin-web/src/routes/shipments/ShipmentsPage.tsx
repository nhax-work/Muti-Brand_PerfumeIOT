import {
  BarChartOutlined,
  ExperimentOutlined,
  InboxOutlined,
  SafetyCertificateOutlined,
  ToolOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { Card, Space, Tabs, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { useAuth } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import { PRODUCT_PARAM, RETURN_TO_PARAM, safeReturnTo } from '@/shared/return-to';
import { BatchesTab } from './BatchesTab';
import { BottlesTab } from './BottlesTab';
import { EmptyBottleIssuesTab } from './EmptyBottleIssuesTab';
import { FootageRequestsTab } from './FootageRequestsTab';
import { InventoryReportTab } from './InventoryReportTab';
import { RefillTab } from './RefillTab';
import { ShipmentsTab } from './ShipmentsTab';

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
  const [tab, setTab] = useState(entry.tab);
  // Đang ở sẵn trang này mà bấm thông báo hay nút trên thanh nhắc thì vẫn phải đổi tab.
  const requestedTab = searchParams.get('tab');
  if (requestedTab && requestedTab !== tab) setTab(requestedTab);
  useEffect(() => {
    if (searchParams.size > 0) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  return (
    <RequireRole
      allow={['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'INVENTORY_STAFF', 'BRAND_ADMIN']}
    >
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {t('ui.shipments')}
          </Typography.Title>
          <Typography.Text type="secondary">{t('ui.shipmentsSubtitle')}</Typography.Text>
        </div>
        <Card>
          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              {
                key: 'empty-bottles',
                label: (
                  <span>
                    <InboxOutlined /> {t('ui.emptyBottleIssues')}
                  </span>
                ),
                children: (
                  <EmptyBottleIssuesTab
                    canRequest={isBrand && can('inventory.declare')}
                    canIssue={!isBrand && can('inventory.manage')}
                  />
                ),
              },
              {
                key: 'shipments',
                label: (
                  <span>
                    <InboxOutlined /> {t('ui.shipmentDeclarations')}
                  </span>
                ),
                children: (
                  <ShipmentsTab
                    canDeclare={isBrand && can('inventory.declare')}
                    canReceive={can('inventory.manage')}
                    initialDeclare={entry.declare}
                  />
                ),
              },
              {
                key: 'batches',
                label: (
                  <span>
                    <SafetyCertificateOutlined /> {t('ui.inventoryBatches')}
                  </span>
                ),
                children: (
                  <BatchesTab
                    canCreate={can('inventory.manage')}
                    canSubmit={isBrand && can('inventory.declare')}
                    canReview={can('inventory.verify')}
                  />
                ),
              },
              {
                key: 'bottles',
                label: (
                  <span>
                    <ExperimentOutlined /> {t('ui.bottlesTab')}
                  </span>
                ),
                children: (
                  <BottlesTab
                    canManage={can('inventory.manage')}
                    canAdjust={can('inventory.adjust')}
                    isPlatform={!isBrand}
                  />
                ),
              },
              {
                key: 'refill',
                label: (
                  <span>
                    <ToolOutlined /> {t('ui.refillSessions')}
                  </span>
                ),
                children: (
                  <RefillTab
                    canOperate={can('inventory.manage')}
                    canTest={can('machine.test')}
                    canSeeMachines={can('machine.view')}
                    canHandleEvidence={can('machine.operate')}
                    isBrand={isBrand}
                    currentUserId={user?.id ?? null}
                  />
                ),
              },
              // ADR-0032: yêu cầu trích hình camera phiếu nạp — nhân sự machine.operate và Brand Admin.
              ...(can('machine.operate') || isBrand
                ? [
                    {
                      key: 'footage',
                      label: (
                        <span>
                          <VideoCameraOutlined /> {t('ui.footageRequests')}
                        </span>
                      ),
                      children: (
                        <FootageRequestsTab
                          canOperate={can('machine.operate')}
                          isBrand={isBrand}
                          currentUserId={user?.id ?? null}
                        />
                      ),
                    },
                  ]
                : []),
              {
                key: 'inventoryReport',
                label: (
                  <span>
                    <BarChartOutlined /> {t('ui.inventoryReport')}
                  </span>
                ),
                children: <InventoryReportTab />,
              },
            ]}
          />
        </Card>
      </Space>
    </RequireRole>
  );
}
