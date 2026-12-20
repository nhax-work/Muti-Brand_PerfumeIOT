import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clickRowAction, installDomStubs, renderScreen } from '@/test-utils';
import BrandsPage from './BrandsPage';

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const mockSetStatus = vi.fn().mockResolvedValue({});
const mockSave = vi.fn().mockResolvedValue({});
const mockVerifyLegal = vi.fn().mockResolvedValue({});
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useBrands: () => ({
    data: {
      items: [
        {
          id: 'b-1',
          code: 'MAISON_AURORE',
          name: 'Maison Aurore',
          status: 'ACTIVE',
          taxCode: '0123456789',
          businessLicenseNumber: 'GP-999',
          payoutAccountMasked: {
            bankCode: 'VCB',
            maskedAccountNumber: '****8888',
            accountHolder: 'CONG TY MAISON',
          },
          legalVerifiedAt: null,
          contactInfo: { email: 'hello@aurore.vn', phone: '0901234567', website: 'aurore.vn' },
          createdAt: '2026-09-14T00:00:00Z',
        },
      ],
      meta: { page: 1, pageSize: 20, total: 1 },
    },
    isLoading: false,
  }),
  useSaveBrand: () => ({ mutateAsync: mockSave, isPending: false }),
  useBrand: (id: string | undefined) => ({
    data: id
      ? {
          payoutAccount: {
            bankCode: 'VCB',
            accountNumber: '001234568888',
            accountHolder: 'CONG TY MAISON',
          },
        }
      : undefined,
    isLoading: false,
    isError: false,
  }),
  useSetBrandStatus: () => ({ mutateAsync: mockSetStatus, isPending: false }),
  useVerifyBrandLegal: () => ({ mutateAsync: mockVerifyLegal, isPending: false }),
}));

const mockOverviewSlots = vi.fn();
vi.mock('@/routes/reports/api', async () => ({
  ...(await vi.importActual<typeof import('@/routes/reports/api')>('@/routes/reports/api')),
  useBrandOverview: () => ({
    isLoading: false,
    data: [
      {
        brandId: 'b-1',
        brandName: 'Maison Aurore',
        rentedSlotCount: 2,
        machines: [
          { machineId: 'm-1', displayName: 'Máy Vincom Đồng Khởi #1' },
          { machineId: 'm-2', displayName: 'Máy Landmark 81 #1' },
        ],
        nextExpiry: {
          slotRentalId: 'r-1',
          invoiceNumber: 'HD-0001',
          endsAt: '2027-03-20T00:00:00Z',
        },
        overdueRentalCount: 0,
        outstandingGraceFee: '0.0000',
        lowStockSlotCount: 1,
        orderCount: 94,
        revenue: '470000.0000',
      },
    ],
  }),
  useBrandOverviewSlots: (brandId: string) => {
    mockOverviewSlots(brandId);
    return {
      isLoading: false,
      data: [
        {
          slotRentalId: 'r-1',
          invoiceNumber: 'HD-0001',
          stage: 'ACTIVE',
          machineId: 'm-1',
          machineDisplayName: 'Máy Vincom Đồng Khởi #1',
          locationName: 'Vincom Đồng Khởi',
          slotId: 's-3',
          slotNumber: 3,
          fragranceProductId: 'p-1',
          productName: 'GIO',
          startsAt: '2026-12-20T00:00:00Z',
          endsAt: '2027-03-20T00:00:00Z',
          paidAt: '2026-12-20T00:00:00Z',
          remainingMl: 499.9,
          remainingSprays: 4165,
          lowStock: false,
          orderCount: 2,
          revenue: '10000.0000',
          outstandingGraceFee: '0.0000',
        },
      ],
    };
  },
}));
vi.mock('@/routes/rentals/api', async () => ({
  ...(await vi.importActual<typeof import('@/routes/rentals/api')>('@/routes/rentals/api')),
  useSlotProductPeriods: () => ({ isLoading: false, data: [] }),
}));

beforeAll(installDomStubs);
afterEach(cleanup);

describe('BrandsPage (FR-BND-01 ÷ 03, 07, FR-BND-10)', () => {
  it('đình chỉ thương hiệu đang hoạt động sau khi xác nhận (FR-BND-03, 04)', async () => {
    renderScreen(<BrandsPage />);
    await clickRowAction('Maison Aurore', 'Đình chỉ');
    fireEvent.click(await screen.findByText('Xác nhận'));
    await waitFor(() =>
      expect(mockSetStatus).toHaveBeenCalledWith({ id: 'b-1', status: 'SUSPENDED' }),
    );
  });

  it('mỗi dòng có số slot đang thuê, máy, doanh thu và việc cần chú ý; xem chi tiết mở modal thấy liên hệ và từng slot (ADR-0065)', async () => {
    renderScreen(<BrandsPage />);
    const row = screen.getByText('Maison Aurore').closest('tr')!;
    expect(within(row).getByText('2 slot · 2 máy')).toBeTruthy();
    expect(within(row).getByText('Máy Vincom Đồng Khởi #1, Máy Landmark 81 #1')).toBeTruthy();
    expect(within(row).getByText('470.000 VND')).toBeTruthy();
    expect(within(row).getByText('94 đơn')).toBeTruthy();
    expect(within(row).getByText('1 slot sắp hết hàng')).toBeTruthy();
    expect(mockOverviewSlots).not.toHaveBeenCalled();

    await clickRowAction('Maison Aurore', 'Xem chi tiết');
    const dialog = await screen.findByRole('dialog');
    expect(mockOverviewSlots).toHaveBeenCalledWith('b-1');
    expect(within(dialog).getByText('hello@aurore.vn')).toBeTruthy();
    expect(within(dialog).getByText('0901234567')).toBeTruthy();
    expect(within(dialog).getByText('Máy Vincom Đồng Khởi #1')).toBeTruthy();
    expect(within(dialog).getByText('#3')).toBeTruthy();
    expect(within(dialog).getByText('GIO')).toBeTruthy();
  });

  it('sửa thương hiệu điền sẵn liên hệ từ contactInfo', async () => {
    renderScreen(<BrandsPage />);
    fireEvent.click(screen.getByText('Sửa'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('hello@aurore.vn')).toBeTruthy();
    expect(within(dialog).getByDisplayValue('MAISON_AURORE')).toBeTruthy();
  });

  it('FR-BND-10: Super Admin mở modal xác minh pháp nhân, thấy đầy đủ tài khoản và xác nhận', async () => {
    renderScreen(<BrandsPage />);
    await clickRowAction('Maison Aurore', 'Xác minh pháp nhân');
    const dialog = await screen.findByRole('dialog');
    // Số tài khoản giữ nguyên cả số 0 ở đầu để đối chiếu hồ sơ.
    expect(within(dialog).getByText('0123456789')).toBeTruthy();
    expect(within(dialog).getByText('GP-999')).toBeTruthy();
    expect(within(dialog).getByText(/VCB · 001234568888/)).toBeTruthy();
    expect(within(dialog).queryByText(/\*\*\*\*8888/)).toBeNull();

    // Confirm verification button in modal footer
    const confirmBtn = within(dialog).getByRole('button', { name: 'Xác minh pháp nhân' });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(mockVerifyLegal).toHaveBeenCalledWith('b-1'));
  });
});
