import type { RoleCode } from '@scentstation/contracts';
import { describe, expect, it } from 'vitest';
import { notificationTarget } from './notification-target';

const ID = 'c2c9b8e0-5340-40fb-90c5-fc200a81aaaa';
const ADMIN: RoleCode[] = ['PLATFORM_SUPER_ADMIN'];
const BRAND: RoleCode[] = ['BRAND_ADMIN'];
const INVENTORY: RoleCode[] = ['INVENTORY_STAFF'];

const to = (type: string, roles: RoleCode[], referenceId: string | null = ID) =>
  notificationTarget({ type, referenceId }, roles);

describe('notificationTarget (FR-ALR-17)', () => {
  it.each([
    ['MAINTENANCE_TICKET_AUTO_CREATED', ADMIN, `/maintenance-tickets?id=${ID}`],
    ['PERIODIC_MAINTENANCE_REMINDER', ADMIN, `/maintenance-tickets?id=${ID}`],
    ['ORDER_MANUAL_REVIEW', ADMIN, `/orders?id=${ID}`],
    ['REFUND_CLAIM_SUBMITTED', ADMIN, `/refund-claims?id=${ID}`],
    ['ALERT_ESCALATED', ADMIN, `/alerts?id=${ID}`],
    ['BATCH_AUTHENTICITY_SUBMITTED', ADMIN, '/shipments?tab=batches'],
    ['BRAND_LEGAL_PROFILE_SUBMITTED', ADMIN, '/brands'],
    ['BRAND_LEGAL_VERIFIED', BRAND, '/brand-profile'],
    ['RENTAL_ACTIVE', BRAND, `/rentals/${ID}`],
    ['RENTAL_CHECKOUT_PAID', BRAND, `/rentals/checkouts/${ID}`],
    ['RENTAL_EXTENDED', BRAND, '/rentals'],
    ['MACHINE_MAINTENANCE', BRAND, '/my-slots'],
    ['RENTAL_NON_RENEWAL_REQUESTED', INVENTORY, '/bottle-returns'],
  ])('test_FR_ALR_17_target_of_%s', (type, roles, expected) => {
    expect(to(type, roles)).toBe(expected);
  });

  it('test_FR_ALR_17_reference_with_prefix_or_key — lấy đúng id, không có id thì về danh sách', () => {
    expect(to('RENTAL_GRACE_ENTERED', BRAND, `GRACE_${ID}`)).toBe(`/rentals/${ID}`);
    expect(to('ALERT_RAISED', BRAND, null)).toBe('/alerts');
  });

  it('test_FR_ALR_17_no_target_when_unknown_or_forbidden — không dẫn tới trang bị chặn quyền', () => {
    expect(to('SOMETHING_NEW', ADMIN)).toBeNull();
    expect(to('REFUND_CLAIM_SUBMITTED', BRAND)).toBeNull();
    expect(to('ORDER_MANUAL_REVIEW', INVENTORY)).toBeNull();
  });
});
