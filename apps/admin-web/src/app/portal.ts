import type { RoleCode } from '@scentstation/contracts';
import type { MessageKey } from '@scentstation/i18n';

/**
 * Bốn giao diện của web quản trị, mỗi vai trò một giao diện có tên riêng: người dùng (và hội đồng)
 * nhìn vào là biết mình đang ở cổng nào. Chỉ đổi tên và nhãn hiển thị; quyền vẫn do `RequireRole`
 * và máy chủ kiểm.
 */
export type Portal = 'platform' | 'operations' | 'inventory' | 'brand';

/**
 * Tài khoản có thể giữ nhiều vai trò (FR-AUTH-06): lấy vai trò rộng nhất. Brand Admin luôn gắn với
 * một thương hiệu nên không trùng vai trò nhân sự nền tảng (FR-AUTH-05).
 */
const PRECEDENCE: readonly [RoleCode, Portal][] = [
  ['PLATFORM_SUPER_ADMIN', 'platform'],
  ['OPERATIONS_STAFF', 'operations'],
  ['INVENTORY_STAFF', 'inventory'],
  ['BRAND_ADMIN', 'brand'],
];

export function portalOf(roles: readonly RoleCode[]): Portal {
  return PRECEDENCE.find(([role]) => roles.includes(role))?.[1] ?? 'platform';
}

/** Tên cổng: dưới logo trên menu và trên tab trình duyệt. */
export const PORTAL_NAME: Record<Portal, MessageKey> = {
  platform: 'ui.portalPlatform',
  operations: 'ui.portalOperations',
  inventory: 'ui.portalInventory',
  brand: 'ui.portalBrand',
};

/** Vai trò hiển thị dưới tên người dùng. */
export const PORTAL_ROLE: Record<Portal, MessageKey> = {
  platform: 'ui.rolePlatformSuperAdmin',
  operations: 'ui.roleOperationsStaff',
  inventory: 'ui.roleInventoryStaff',
  brand: 'ui.roleBrandAdmin',
};

/** Tiêu đề và mô tả của trang Tổng quan. */
export const PORTAL_OVERVIEW: Record<Portal, { title: MessageKey; subtitle: MessageKey }> = {
  platform: { title: 'ui.platformOverview', subtitle: 'ui.platformOverviewSubtitle' },
  operations: { title: 'ui.operationsOverview', subtitle: 'ui.operationsOverviewSubtitle' },
  inventory: { title: 'ui.inventoryOverview', subtitle: 'ui.inventoryOverviewSubtitle' },
  brand: { title: 'ui.brandOverview', subtitle: 'ui.brandOverviewSubtitle' },
};
