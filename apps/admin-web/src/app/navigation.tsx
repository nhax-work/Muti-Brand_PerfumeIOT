import {
  AlertOutlined,
  AppstoreOutlined,
  AuditOutlined,
  BankOutlined,
  BarChartOutlined,
  CarOutlined,
  CommentOutlined,
  ControlOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  DisconnectOutlined,
  DollarOutlined,
  EnvironmentOutlined,
  ExperimentOutlined,
  FileProtectOutlined,
  FundOutlined,
  IdcardOutlined,
  InboxOutlined,
  InteractionOutlined,
  MailOutlined,
  RollbackOutlined,
  SafetyOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  ShoppingOutlined,
  SkinOutlined,
  SwapOutlined,
  TagsOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import type { RoleCode } from '@scentstation/contracts';
import type { MessageKey } from '@scentstation/i18n';
import type { ReactNode } from 'react';
import { portalOf, type Portal } from './portal';

export interface NavItem {
  path: string;
  label: MessageKey;
  icon: ReactNode;
  /** Bỏ trống = mọi vai trò đã đăng nhập. */
  roles?: readonly RoleCode[];
}

/** Nhóm các màn hình cùng chức năng thành một mục mở ra được trên menu. */
export interface NavGroup {
  key: string;
  label: MessageKey;
  icon: ReactNode;
  children: readonly NavItem[];
}

const PLATFORM_OPS: readonly RoleCode[] = ['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF'];

/**
 * Menu bên trái, chia theo việc người dùng làm (theo dõi, vận hành, thuê slot…) chứ không theo
 * module kỹ thuật. Mỗi nhóm hiện thành một tiêu đề mục, mở sẵn. Thêm màn hình mới: tạo
 * `routes/<màn-hình>/`, khai báo route trong `router.tsx`, rồi thêm một dòng vào nhóm cùng việc ở
 * đây với `roles` khớp `RequireRole` của màn hình đó.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    key: 'monitor',
    label: 'ui.navGroupMonitor',
    icon: <DashboardOutlined />,
    children: [
      { path: '/', label: 'ui.dashboard', icon: <DashboardOutlined /> },
      {
        path: '/alerts',
        label: 'ui.alerts',
        icon: <AlertOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'BRAND_ADMIN'],
      },
      {
        path: '/notifications',
        label: 'ui.notifications',
        icon: <MailOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'BRAND_ADMIN', 'INVENTORY_STAFF'],
      },
    ],
  },
  {
    key: 'operations',
    label: 'ui.navGroupOperations',
    icon: <ControlOutlined />,
    children: [
      {
        path: '/machines',
        label: 'ui.machines',
        icon: <AppstoreOutlined />,
        roles: [...PLATFORM_OPS, 'INVENTORY_STAFF'],
      },
      {
        path: '/maintenance-tickets',
        label: 'ui.maintenanceTickets',
        icon: <ToolOutlined />,
        roles: PLATFORM_OPS,
      },
      {
        path: '/dispense-commands',
        label: 'ui.dispenseCommands',
        icon: <ThunderboltOutlined />,
        roles: PLATFORM_OPS,
      },
      {
        path: '/locations',
        label: 'ui.locations',
        icon: <EnvironmentOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
    ],
  },
  {
    key: 'sales',
    label: 'ui.navGroupSales',
    icon: <ShoppingOutlined />,
    children: [
      {
        path: '/orders',
        label: 'ui.orders',
        icon: <ShoppingCartOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'BRAND_ADMIN'],
      },
      {
        path: '/refund-claims',
        label: 'ui.refundClaims',
        icon: <RollbackOutlined />,
        roles: PLATFORM_OPS,
      },
    ],
  },
  {
    key: 'rental',
    label: 'ui.navGroupRental',
    icon: <DesktopOutlined />,
    children: [
      {
        path: '/my-slots',
        label: 'ui.mySlots',
        icon: <ExperimentOutlined />,
        roles: ['BRAND_ADMIN'],
      },
      {
        path: '/rentals',
        label: 'ui.rentals',
        icon: <ShopOutlined />,
        // Super Admin vào đây để tới Chi tiết hóa đơn (sửa ân hạn, thanh lý, đóng hóa đơn — bảng 3.1.3).
        roles: ['BRAND_ADMIN', 'PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/products',
        label: 'ui.products',
        icon: <TagsOutlined />,
        roles: ['BRAND_ADMIN', 'PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/machine-outages',
        label: 'ui.machineOutages',
        icon: <DisconnectOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/rental-relocations',
        label: 'ui.rentalRelocations',
        icon: <SwapOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN'],
      },
      {
        path: '/pricing',
        label: 'ui.pricing',
        icon: <DollarOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/agreements',
        label: 'ui.agreements',
        icon: <FileProtectOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/my-agreement',
        label: 'ui.myAgreement',
        icon: <FileProtectOutlined />,
        roles: ['BRAND_ADMIN'],
      },
    ],
  },
  {
    key: 'inventory',
    label: 'ui.navGroupInventory',
    icon: <DatabaseOutlined />,
    children: [
      {
        path: '/refill-requests',
        label: 'ui.refillRequests',
        icon: <InteractionOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'INVENTORY_STAFF', 'BRAND_ADMIN'],
      },
      {
        path: '/shipments',
        label: 'ui.shipments',
        icon: <InboxOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF', 'BRAND_ADMIN', 'INVENTORY_STAFF'],
      },
      {
        path: '/bottle-returns',
        label: 'ui.bottleReturns',
        icon: <CarOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'INVENTORY_STAFF', 'BRAND_ADMIN'],
      },
    ],
  },
  {
    key: 'finance',
    label: 'ui.navGroupFinance',
    icon: <WalletOutlined />,
    children: [
      {
        path: '/revenue',
        label: 'ui.revenueSplit',
        icon: <FundOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/brand-payouts',
        label: 'ui.brandPayouts',
        icon: <BankOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN'],
      },
      {
        path: '/storage-compensations',
        label: 'ui.storageCompensations',
        icon: <SafetyOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN', 'INVENTORY_STAFF'],
      },
      {
        path: '/reports',
        label: 'ui.reports',
        icon: <BarChartOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN'],
      },
    ],
  },
  {
    key: 'administration',
    label: 'ui.navGroupManagement',
    icon: <TeamOutlined />,
    children: [
      {
        path: '/brands',
        label: 'ui.brands',
        icon: <SkinOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/brand-profile',
        label: 'ui.brandProfile',
        icon: <IdcardOutlined />,
        roles: ['BRAND_ADMIN'],
      },
      {
        path: '/users',
        label: 'ui.users',
        icon: <TeamOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
      {
        path: '/brand-complaints',
        label: 'ui.brandComplaints',
        icon: <CommentOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN', 'BRAND_ADMIN'],
      },
      {
        path: '/audit-logs',
        label: 'ui.auditLogs',
        icon: <AuditOutlined />,
        roles: ['PLATFORM_SUPER_ADMIN'],
      },
    ],
  },
];

/**
 * Thứ tự nhóm theo cổng: việc chính của vai trò đứng ngay sau Theo dõi. Thương hiệu sống bằng thuê
 * slot nên Thuê slot lên trước Bán hàng; kho đặt Kho & bổ sung lên đầu.
 */
const GROUP_ORDER: Record<Portal, readonly string[]> = {
  platform: ['monitor', 'operations', 'sales', 'rental', 'inventory', 'finance', 'administration'],
  operations: [
    'monitor',
    'operations',
    'sales',
    'inventory',
    'rental',
    'finance',
    'administration',
  ],
  inventory: ['monitor', 'inventory', 'finance', 'operations', 'sales', 'rental', 'administration'],
  brand: ['monitor', 'rental', 'sales', 'inventory', 'finance', 'administration', 'operations'],
};

function canSee(item: NavItem, roles: readonly RoleCode[]): boolean {
  return !item.roles || roles.some((role) => item.roles?.includes(role));
}

/** Menu mà các vai trò này được thấy: bỏ mục không có quyền, bỏ nhóm rỗng, xếp nhóm theo cổng. */
export function visibleNav(roles: readonly RoleCode[]): NavGroup[] {
  const order = GROUP_ORDER[portalOf(roles)];
  return NAV_GROUPS.map((group) => ({
    ...group,
    children: group.children.filter((item) => canSee(item, roles)),
  }))
    .filter((group) => group.children.length > 0)
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

/** Mục menu ứng với trang đang mở, kể cả trang con như `/machines/:id`. */
export function activeNavPath(groups: readonly NavGroup[], pathname: string): string | undefined {
  return groups
    .flatMap((group) => group.children)
    .map((item) => item.path)
    .filter((path) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

/** Nhóm và mục đang mở, để header hiện "Nhóm › Màn hình". */
export function locateNav(
  groups: readonly NavGroup[],
  path: string | undefined,
): { group: NavGroup; item: NavItem } | undefined {
  for (const group of groups) {
    const item = group.children.find((child) => child.path === path);
    if (item) return { group, item };
  }
  return undefined;
}
