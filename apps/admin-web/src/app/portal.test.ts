import { describe, expect, it } from 'vitest';
import { portalOf } from './portal';

describe('portalOf', () => {
  it('mỗi vai trò vào đúng cổng của mình', () => {
    expect(portalOf(['PLATFORM_SUPER_ADMIN'])).toBe('platform');
    expect(portalOf(['OPERATIONS_STAFF'])).toBe('operations');
    expect(portalOf(['INVENTORY_STAFF'])).toBe('inventory');
    expect(portalOf(['BRAND_ADMIN'])).toBe('brand');
  });

  it('tài khoản nhiều vai trò lấy cổng của vai trò rộng nhất', () => {
    expect(portalOf(['INVENTORY_STAFF', 'OPERATIONS_STAFF'])).toBe('operations');
    expect(portalOf(['OPERATIONS_STAFF', 'PLATFORM_SUPER_ADMIN'])).toBe('platform');
  });
});
