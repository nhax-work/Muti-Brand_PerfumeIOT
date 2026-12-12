import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, activeNavPath, locateNav, visibleNav, type NavGroup } from './navigation';

const keys = (groups: readonly NavGroup[]) => groups.map((g) => g.key);
const allPaths = (groups: readonly NavGroup[]) =>
  groups.flatMap((g) => g.children.map((c) => c.path));

describe('navigation', () => {
  it('Super Admin thấy mọi nhóm, Theo dõi đứng đầu', () => {
    const groups = visibleNav(['PLATFORM_SUPER_ADMIN']);
    expect(keys(groups)).toEqual([
      'monitor',
      'operations',
      'sales',
      'rental',
      'inventory',
      'finance',
      'administration',
    ]);
    // Không mất màn hình nào so với danh sách gốc, trừ hai màn chỉ dành cho Brand Admin.
    const expected = allPaths(NAV_GROUPS).filter(
      (p) => p !== '/my-slots' && p !== '/brand-profile',
    );
    expect(allPaths(groups).sort()).toEqual(expected.sort());
  });

  it('thương hiệu thấy Thuê slot ngay sau Theo dõi và không thấy màn của nền tảng', () => {
    const groups = visibleNav(['BRAND_ADMIN']);
    expect(keys(groups)).toEqual([
      'monitor',
      'rental',
      'sales',
      'inventory',
      'finance',
      'administration',
    ]);
    // Nhóm chỉ còn một mục vẫn giữ tiêu đề nhóm: nhóm luôn mở nên không tốn thêm lần bấm.
    expect(groups.find((g) => g.key === 'sales')?.children.map((c) => c.path)).toEqual(['/orders']);
    expect(allPaths(groups)).not.toContain('/users');
    expect(allPaths(groups)).not.toContain('/machines');
  });

  it('kho ưu tiên Kho & bổ sung, thấy máy để TEST nhưng không thấy thao tác vận hành khác', () => {
    const groups = visibleNav(['INVENTORY_STAFF']);
    expect(keys(groups)[1]).toBe('inventory');
    expect(keys(groups)).not.toContain('administration');
    expect(keys(groups)).toContain('operations');
    expect(allPaths(groups)).toContain('/machines');
    expect(allPaths(groups)).not.toContain('/alerts');
    expect(allPaths(groups)).not.toContain('/maintenance-tickets');
  });

  it('trang con chọn đúng mục cha và tìm đúng nhóm', () => {
    const groups = visibleNav(['PLATFORM_SUPER_ADMIN']);
    expect(activeNavPath(groups, '/machines/abc-123')).toBe('/machines');
    expect(activeNavPath(groups, '/')).toBe('/');
    expect(activeNavPath(groups, '/change-password')).toBeUndefined();
    expect(locateNav(groups, '/machines')?.group.key).toBe('operations');
    expect(locateNav(groups, '/')?.group.key).toBe('monitor');
    expect(locateNav(groups, undefined)).toBeUndefined();
  });
});
