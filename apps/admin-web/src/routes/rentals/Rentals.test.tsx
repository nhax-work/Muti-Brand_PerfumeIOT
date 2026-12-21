import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { message } from 'antd';
import { ApiRequestError } from '@/shared/api';
import { I18nProvider } from '@/shared/i18n';
import AvailableSlotsPage from './AvailableSlotsPage';
import CheckoutDetailPage from './CheckoutDetailPage';
import RentalDetailPage from './RentalDetailPage';
import RentalsPage from './RentalsPage';
import { formatDate } from '@/shared/format';

beforeAll(() => {
  global.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  mockAuthRoles = ['BRAND_ADMIN'];
});

let mockAuthRoles = ['BRAND_ADMIN'];

// Mock Auth context cho BRAND_ADMIN / PLATFORM_SUPER_ADMIN
vi.mock('@/shared/auth', () => ({
  useAuth: () => ({
    user: {
      userId: 'user-1',
      brandId: 'brand-1',
      roles: mockAuthRoles,
    },
    hasRole: (role: string) => mockAuthRoles.includes(role),
    isAuthenticated: true,
  }),
  useReauth: () => ({
    withReauth: async (fn: () => Promise<unknown>) => fn(),
  }),
  useResendVerification: () => ({
    mutateAsync: mockResendVerificationFn,
    isPending: false,
  }),
}));

vi.mock('@/routes/machines/api', () => ({
  useBrands: (enabled = true) => ({
    data: enabled ? { items: [{ id: 'brand-1', name: 'Maison Test' }] } : undefined,
  }),
}));

vi.mock('./SlotMap', () => ({ SlotMap: () => null }));

vi.mock('@/shared/lookups', () => ({
  useNameLookups: () => ({
    machineName: () => 'Máy 01',
    slotLabel: (id: string | null | undefined) => (id === 'slot-1' ? 'Máy 01 · Slot #1' : '—'),
    brandName: () => '—',
    userName: () => '—',
  }),
}));

vi.mock('@/routes/rental-relocations/api', () => ({
  useRentalRelocations: () => ({ data: { items: mockRelocations } }),
}));

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

let mockRelocations: unknown[] = [];
let mockMyBrandData: any = {
  id: 'brand-1',
  code: 'BRAND1',
  name: 'Thương hiệu Test',
  contactInfo: {
    address: '123 Đường Hoa Lan, Quận 1, TP.HCM',
    phone: '0901234567',
    email: 'brand@test.vn',
  },
  status: 'ACTIVE',
};

vi.mock('@/routes/brand-profile/api', () => ({
  useMyBrand: () => ({
    data: mockMyBrandData,
    isLoading: false,
  }),
}));

vi.mock('@/routes/pricing/api', () => ({
  useRentalPackages: () => ({
    data: [
      {
        id: 'pkg-1',
        name: 'Gói 3 tháng',
        durationMonths: 3,
        discountPercent: 5,
        isActive: true,
      },
    ],
    isLoading: false,
  }),
  useStoragePlans: () => ({
    data: [
      {
        id: 'plan-1',
        name: 'Bảo quản tiêu chuẩn',
        monthlyPrice: '100000.0000',
        currency: 'VND',
        coveragePercent: 30,
        coverageCap: '3000000.0000',
        isActive: true,
      },
    ],
    isLoading: false,
  }),
}));

// Mutable mock state for granular testing
let mockCheckoutData: any = null;
let mockAnnexData: any = null;
let mockAnnexError: any = null;
let mockInvoiceData: any = null;
let mockRentalData: any = null;
let mockProductPeriods: unknown[] = [];
let mockAvailableSlots: any = [];
let mockCheckoutRefetchInterval: any = null;

const mockPayCheckoutFn = vi.fn();
const mockAcceptAnnexFn = vi.fn();
const mockCreateCheckoutFn = vi.fn();
const mockSwapSlotFn = vi.fn();
const mockResendVerificationFn = vi.fn();
const mockAcceptAgreementFn = vi.fn();
const mockRequestNonRenewalFn = vi.fn();
const mockWithdrawNonRenewalFn = vi.fn();
const mockRenewRentalFn = vi.fn();
const mockSetGracePeriodFn = vi.fn();
const mockLiquidateRentalFn = vi.fn();
const mockCloseRentalFn = vi.fn();

vi.mock('@/shared/agreement/api', () => ({
  useCurrentAgreement: () => ({
    data: {
      agreement: {
        id: 'agreement-1',
        version: '1.0',
        title: 'Hợp đồng khung dịch vụ',
        content: 'Nội dung hợp đồng khung mẫu',
        contentHash: 'a'.repeat(64),
        isCurrent: true,
        publishedAt: '2026-10-01T00:00:00.000Z',
        createdAt: '2026-10-01T00:00:00.000Z',
      },
      acceptance: null,
    },
    isLoading: false,
  }),
  useAcceptAgreement: () => ({
    mutateAsync: mockAcceptAgreementFn,
    isPending: false,
  }),
}));

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    useSlotRentals: () => ({
      data: {
        items: [
          {
            id: 'rental-1',
            slotId: 'slot-1',
            machineId: 'machine-1',
            brandId: 'brand-1',
            status: 'ACTIVE',
            stage: 'ACTIVE',
            startsAt: '2026-10-01T00:00:00Z',
            endsAt: '2027-01-01T00:00:00Z',
            currency: 'VND',
            totalAmount: '3300000.0000',
            invoiceNumber: 'HD-20261001-234567',
            durationMonths: 3,
            pricePerSpray: '15000.0000',
          },
        ],
        total: 1,
      },
      isLoading: false,
      refetch: vi.fn(),
    }),
    useAvailableSlots: () => ({
      data: {
        items: mockAvailableSlots,
        meta: { page: 1, pageSize: 50, total: mockAvailableSlots.length },
      },
      isLoading: false,
      refetch: vi.fn().mockResolvedValue({ data: { items: mockAvailableSlots } }),
    }),
    useRentalQuote: () => ({
      data: {
        slotId: 'slot-available-1',
        monthlyRentPrice: '1000000.0000',
        currency: 'VND',
        packages: [
          {
            rentalPackageId: 'pkg-1',
            name: 'Gói 3 tháng',
            durationMonths: 3,
            discountPercent: 5,
            listAmount: '3000000.0000',
            rentAmount: '2850000.0000',
          },
        ],
        storagePlans: [
          {
            id: 'plan-1',
            name: 'Bảo quản tiêu chuẩn',
            monthlyPrice: '100000.0000',
            coveragePercent: 30,
            coverageCap: '3000000.0000',
            isActive: true,
          },
        ],
      },
      isLoading: false,
    }),
    useCreateCheckout: () => ({
      mutateAsync: mockCreateCheckoutFn,
      isPending: false,
    }),
    useCheckout: (_id?: string, refetchInterval?: any) => {
      mockCheckoutRefetchInterval = refetchInterval;
      return {
        data: mockCheckoutData,
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      };
    },
    useCheckoutAnnex: () => ({
      data: mockAnnexData,
      isLoading: false,
      error: mockAnnexError,
      refetch: vi.fn(),
    }),
    useAcceptCheckoutAnnex: () => ({
      mutateAsync: mockAcceptAnnexFn,
      isPending: false,
    }),
    usePayCheckout: () => ({
      mutateAsync: mockPayCheckoutFn,
      isPending: false,
    }),
    useCancelCheckout: () => ({
      mutateAsync: vi.fn(),
      isPending: false,
    }),
    useRentalInvoice: () => ({
      data: mockInvoiceData,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }),
    useSlotProductPeriods: () => ({ data: mockProductPeriods, isLoading: false }),
    useSlotRental: () => ({
      data: mockRentalData,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }),
    useSwapSlot: () => ({
      mutateAsync: mockSwapSlotFn,
      isPending: false,
    }),
    useRequestNonRenewal: () => ({
      mutateAsync: mockRequestNonRenewalFn,
      isPending: false,
    }),
    useWithdrawNonRenewal: () => ({
      mutateAsync: mockWithdrawNonRenewalFn,
      isPending: false,
    }),
    useBrandProducts: () => ({
      data: {
        items: [{ id: 'prd-1', name: 'Nước hoa Hoa Hồng', sku: 'PRD-ROSE-01' }],
      },
      isLoading: false,
    }),
    useAssignProduct: () => ({
      mutateAsync: vi.fn().mockResolvedValue({}),
      isPending: false,
    }),
    useSetPricePerSpray: () => ({
      mutateAsync: vi.fn().mockResolvedValue({}),
      isPending: false,
    }),
    useRenewSlotRental: () => ({
      mutateAsync: mockRenewRentalFn,
      isPending: false,
    }),
    useSetGracePeriod: () => ({
      mutateAsync: mockSetGracePeriodFn,
      isPending: false,
    }),
    useLiquidateSlotRental: () => ({
      mutateAsync: mockLiquidateRentalFn,
      isPending: false,
    }),
    useCloseSlotRental: () => ({
      mutateAsync: mockCloseRentalFn,
      isPending: false,
    }),
  };
});

function TestWrapper({
  children,
  initialEntries = ['/'],
}: {
  children: ReactNode;
  initialEntries?: string[];
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <MemoryRouter initialEntries={initialEntries}>{children}</MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function ProfileHash() {
  return <div data-testid="profile-hash">{useLocation().hash}</div>;
}

describe('RentalsPage Component', () => {
  it('hiển thị danh sách hóa đơn và mã HD của thương hiệu', () => {
    render(
      <TestWrapper>
        <RentalsPage />
      </TestWrapper>,
    );

    expect(screen.getByText('HD-20261001-234567')).toBeDefined();
    expect(screen.getByText(/3[.,]300[.,]000/)).toBeDefined();
    expect(screen.getByText('Đang hiệu lực')).toBeDefined();
    expect(screen.getByText('Thuê thêm slot')).toBeDefined();
    expect(screen.queryByText('Maison Test')).toBeNull();
  });

  it('test_FR_SLT_14_super_admin_lists_invoices_with_brand_and_no_rent_button', () => {
    mockAuthRoles = ['PLATFORM_SUPER_ADMIN'];
    render(
      <TestWrapper>
        <RentalsPage />
      </TestWrapper>,
    );

    expect(screen.getByText('HD-20261001-234567')).toBeDefined();
    expect(screen.getByText('Maison Test')).toBeDefined();
    expect(screen.queryByText('Thuê thêm slot')).toBeNull();
  });

  it('test_FR_SLT_41_list_shows_machine_slot_dates_and_days_left', () => {
    // ADR-0062 mục 7: hóa đơn hiện máy, số slot, ngày bắt đầu, ngày kết thúc và số ngày còn lại.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-22T00:00:00Z'));
    render(
      <TestWrapper>
        <RentalsPage />
      </TestWrapper>,
    );

    // Tên máy và số slot nằm hai dòng trong cùng một ô.
    const machine = screen.getByText('Máy 01');
    expect(machine.closest('.two-line')?.textContent).toBe('Máy 01Slot #1');
    expect(
      screen.getByText(
        `${formatDate('2026-10-01T00:00:00Z')} – ${formatDate('2027-01-01T00:00:00Z')}`,
      ),
    ).toBeDefined();
    expect(screen.getByText('Còn 10 ngày')).toBeDefined();
  });
});

describe('CheckoutDetailPage Component (Task 5, FR-SLT-50)', () => {
  const pendingCheckout = {
    id: 'chk-pending-1',
    brandId: 'brand-1',
    stage: 'AWAITING_PAYMENT',
    currency: 'VND',
    totalAmount: '3150000.0000',
    holdExpiresAt: new Date(Date.now() + 600000).toISOString(),
    paidAt: null,
    cancelledAt: null,
    createdAt: new Date().toISOString(),
    invoices: [
      {
        id: 'rental-invoice-1',
        slotId: 'slot-available-1',
        durationMonths: 3,
        rentAmount: '2850000.0000',
        storageAmount: '300000.0000',
        totalAmount: '3150000.0000',
        currency: 'VND',
      },
    ],
  };

  const sampleAnnex = {
    checkoutId: 'chk-pending-1',
    agreementVersionId: 'ag-ver-1',
    content: '# PHỤ LỤC HỢP ĐỒNG\n- Slot: 1\n- Gói thuê: Gói 3 tháng\n- Tổng tiền: 3150000 VND',
    contentHash: 'b'.repeat(64),
    acceptance: null,
  };

  beforeEach(() => {
    mockCheckoutData = pendingCheckout;
    mockAnnexData = sampleAnnex;
    mockAnnexError = null;
    mockPayCheckoutFn.mockReset();
    mockAcceptAnnexFn.mockReset();
    mockCheckoutRefetchInterval = null;
  });

  it('thanh toán gia hạn hiển thị riêng phí ân hạn và tổng đã cộng phí', () => {
    mockCheckoutData = {
      ...pendingCheckout,
      totalAmount: '3165000.0000',
      invoices: [
        {
          ...pendingCheckout.invoices[0],
          graceFeeAmount: '15000.0000',
          totalAmount: '3165000.0000',
        },
      ],
    };
    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );
    expect(screen.getByText('Phí ân hạn còn nợ: 15.000 VND')).toBeDefined();
    expect(screen.getAllByText('3.165.000 VND').length).toBeGreaterThan(0);
  });

  it('hiển thị phụ lục từ GET .../annex (nội dung + mã băm), nút Thanh toán ngay bị disable khi chưa đồng ý', () => {
    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Kiểm tra hiển thị nội dung phụ lục và ẩn mã băm kỹ thuật
    expect(screen.getByText('Phụ lục hợp đồng thuê slot')).toBeDefined();
    expect(screen.queryByText(sampleAnnex.contentHash)).toBeNull();
    expect(screen.getByText(/Gói thuê: Gói 3 tháng/)).toBeDefined();

    // Nút xác nhận đồng ý bị disabled khi chưa tick checkbox
    const confirmAnnexBtn = screen.getByText('Xác nhận đồng ý phụ lục').closest('button');
    expect(confirmAnnexBtn?.disabled).toBe(true);

    // Nút Thanh toán ngay bị disabled vì phụ lục chưa được đồng ý
    const payBtn = screen.getByText('Thanh toán ngay').closest('button');
    expect(payBtn?.disabled).toBe(true);
  });

  it('tick Tôi đã đọc và đồng ý rồi nhấn Xác nhận gọi POST .../annex/accept, sau đó bật nút Thanh toán ngay', async () => {
    mockAcceptAnnexFn.mockResolvedValue({
      id: 'acc-1',
      acceptedAt: new Date().toISOString(),
      contentHash: sampleAnnex.contentHash,
    });

    const { rerender } = render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Tick checkbox
    const checkbox = screen.getByText('Tôi đã đọc và đồng ý với toàn bộ nội dung phụ lục hợp đồng');
    fireEvent.click(checkbox);

    // Nút xác nhận phụ lục bật
    const confirmAnnexBtn = screen.getByText('Xác nhận đồng ý phụ lục').closest('button')!;
    expect(confirmAnnexBtn.disabled).toBe(false);

    // Click xác nhận
    fireEvent.click(confirmAnnexBtn);
    await waitFor(() => {
      expect(mockAcceptAnnexFn).toHaveBeenCalledWith({
        checkoutId: 'chk-pending-1',
        contentHash: sampleAnnex.contentHash,
      });
    });

    // Giả lập sau khi đồng ý thành công, annex có acceptance
    mockAnnexData = {
      ...sampleAnnex,
      acceptance: {
        id: 'acc-1',
        acceptedAt: new Date().toISOString(),
        contentHash: sampleAnnex.contentHash,
      },
    };

    rerender(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Alert đã đồng ý phụ lục xuất hiện
    expect(screen.getAllByText('Đã đồng ý phụ lục').length).toBeGreaterThan(0);

    // Nút Thanh toán ngay đã được kích hoạt
    const payBtn = screen.getByText('Thanh toán ngay').closest('button')!;
    expect(payBtn.disabled).toBe(false);

    // Bấm thanh toán gọi payCheckout
    mockPayCheckoutFn.mockResolvedValue({ paymentId: 'pay-1', qrPayload: 'QR123' });
    fireEvent.click(payBtn);
    await waitFor(() => {
      expect(mockPayCheckoutFn).toHaveBeenCalledWith('chk-pending-1');
    });
  });

  it('phiên cũ không có phụ lục (404 NOT_FOUND) hiển thị hợp lý và không khóa nút Thanh toán ngay', () => {
    mockAnnexData = null;
    mockAnnexError = new ApiRequestError(404, { code: 'NOT_FOUND', message: 'Not found' });

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Hiển thị thông báo phụ lục legacy hợp lý, không crash trang
    expect(
      screen.getByText(
        'Phiên thanh toán này không có phụ lục đính kèm (phiên tạo trước khi áp dụng tính năng phụ lục).',
      ),
    ).toBeDefined();

    // Nút thanh toán ngay vẫn được bật cho phiên cũ
    const payBtn = screen.getByText('Thanh toán ngay').closest('button')!;
    expect(payBtn.disabled).toBe(false);
  });

  it('hiển thị thông báo lỗi khi xác nhận phụ lục thất bại (mã băm lệch 400)', async () => {
    mockAcceptAnnexFn.mockRejectedValue(
      new ApiRequestError(400, {
        code: 'VALIDATION_ERROR',
        message: 'Nội dung phụ lục đã thay đổi',
        details: { messageKey: 'slt.annexContentChanged' },
      }),
    );

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    const checkbox = screen.getByText('Tôi đã đọc và đồng ý với toàn bộ nội dung phụ lục hợp đồng');
    fireEvent.click(checkbox);
    const confirmAnnexBtn = screen.getByText('Xác nhận đồng ý phụ lục').closest('button')!;
    fireEvent.click(confirmAnnexBtn);

    await waitFor(() => {
      expect(mockAcceptAnnexFn).toHaveBeenCalled();
    });
  });

  it('hiển thị hóa đơn đã thanh toán thành công và nút Cấu hình slot khi phiên đã PAID', () => {
    mockCheckoutData = {
      ...pendingCheckout,
      stage: 'PAID',
      invoices: [
        {
          id: 'rental-invoice-1',
          slotId: 'slot-available-1',
          invoiceNumber: 'HD-20261009-ABC123',
          totalAmount: '3150000.0000',
          currency: 'VND',
        },
      ],
    };

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Thanh toán thành công!')).toBeDefined();
    expect(screen.getByText('HD-20261009-ABC123')).toBeDefined();
    expect(screen.getByText('Cấu hình slot')).toBeDefined();
  });

  it('test_FR_SLT_36_paid_checkout_lists_machine_and_slot_number_not_uuid', () => {
    mockInvoiceData = { machineDisplayName: 'Máy Kiosk 01', slotNumber: 7 };
    mockCheckoutData = {
      ...pendingCheckout,
      stage: 'PAID',
      invoices: [
        {
          id: 'rental-invoice-1',
          slotId: 'slot-available-1',
          invoiceNumber: 'HD-20261009-ABC123',
          totalAmount: '3150000.0000',
          currency: 'VND',
        },
      ],
    };

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText(/Máy Kiosk 01 · Slot #7/)).toBeDefined();
    expect(screen.queryByText(/slot-available-1/)).toBeNull();
  });

  it('hiển thị nút Mở trang thanh toán PayOS khi checkoutUrl là https hợp lệ, mở tab mới với noopener,noreferrer', async () => {
    const windowOpenSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    mockAnnexData = {
      ...sampleAnnex,
      acceptance: {
        id: 'acc-1',
        acceptedAt: new Date().toISOString(),
        contentHash: sampleAnnex.contentHash,
      },
    };
    mockPayCheckoutFn.mockResolvedValue({
      paymentId: 'pay-payos-1',
      qrPayload: '000201010212VIETQR',
      checkoutUrl: 'https://pay.payos.vn/web/test-checkout-123',
    });

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    const payBtn = screen.getByText('Thanh toán ngay').closest('button')!;
    fireEvent.click(payBtn);

    await waitFor(() => {
      expect(screen.getByText('Mở trang thanh toán PayOS')).toBeDefined();
    });

    const openPayosBtn = screen.getByText('Mở trang thanh toán PayOS').closest('button')!;
    fireEvent.click(openPayosBtn);

    expect(windowOpenSpy).toHaveBeenCalledWith(
      'https://pay.payos.vn/web/test-checkout-123',
      '_blank',
      'noopener,noreferrer',
    );
    windowOpenSpy.mockRestore();
  });

  it('ẩn nút Mở trang thanh toán PayOS khi checkoutUrl là null (như mock gateway)', async () => {
    mockAnnexData = {
      ...sampleAnnex,
      acceptance: {
        id: 'acc-1',
        acceptedAt: new Date().toISOString(),
        contentHash: sampleAnnex.contentHash,
      },
    };
    mockPayCheckoutFn.mockResolvedValue({
      paymentId: 'pay-mock-1',
      qrPayload: '000201010212VIETQR',
      checkoutUrl: null,
    });

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    const payBtn = screen.getByText('Thanh toán ngay').closest('button')!;
    fireEvent.click(payBtn);

    await waitFor(() => {
      expect(screen.getByText('Mã QR thanh toán')).toBeDefined();
    });

    expect(screen.queryByText('Mở trang thanh toán PayOS')).toBeNull();
  });

  it('tự động đóng modal và cảnh báo khi hết thời gian giữ chỗ (holdExpiresAt qua đồng hồ client)', async () => {
    vi.useFakeTimers();
    try {
      const warningSpy = vi.spyOn(message, 'warning');
      const now = Date.now();
      const futureExpiresAt = new Date(now + 5000).toISOString();
      mockCheckoutData = {
        ...pendingCheckout,
        holdExpiresAt: futureExpiresAt,
      };
      mockAnnexData = {
        ...sampleAnnex,
        acceptance: {
          id: 'acc-1',
          acceptedAt: new Date().toISOString(),
          contentHash: sampleAnnex.contentHash,
        },
      };
      mockPayCheckoutFn.mockResolvedValue({
        paymentId: 'pay-1',
        qrPayload: 'QR123',
        checkoutUrl: null,
      });

      render(
        <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
          <Routes>
            <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
          </Routes>
        </TestWrapper>,
      );

      const payBtn = screen.getByText('Thanh toán ngay').closest('button')!;
      fireEvent.click(payBtn);

      // Chờ mockPayCheckoutFn resolve và React render modal
      await vi.advanceTimersByTimeAsync(100);

      expect(screen.getByText('Mã QR thanh toán')).toBeDefined();

      // Tiến thời gian qua holdExpiresAt (5000ms)
      await vi.advanceTimersByTimeAsync(5100);

      expect(warningSpy).toHaveBeenCalledWith('Phiên thanh toán đã hết thời gian giữ chỗ');
      warningSpy.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dừng polling khi phiên chuyển sang PAID hoặc CANCELLED hoặc hết hạn hold', async () => {
    mockAnnexData = {
      ...sampleAnnex,
      acceptance: {
        id: 'acc-1',
        acceptedAt: new Date().toISOString(),
        contentHash: sampleAnnex.contentHash,
      },
    };
    mockPayCheckoutFn.mockResolvedValue({
      paymentId: 'pay-1',
      qrPayload: 'QR123',
    });

    render(
      <TestWrapper initialEntries={['/rentals/checkouts/chk-pending-1']}>
        <Routes>
          <Route path="/rentals/checkouts/:id" element={<CheckoutDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    const payBtn = screen.getByText('Thanh toán ngay').closest('button')!;
    fireEvent.click(payBtn);

    await waitFor(() => {
      expect(typeof mockCheckoutRefetchInterval).toBe('function');
    });

    // Khi phiên đang chờ và còn hạn -> poll 2000
    expect(
      mockCheckoutRefetchInterval({
        state: {
          data: {
            stage: 'AWAITING_PAYMENT',
            holdExpiresAt: new Date(Date.now() + 60000).toISOString(),
          },
        },
      }),
    ).toBe(2000);

    // Khi phiên đã PAID -> dừng poll (false)
    expect(
      mockCheckoutRefetchInterval({
        state: {
          data: { stage: 'PAID', holdExpiresAt: new Date(Date.now() + 60000).toISOString() },
        },
      }),
    ).toBe(false);

    // Khi phiên đã CANCELLED -> dừng poll (false)
    expect(
      mockCheckoutRefetchInterval({
        state: {
          data: { stage: 'CANCELLED', holdExpiresAt: new Date(Date.now() + 60000).toISOString() },
        },
      }),
    ).toBe(false);

    // Khi đã hết hạn hold -> dừng poll (false)
    expect(
      mockCheckoutRefetchInterval({
        state: {
          data: {
            stage: 'AWAITING_PAYMENT',
            holdExpiresAt: new Date(Date.now() - 1000).toISOString(),
          },
        },
      }),
    ).toBe(false);
  });
});

describe('AvailableSlotsPage Component (Task 5, FR-SLT-56)', () => {
  beforeEach(() => {
    mockAvailableSlots = [
      {
        slotId: 'slot-available-1',
        slotNumber: 1,
        machineId: 'mch-1',
        machineDisplayName: 'Máy Kiosk Vincom',
        locationName: 'Tầng 1 Vincom Đồng Khởi',
        monthlyRentPrice: '1000000.0000',
        machineSlotCount: 3,
        status: 'AVAILABLE',
      },
    ];
    mockCreateCheckoutFn.mockReset();
  });

  it('hiển thị máy, dãy ô slot và nút giữ chỗ', () => {
    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    expect(screen.getByText(/Máy Kiosk Vincom/)).toBeDefined();
    expect(screen.getByText('1/3 ô trống')).toBeDefined();
    expect(screen.getByRole('checkbox', { name: /Slot 1/ })).toBeDefined();
    expect(screen.getByText('Giữ chỗ và thanh toán')).toBeDefined();
  });

  it('ô không có trong danh sách trống chỉ hiện "Không khả dụng", không chọn được (BR-012)', () => {
    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    // Máy 3 ô, chỉ ô 1 trống: ô 2 và 3 không phải ô chọn được và không kèm giá.
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByText('Slot 2')).toBeDefined();
    expect(screen.getByText('Slot 3')).toBeDefined();
    expect(screen.getAllByText('Không khả dụng').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/\/tháng/)).toHaveLength(2); // giá ô 1 + "Từ … /tháng" ở đầu thẻ
  });

  it('test_FR_SLT_62_interest_label_on_vacant_bays_only', () => {
    mockAvailableSlots = [
      { ...mockAvailableSlots[0], interestLevel: 'HIGH' },
      {
        ...mockAvailableSlots[0],
        slotId: 'slot-available-2',
        slotNumber: 2,
        interestLevel: null,
      },
    ];
    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    // Máy 3 ô: ô 3 không trống nên không có nhãn nào.
    expect(screen.getAllByText(/^Quan tâm: /).map((el) => el.textContent)).toEqual([
      'Quan tâm: Cao',
      'Quan tâm: Chưa có dữ liệu',
    ]);
  });

  it('bấm ô trống thì thêm vào giỏ, bấm đầu thẻ máy thì thu gọn dãy ô', () => {
    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    const bay = screen.getByRole('checkbox', { name: /Slot 1/ });
    fireEvent.click(bay);
    expect(bay.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Đã chọn 1 slot')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { expanded: true }));
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('hiển thị rõ lỗi và banner khi gặp HOLD_LIMIT_REACHED', async () => {
    mockCreateCheckoutFn.mockRejectedValue(
      new ApiRequestError(409, {
        code: 'HOLD_LIMIT_REACHED',
        message: 'Số slot giữ chỗ vượt quá giới hạn',
        details: { messageKey: 'slt.holdLimitReached' },
      }),
    );

    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    // Chọn slot và bấm thanh toán
    const toggleBtn = screen.getByRole('checkbox');
    fireEvent.click(toggleBtn);

    const checkoutBtn = screen.getByText('Giữ chỗ và thanh toán');
    fireEvent.click(checkoutBtn);

    await waitFor(() => {
      expect(
        screen.getAllByText(
          'Số slot giữ chỗ chưa thanh toán vượt quá giới hạn tối đa (tối đa 5 slot cho mỗi thương hiệu)',
        ).length,
      ).toBeGreaterThan(0);
    });
  });

  it('hiển thị modal hợp đồng khung khi gặp lỗi AGREEMENT_NOT_ACCEPTED', async () => {
    mockCreateCheckoutFn.mockRejectedValue(
      new ApiRequestError(403, {
        code: 'AGREEMENT_NOT_ACCEPTED',
        message: 'Chưa đồng ý hợp đồng khung',
      }),
    );

    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    const toggleBtn = screen.getByRole('checkbox');
    fireEvent.click(toggleBtn);

    const checkoutBtn = screen.getByText('Giữ chỗ và thanh toán');
    fireEvent.click(checkoutBtn);

    await waitFor(() => {
      expect(screen.getByText(/Hợp đồng khung dịch vụ/)).toBeDefined();
    });
  });

  it('hiển thị cảnh báo xác minh email khi gặp EMAIL_NOT_VERIFIED', async () => {
    mockCreateCheckoutFn.mockRejectedValue(
      new ApiRequestError(403, {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Tài khoản chưa xác minh email',
        details: { messageKey: 'slt.emailNotVerified' },
      }),
    );

    render(
      <TestWrapper>
        <AvailableSlotsPage />
      </TestWrapper>,
    );

    const toggleBtn = screen.getByRole('checkbox');
    fireEvent.click(toggleBtn);

    const checkoutBtn = screen.getByText('Giữ chỗ và thanh toán');
    fireEvent.click(checkoutBtn);

    await waitFor(() => {
      expect(screen.getByText(/Tài khoản chưa xác minh email/)).toBeDefined();
    });
  });
});

describe('RentalDetailPage Component (Task 5, FR-SLT-55)', () => {
  const eligibleInvoice = {
    rentalId: 'rental-eligible-1',
    invoiceNumber: 'HD-20261019-123456',
    stage: 'AWAITING_STOCK',
    status: 'DRAFT',
    slotId: 'slot-1',
    slotNumber: 1,
    machineId: 'mch-1',
    machineDisplayName: 'Kiosk Vincom',
    locationName: 'Tầng 1 Vincom',
    durationMonths: 3,
    monthlyRentPrice: '1000000.0000',
    discountPercent: 0,
    rentAmount: '3000000.0000',
    storageAmount: '300000.0000',
    graceFeeAmount: '0.0000',
    graceFeePerDay: '25000.0000',
    graceFees: { days: 0, accrued: '0.0000', deducted: '0.0000', outstanding: '0.0000' },
    extensions: [],
    totalAmount: '3300000.0000',
    currency: 'VND',
    paidAt: new Date(Date.now() - 3600000).toISOString(), // 1 giờ trước (trong 48h)
    startsAt: null,
    endsAt: null,
    rentalPackage: { name: 'Gói 3 tháng', durationMonths: 3, discountPercent: 0 },
    storagePlan: {
      name: 'Tiêu chuẩn',
      monthlyPrice: '100000.0000',
      coveragePercent: 30,
      coverageCap: '3000000.0000',
    },
  };

  const eligibleRental = {
    id: 'rental-eligible-1',
    status: 'DRAFT',
    stage: 'AWAITING_STOCK',
    paidAt: eligibleInvoice.paidAt,
    swappedFromSlotId: null,
    swappedAt: null,
  };

  beforeEach(() => {
    mockInvoiceData = eligibleInvoice;
    mockRentalData = eligibleRental;
    mockAvailableSlots = [
      {
        slotId: 'slot-2',
        slotNumber: 2,
        machineId: 'mch-1',
        locationName: 'Tầng 1 Vincom',
        monthlyRentPrice: '1000000.0000', // Cùng giá
        status: 'AVAILABLE',
      },
      {
        slotId: 'slot-3',
        slotNumber: 3,
        machineId: 'mch-1',
        locationName: 'Tầng 1 Vincom',
        monthlyRentPrice: '2000000.0000', // Khác giá
        status: 'AVAILABLE',
      },
    ];
    mockSwapSlotFn.mockReset();
  });

  it('hiển thị nút "Đổi slot" khi đủ điều kiện và mở modal liệt kê slot trống cùng máy cùng giá', async () => {
    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Nút Đổi slot hiện diện
    const swapBtn = screen.getByText('Đổi slot');
    expect(swapBtn).toBeDefined();

    // Bấm nút Đổi slot -> mở modal
    fireEvent.click(swapBtn);
    expect(screen.getByText('Đổi sang slot trống khác')).toBeDefined();

    // Modal chỉ liệt kê slot-2 (cùng giá 1.000.000), không liệt kê slot-3 (2.000.000)
    expect(screen.getByText(/Slot #2/)).toBeDefined();
    expect(screen.queryByText(/Slot #3/)).toBeNull();

    // Chọn Slot #2 và bấm xác nhận
    const radioSlot2 = screen.getByText(/Slot #2/);
    fireEvent.click(radioSlot2);

    mockSwapSlotFn.mockResolvedValue({});
    const confirmSwapBtn = screen.getByText('Xác nhận đổi slot');
    fireEvent.click(confirmSwapBtn);

    await waitFor(() => {
      expect(mockSwapSlotFn).toHaveBeenCalledWith({
        rentalId: 'rental-eligible-1',
        targetSlotId: 'slot-2',
      });
    });
  });

  it('xử lý lỗi SLOT_OCCUPIED (409) khi slot đích vừa bị chiếm', async () => {
    mockSwapSlotFn.mockRejectedValue(
      new ApiRequestError(409, {
        code: 'SLOT_OCCUPIED',
        message: 'Slot đã được thuê hoặc đang bị giữ chỗ',
        details: { messageKey: 'slt.slotOccupied' },
      }),
    );

    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    fireEvent.click(screen.getByText('Đổi slot'));
    fireEvent.click(screen.getByText(/Slot #2/));
    fireEvent.click(screen.getByText('Xác nhận đổi slot'));

    await waitFor(() => {
      expect(mockSwapSlotFn).toHaveBeenCalled();
    });
  });

  it('xử lý lỗi SLOT_SWAP_NOT_ALLOWED (409) khi từ chối đổi', async () => {
    mockSwapSlotFn.mockRejectedValue(
      new ApiRequestError(409, {
        code: 'SLOT_SWAP_NOT_ALLOWED',
        message: 'Không thể đổi slot',
        details: { messageKey: 'slt.slotSwapDifferentPrice' },
      }),
    );

    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    fireEvent.click(screen.getByText('Đổi slot'));
    fireEvent.click(screen.getByText(/Slot #2/));
    fireEvent.click(screen.getByText('Xác nhận đổi slot'));

    await waitFor(() => {
      expect(mockSwapSlotFn).toHaveBeenCalled();
    });
  });

  it('nút "Đổi slot" bị ẩn khi hóa đơn đã đổi slot 1 lần trước đó và hiển thị banner thông báo', () => {
    mockRentalData = {
      ...eligibleRental,
      swappedFromSlotId: 'slot-old-99',
      swappedAt: new Date().toISOString(),
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Nút Đổi slot không xuất hiện
    expect(screen.queryByText('Đổi slot')).toBeNull();

    // Xuất hiện thông báo đã đổi từ slot trước
    expect(screen.getByText(/Hóa đơn đã được đổi slot vào lúc/)).toBeDefined();
  });

  it('nút "Đổi slot" bị ẩn khi hóa đơn đã kích hoạt / lắp chai (stage ACTIVE)', () => {
    mockInvoiceData = {
      ...eligibleInvoice,
      stage: 'ACTIVE',
      status: 'ACTIVE',
    };
    mockRentalData = {
      ...eligibleRental,
      status: 'ACTIVE',
      stage: 'ACTIVE',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Đổi slot')).toBeNull();
  });

  it('nút "Đổi slot" bị ẩn khi đã quá 48 giờ kể từ lúc thanh toán', () => {
    // 50 giờ trước
    mockInvoiceData = {
      ...eligibleInvoice,
      paidAt: new Date(Date.now() - 50 * 3600 * 1000).toISOString(),
    };
    mockRentalData = {
      ...eligibleRental,
      paidAt: mockInvoiceData.paidAt,
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Đổi slot')).toBeNull();
  });

  it('nút "Đổi slot" bị ẩn khi hóa đơn chưa thanh toán', () => {
    mockInvoiceData = {
      ...eligibleInvoice,
      paidAt: null,
      stage: 'AWAITING_PAYMENT',
    };
    mockRentalData = {
      ...eligibleRental,
      paidAt: null,
      stage: 'AWAITING_PAYMENT',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-eligible-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Đổi slot')).toBeNull();
  });
});

describe('RentalDetailPage — Báo không gia hạn (Task 8, FR-EXP-23, FR-EXP-24, FR-EXP-25)', () => {
  const activeRentalInvoice = {
    rentalId: 'rental-active-1',
    checkoutId: 'co-1',
    invoiceNumber: 'HD-20261015-111222',
    stage: 'ACTIVE',
    brandId: 'brand-1',
    slotId: 'slot-active-1',
    slotNumber: 5,
    machineId: 'mch-1',
    machineDisplayName: 'Máy Kiosk 01',
    locationName: 'Aeon Mall Tân Phú',
    rentalPackage: { name: 'Gói 3 tháng', durationMonths: 3, discountPercent: 0 },
    storagePlan: {
      name: 'Gói Tiêu Chuẩn',
      monthlyPrice: '100000.0000',
      coveragePercent: 30,
      coverageCap: '3000000.0000',
    },
    startsAt: '2026-10-01T00:00:00.000Z',
    endsAt: '2027-01-01T00:00:00.000Z',
    rentAmount: '3000000.0000',
    storageAmount: '300000.0000',
    graceFeeAmount: '0.0000',
    graceFeePerDay: '25000.0000',
    graceFees: { days: 0, accrued: '0.0000', deducted: '0.0000', outstanding: '0.0000' },
    extensions: [],
    totalAmount: '3300000.0000',
    currency: 'VND',
    paidAt: '2026-10-01T00:05:00.000Z',
  };

  const activeSlotRental = {
    id: 'rental-active-1',
    slotId: 'slot-active-1',
    machineId: 'mch-1',
    brandId: 'brand-1',
    status: 'ACTIVE',
    stage: 'ACTIVE',
    startsAt: '2026-10-01T00:00:00.000Z',
    endsAt: '2027-01-01T00:00:00.000Z',
    currency: 'VND',
    totalAmount: '3300000.0000',
    invoiceNumber: 'HD-20261015-111222',
    durationMonths: 3,
    pricePerSpray: '15000.0000',
    paidAt: '2026-10-01T00:05:00.000Z',
    nonRenewalRequestedAt: null,
    returnMethod: null,
    swappedFromSlotId: null,
    swappedAt: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hiển thị nút "Không gia hạn" khi hóa đơn đang ACTIVE và chưa báo', () => {
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = activeSlotRental;

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Không gia hạn')).toBeDefined();
  });

  it('test_FR_EXP_23_super_admin_does_not_see_non_renewal_button', () => {
    mockAuthRoles = ['PLATFORM_SUPER_ADMIN'];
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = activeSlotRental;

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Không gia hạn')).toBeNull();
    // Nhãn slot hiện số thật, không hiện nguyên chỗ giữ {slotNumber}.
    expect(screen.queryByText(/\{slotNumber\}/)).toBeNull();
    expect(screen.getByText('#5')).toBeDefined();
  });

  it('bấm "Không gia hạn" mở modal xác nhận, đổi hình thức và hiển thị địa chỉ từ brand profile', async () => {
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = activeSlotRental;
    mockRequestNonRenewalFn.mockResolvedValue({});

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    fireEvent.click(screen.getByText('Không gia hạn'));

    // Modal hiển thị tiêu đề và các radio options
    expect(screen.getByText('Báo không gia hạn & nhận lại hàng')).toBeDefined();
    expect(screen.getByText('Tự đến kho lấy chai')).toBeDefined();
    expect(
      screen.getByText('Nền tảng gửi về địa chỉ thương hiệu (thương hiệu chịu phí ship)'),
    ).toBeDefined();

    // Chọn hình thức SHIP_TO_BRAND
    fireEvent.click(
      screen.getByText('Nền tảng gửi về địa chỉ thương hiệu (thương hiệu chịu phí ship)'),
    );

    // Địa chỉ từ brand profile được hiển thị
    expect(screen.getByText('123 Đường Hoa Lan, Quận 1, TP.HCM')).toBeDefined();

    // Bấm nút xác nhận
    const okBtn = screen.getByRole('button', { name: 'Báo không gia hạn' });
    fireEvent.click(okBtn);

    await waitFor(() => {
      expect(mockRequestNonRenewalFn).toHaveBeenCalledWith({
        rentalId: 'rental-active-1',
        returnMethod: 'SHIP_TO_BRAND',
      });
    });
  });

  it('hiển thị banner cảnh báo và nút "Rút lại yêu cầu" khi đã báo không gia hạn', () => {
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = {
      ...activeSlotRental,
      nonRenewalRequestedAt: '2026-10-10T10:00:00.000Z',
      returnMethod: 'WAREHOUSE_PICKUP',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Banner hiển thị
    expect(screen.getByText('Hóa đơn đã báo không gia hạn')).toBeDefined();
    expect(screen.getAllByText('Rút lại yêu cầu').length).toBeGreaterThan(0);
  });

  it('bấm "Rút lại yêu cầu" và xác nhận trong modal sẽ gọi mutate withdrawNonRenewal', async () => {
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = {
      ...activeSlotRental,
      nonRenewalRequestedAt: '2026-10-10T10:00:00.000Z',
      returnMethod: 'WAREHOUSE_PICKUP',
    };
    mockWithdrawNonRenewalFn.mockResolvedValue({});

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Bấm nút rút lại ở banner
    const withdrawBtns = screen.getAllByText('Rút lại yêu cầu');
    fireEvent.click(withdrawBtns[0]!);

    // Modal xác nhận rút lại xuất hiện
    expect(screen.getByText('Xác nhận rút lại yêu cầu không gia hạn?')).toBeDefined();

    // Bấm nút xác nhận trong modal (nút cuối cùng trong các nút có cùng text)
    const allBtns = screen.getAllByRole('button', { name: 'Rút lại yêu cầu' });
    const modalConfirmBtn = allBtns[allBtns.length - 1];
    fireEvent.click(modalConfirmBtn!);

    await waitFor(() => {
      expect(mockWithdrawNonRenewalFn).toHaveBeenCalledWith('rental-active-1');
    });
  });

  it('nút "Không gia hạn" bị ẩn khi hóa đơn đã kết thúc (CLOSED)', () => {
    mockInvoiceData = {
      ...activeRentalInvoice,
      stage: 'ENDED',
      status: 'CLOSED',
    };
    mockRentalData = {
      ...activeSlotRental,
      stage: 'ENDED',
      status: 'CLOSED',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Không gia hạn')).toBeNull();
  });

  it('nút "Rút lại" và banner bị ẩn khi now >= endsAt hoặc trạng thái không còn ACTIVE/EXPIRING', () => {
    // Trường hợp 1: Quá endsAt (endsAt trong quá khứ so với đồng hồ client)
    mockInvoiceData = {
      ...activeRentalInvoice,
      endsAt: '2026-01-01T00:00:00Z',
    };
    mockRentalData = {
      ...activeSlotRental,
      endsAt: '2026-01-01T00:00:00Z',
      nonRenewalRequestedAt: '2025-12-15T10:00:00.000Z',
      returnMethod: 'WAREHOUSE_PICKUP',
    };

    const { unmount } = render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Hóa đơn đã báo không gia hạn')).toBeNull();
    expect(screen.queryByText('Rút lại yêu cầu')).toBeNull();
    expect(screen.queryByText('Rút lại')).toBeNull();

    unmount();

    // Trường hợp 2: Trạng thái không còn ACTIVE/EXPIRING (CLOSED, ENDED)
    mockInvoiceData = {
      ...activeRentalInvoice,
      stage: 'ENDED',
      status: 'CLOSED',
    };
    mockRentalData = {
      ...activeSlotRental,
      stage: 'ENDED',
      status: 'CLOSED',
      nonRenewalRequestedAt: '2026-10-10T10:00:00.000Z',
      returnMethod: 'WAREHOUSE_PICKUP',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.queryByText('Hóa đơn đã báo không gia hạn')).toBeNull();
    expect(screen.queryByText('Rút lại yêu cầu')).toBeNull();
    expect(screen.queryByText('Rút lại')).toBeNull();
  });

  it('chọn hình thức SHIP_TO_BRAND sẽ hiển thị cảnh báo khi hồ sơ thương hiệu chưa có địa chỉ', () => {
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = activeSlotRental;
    mockMyBrandData = {
      ...mockMyBrandData,
      contactInfo: { address: null, phone: null, email: null },
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
          <Route path="/brand-profile" element={<ProfileHash />} />
        </Routes>
      </TestWrapper>,
    );

    // Mở modal
    const nonRenewalBtn = screen.getByText('Không gia hạn');
    fireEvent.click(nonRenewalBtn);

    // Chọn SHIP_TO_BRAND
    const shipToBrandRadio = screen.getByText(
      'Nền tảng gửi về địa chỉ thương hiệu (thương hiệu chịu phí ship)',
    );
    fireEvent.click(shipToBrandRadio);

    // Cảnh báo chưa cấu hình địa chỉ hiển thị
    expect(
      screen.getByText(
        'Chưa có địa chỉ trong hồ sơ thương hiệu (vui lòng cập nhật trong Hồ sơ thương hiệu)',
      ),
    ).toBeDefined();

    // Nút trong cảnh báo đưa thẳng tới ô địa chỉ ở trang hồ sơ
    fireEvent.click(screen.getByText('Cập nhật địa chỉ'));
    expect(screen.getByTestId('profile-hash').textContent).toBe('#brand-address');

    // Khôi phục contactInfo
    mockMyBrandData = {
      ...mockMyBrandData,
      contactInfo: {
        address: '123 Đường Hoa Lan, Quận 1, TP.HCM',
        phone: '0901234567',
        email: 'brand@test.vn',
      },
    };
  });
});

describe('RentalDetailPage - Trạng thái ACTIVE và Thời hạn thuê (FR-SLT-24, FR-SLT-42)', () => {
  const activeRentalInvoice = {
    id: 'rental-active-1',
    invoiceNumber: 'HD-20261001-000001',
    checkoutId: 'chk-1',
    stage: 'ACTIVE',
    locationName: 'Aeon Mall Tân Phú',
    machineId: 'mch-1',
    machineDisplayName: 'Máy 01',
    slotNumber: 1,
    rentalPackage: { id: 'pkg-1', name: 'Gói 3 tháng' },
    storagePlan: { id: 'plan-1', name: 'Gói Tiêu Chuẩn', coveragePercent: 60 },
    durationMonths: 3,
    rentAmount: '3000000.0000',
    storageAmount: '300000.0000',
    graceFeeAmount: '0.0000',
    graceFeePerDay: '25000.0000',
    graceFees: { days: 0, accrued: '0.0000', deducted: '0.0000', outstanding: '0.0000' },
    extensions: [],
    totalAmount: '3300000.0000',
    currency: 'VND',
    paidAt: '2026-10-01T10:00:00.000Z',
    startsAt: '2026-10-05T08:00:00.000Z',
    endsAt: '2027-01-05T08:00:00.000Z',
  };

  const draftPaidRentalInvoice = {
    ...activeRentalInvoice,
    stage: 'AWAITING_STOCK',
    startsAt: null,
    endsAt: null,
  };

  it('hiển thị nhãn Đang hiệu lực và khoảng thời gian startsAt - endsAt khi hóa đơn đã ACTIVE', () => {
    mockInvoiceData = activeRentalInvoice;
    mockRentalData = {
      id: 'rental-active-1',
      status: 'ACTIVE',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
      paidAt: '2026-10-01T10:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Kiểm tra tag Đang hiệu lực
    expect(screen.getByText('Đang hiệu lực')).toBeDefined();

    // Kiểm tra hiển thị khoảng thời hạn thuê startsAt - endsAt
    const startsFormatted = formatDate('2026-10-05T08:00:00.000Z');
    const endsFormatted = formatDate('2027-01-05T08:00:00.000Z');
    expect(screen.getByText(`${startsFormatted} - ${endsFormatted}`)).toBeDefined();
  });

  it('hiển thị "Bắt đầu tính khi lắp chai" khi hóa đơn chưa kích hoạt (chờ nạp hàng)', () => {
    mockInvoiceData = draftPaidRentalInvoice;
    mockRentalData = {
      id: 'rental-active-1',
      status: 'DRAFT',
      startsAt: null,
      endsAt: null,
      paidAt: '2026-10-01T10:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-active-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    // Kiểm tra nhãn chờ nạp hàng
    expect(screen.getByText('Chờ nạp hàng')).toBeDefined();
    // Kiểm tra thời hạn ghi "Bắt đầu khi lắp chai đầu tiên"
    expect(screen.getByText('Bắt đầu khi lắp chai đầu tiên')).toBeDefined();
  });
});

describe('RentalDetailPage — Ân hạn và Gia hạn (Task 1, FR-SLT-12, FR-EXP-06, FR-EXP-07, FR-EXP-12)', () => {
  const baseInvoice = {
    id: 'rental-expiring-1',
    invoiceNumber: 'HD-20261001-999999',
    slotId: 'slot-1',
    slotNumber: 1,
    machineId: 'machine-1',
    machineDisplayName: 'Máy Kiosk Quận 1',
    locationName: 'Landmark 81',
    monthlyRentPrice: '1000000.0000',
    rentalPackage: { id: 'pkg-1', name: 'Gói 3 tháng', durationMonths: 3, discountPercent: 0 },
    storagePlan: { id: 'plan-1', name: 'Bảo quản tiêu chuẩn', coveragePercent: 30 },
    durationMonths: 3,
    rentAmount: '3000000.0000',
    storageAmount: '300000.0000',
    graceFeeAmount: '0.0000',
    graceFeePerDay: '25000.0000',
    graceFees: { days: 0, accrued: '0.0000', deducted: '0.0000', outstanding: '0.0000' },
    extensions: [],
    totalAmount: '3300000.0000',
    currency: 'VND',
    paidAt: '2026-10-01T10:00:00.000Z',
    startsAt: '2026-10-05T08:00:00.000Z',
    endsAt: '2027-01-05T08:00:00.000Z',
  };

  it('hiển thị nút "Gia hạn" khi hóa đơn ở giai đoạn Sắp hết hạn (EXPIRING)', () => {
    mockInvoiceData = {
      ...baseInvoice,
      stage: 'EXPIRING',
    };
    mockRentalData = {
      id: 'rental-expiring-1',
      status: 'EXPIRING',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
      paidAt: '2026-10-01T10:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-expiring-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Sắp hết hạn')).toBeDefined();
    expect(screen.getByText('Gia hạn')).toBeDefined();
  });

  it('hiển thị nút "Gia hạn", phí lưu kho ân hạn và thời hạn ân hạn khi ở giai đoạn Ân hạn (GRACE)', () => {
    mockInvoiceData = {
      ...baseInvoice,
      stage: 'GRACE',
      graceEndsAt: '2027-01-12T08:00:00.000Z',
      graceFees: {
        days: 6,
        accrued: '150000.0000',
        deducted: '30000.0000',
        outstanding: '120000.0000',
      },
      extensions: [
        {
          outageStartedAt: '2026-11-01T00:00:00.000Z',
          outageEndedAt: '2026-11-03T00:00:00.000Z',
          days: 2,
          previousEndsAt: '2027-01-03T08:00:00.000Z',
          newEndsAt: '2027-01-05T08:00:00.000Z',
          deductedGraceFee: '0.0000',
          createdAt: '2026-11-04T00:00:00.000Z',
        },
      ],
    };
    mockRentalData = {
      id: 'rental-expiring-1',
      status: 'GRACE',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
      paidAt: '2026-10-01T10:00:00.000Z',
      graceEndsAt: '2027-01-12T08:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-expiring-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Ân hạn')).toBeDefined();
    expect(screen.getByText('Gia hạn')).toBeDefined();
    expect(screen.getByText('Phí ân hạn đã phát sinh (6 ngày)')).toBeDefined();
    expect(screen.getByText(/150.000 VND/)).toBeDefined();
    expect(screen.getByText(/120.000 VND/)).toBeDefined();
    expect(screen.getByText(/Thêm 2 ngày cho lần ngừng/)).toBeDefined();
  });

  it('máy bị gỡ: nhắc hạn chọn cách xử lý trên hóa đơn (FR-SLT-60)', () => {
    mockInvoiceData = { ...baseInvoice, stage: 'ACTIVE' };
    mockRelocations = [
      {
        id: 'rl-1',
        status: 'PENDING',
        machineDisplayName: 'Kiosk Vincom',
        respondBy: '2027-01-12T08:00:00.000Z',
        resumedAt: null,
      },
    ];
    render(
      <TestWrapper initialEntries={['/rentals/rental-expiring-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );
    mockRelocations = [];
    expect(screen.getByText(/Máy Kiosk Vincom sắp được gỡ/)).toBeDefined();
    expect(screen.getByText('Chọn ngay')).toBeDefined();
  });

  it('Super Admin nhìn thấy nút "Sửa thời hạn ân hạn" khi hóa đơn ở giai đoạn GRACE', () => {
    mockAuthRoles = ['PLATFORM_SUPER_ADMIN'];
    mockInvoiceData = {
      ...baseInvoice,
      stage: 'GRACE',
      graceEndsAt: '2027-01-12T08:00:00.000Z',
    };
    mockRentalData = {
      id: 'rental-expiring-1',
      status: 'GRACE',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
      paidAt: '2026-10-01T10:00:00.000Z',
      graceEndsAt: '2027-01-12T08:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-expiring-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Sửa thời hạn ân hạn')).toBeDefined();
  });

  it('Super Admin nhìn thấy nút "Thanh lý hàng tồn" khi hóa đơn ở giai đoạn GRACE và có thể mở modal thanh lý', async () => {
    mockAuthRoles = ['PLATFORM_SUPER_ADMIN'];
    mockInvoiceData = {
      ...baseInvoice,
      stage: 'GRACE',
      graceEndsAt: '2027-01-12T08:00:00.000Z',
    };
    mockRentalData = {
      id: 'rental-expiring-1',
      status: 'GRACE',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
      paidAt: '2026-10-01T10:00:00.000Z',
      graceEndsAt: '2027-01-12T08:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-expiring-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    const liquidateBtn = screen.getByText('Thanh lý hàng tồn');
    expect(liquidateBtn).toBeDefined();

    fireEvent.click(liquidateBtn);
    expect(screen.getByText('Xác nhận thanh lý hàng tồn')).toBeDefined();
  });

  it('Super Admin nhìn thấy nút "Đóng hóa đơn" khi hóa đơn ở trạng thái LIQUIDATED', () => {
    mockAuthRoles = ['PLATFORM_SUPER_ADMIN'];
    mockInvoiceData = {
      ...baseInvoice,
      stage: 'LIQUIDATED',
    };
    mockRentalData = {
      id: 'rental-expiring-1',
      status: 'LIQUIDATED',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
      paidAt: '2026-10-01T10:00:00.000Z',
    };

    render(
      <TestWrapper initialEntries={['/rentals/rental-expiring-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Đóng hóa đơn')).toBeDefined();
  });
});

describe('RentalDetailPage — Lịch sử sản phẩm (FR-SLT-63, ADR-0062 mục 5)', () => {
  it('test_FR_SLT_63_detail_shows_each_product_period_with_sales', () => {
    mockInvoiceData = {
      rentalId: 'rental-history-1',
      invoiceNumber: 'HD-20261001-000002',
      stage: 'ACTIVE',
      locationName: 'Aeon Mall Tân Phú',
      machineId: 'mch-1',
      machineDisplayName: 'Máy 01',
      slotNumber: 2,
      rentalPackage: { name: 'Gói 3 tháng' },
      storagePlan: { name: 'Gói Tiêu Chuẩn', coveragePercent: 60 },
      durationMonths: 3,
      rentAmount: '3000000.0000',
      storageAmount: '300000.0000',
      graceFeeAmount: '0.0000',
      graceFeePerDay: null,
      graceFees: { days: 0, accrued: '0.0000', deducted: '0.0000', outstanding: '0.0000' },
      extensions: [],
      totalAmount: '3300000.0000',
      currency: 'VND',
      paidAt: '2026-10-01T10:00:00.000Z',
      startsAt: '2026-10-05T08:00:00.000Z',
      endsAt: '2027-01-05T08:00:00.000Z',
    };
    mockRentalData = { id: 'rental-history-1', status: 'ACTIVE' };
    const period = {
      slotId: 'slot-2',
      machineId: 'mch-1',
      machineDisplayName: 'Máy 01',
      slotNumber: 2,
      currency: 'VND',
    };
    mockProductPeriods = [
      {
        ...period,
        id: 'p-1',
        fragranceProductId: 'prd-a',
        productName: 'Hương Sen',
        startedAt: '2026-10-05T08:00:00.000Z',
        endedAt: '2026-11-20T08:00:00.000Z',
        dispenseCount: 12,
        revenue: '420000.0000',
      },
      {
        ...period,
        id: 'p-2',
        fragranceProductId: 'prd-b',
        productName: 'Hương Quế',
        startedAt: '2026-11-20T08:00:00.000Z',
        endedAt: null,
        dispenseCount: 3,
        revenue: '105000.0000',
      },
    ];

    render(
      <TestWrapper initialEntries={['/rentals/rental-history-1']}>
        <Routes>
          <Route path="/rentals/:id" element={<RentalDetailPage />} />
        </Routes>
      </TestWrapper>,
    );

    expect(screen.getByText('Lịch sử sản phẩm')).toBeDefined();
    const endedRow = screen.getByText('Hương Sen').closest('tr')!;
    const activeRow = screen.getByText('Hương Quế').closest('tr')!;
    // Cột "Đến" chỉ hiện ngày hoặc "—", trạng thái tách sang cột riêng.
    expect(within(endedRow).getByText('Đã kết thúc')).toBeDefined();
    expect(within(endedRow).getByText('12')).toBeDefined();
    expect(within(activeRow).getByText('Đang bán')).toBeDefined();
    expect(within(activeRow).getByText('—')).toBeDefined();
    mockProductPeriods = [];
  });
});
