import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { NoMachineBanner } from './NoMachineBanner';

const NOTICE =
  'Bạn chưa được giao máy nào. Trang Kho chỉ hiện hàng của thương hiệu chưa có người phụ trách. Liên hệ quản trị viên để được giao máy.';

let mockUser = { id: 'u-ops', roles: ['OPERATIONS_STAFF'], permissions: ['machine.view'] };
vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: mockUser }),
}));

let mockTotal = 0;
const mockGet = vi.fn(() =>
  Promise.resolve({
    data: { items: [], meta: { page: 1, pageSize: 1, total: mockTotal } },
    response: new Response(null, { status: 200 }),
  }),
);
vi.mock('@/shared/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api')>();
  return { ...actual, api: { ...actual.api, GET: () => mockGet() } };
});

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  mockGet.mockClear();
  mockTotal = 0;
  mockUser = { id: 'u-ops', roles: ['OPERATIONS_STAFF'], permissions: ['machine.view'] };
});

describe('NoMachineBanner (ADR-0070 mục 6, FR-AUTH-12)', () => {
  it('test_FR_AUTH_12_staff_without_machine_sees_notice', async () => {
    renderScreen(<NoMachineBanner />);
    expect(await screen.findByText(NOTICE)).toBeTruthy();
  });

  it('test_FR_AUTH_12_staff_with_machine_sees_nothing', async () => {
    mockTotal = 2;
    renderScreen(<NoMachineBanner />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('test_FR_AUTH_12_super_admin_not_asked', () => {
    mockUser = {
      id: 'u-admin',
      roles: ['PLATFORM_SUPER_ADMIN', 'OPERATIONS_STAFF'],
      permissions: ['machine.view'],
    };
    renderScreen(<NoMachineBanner />);
    expect(mockGet).not.toHaveBeenCalled();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
