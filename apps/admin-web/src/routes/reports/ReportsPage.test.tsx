import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import ReportsPage from './ReportsPage';

const SUPER_ADMIN = {
  id: 'sa',
  brandId: null as string | null,
  roles: ['PLATFORM_SUPER_ADMIN'],
  permissions: ['report.brand', 'revenue.manage', 'report.platform'],
};
let mockUser = SUPER_ADMIN;
vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: mockUser }),
}));
vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('@/routes/rentals/api', async () => ({
  ...(await vi.importActual<typeof import('@/routes/rentals/api')>('@/routes/rentals/api')),
  useSlotProductPeriods: () => ({ isLoading: false, data: [] }),
}));

const BRAND_A = {
  brandId: 'b-1',
  brandName: 'Maison Aurore',
  rentedSlotCount: 2,
  machines: [{ machineId: 'm-1', displayName: 'Kiosk Crescent' }],
  nextExpiry: {
    slotRentalId: 'r-1',
    invoiceNumber: 'HD-0001',
    endsAt: '2027-01-15T00:00:00Z',
  },
  overdueRentalCount: 1,
  outstandingGraceFee: '40000.0000',
  lowStockSlotCount: 1,
  orderCount: 12,
  revenue: '420000.0000',
};
const BRAND_B = {
  ...BRAND_A,
  brandId: 'b-2',
  brandName: 'Hương Việt',
  rentedSlotCount: 0,
  machines: [],
  nextExpiry: null,
  overdueRentalCount: 0,
  outstandingGraceFee: '0.0000',
  lowStockSlotCount: 0,
  orderCount: 0,
  revenue: '0.0000',
};
const mockOverviewSlots = vi.fn();

const mockSales = vi.fn();
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useBrandOverview: () => ({
    isLoading: false,
    data: mockUser.brandId === null ? [BRAND_A, BRAND_B] : [BRAND_A],
  }),
  useBrandOverviewSlots: (brandId: string, _period: unknown, enabled = true) => {
    if (enabled) mockOverviewSlots(brandId);
    return {
      isLoading: false,
      data: [
        {
          slotRentalId: 'r-1',
          invoiceNumber: 'HD-0001',
          stage: 'GRACE',
          machineId: 'm-1',
          machineDisplayName: 'Kiosk Crescent',
          locationName: 'Crescent Mall',
          slotId: 's-1',
          slotNumber: 3,
          fragranceProductId: 'p-1',
          productName: 'Aurore No.5',
          startsAt: '2026-10-15T00:00:00Z',
          endsAt: '2027-01-15T00:00:00Z',
          paidAt: '2026-10-14T03:00:00Z',
          remainingMl: 4.5,
          remainingSprays: 37,
          lowStock: true,
          orderCount: 12,
          revenue: '420000.0000',
          outstandingGraceFee: '40000.0000',
        },
      ],
    };
  },
  useProductRanking: () => ({
    isLoading: false,
    data: [
      {
        fragranceProductId: 'p-1',
        productName: 'Aurore No.5',
        selectionCount: 5,
        impressionCount: 20,
        orderCount: 3,
      },
      {
        fragranceProductId: 'p-2',
        productName: 'Hương Sen',
        selectionCount: 2,
        impressionCount: 0,
      },
    ],
  }),
  useRentalSales: (filter: unknown) => {
    mockSales(filter);
    return {
      isLoading: false,
      data: {
        from: '2026-10-01T00:00:00Z',
        to: '2026-11-01T00:00:00Z',
        currency: 'VND',
        groupBy: 'PACKAGE',
        totals: {
          invoiceCount: 3,
          rentAmount: '17100000.0000',
          storageAmount: '3600000.0000',
          graceFeeAmount: '0.0000',
          totalAmount: '20700000.0000',
        },
        items: [
          {
            key: 'pkg-3',
            label: 'Gói 3 tháng',
            invoiceCount: 3,
            rentAmount: '17100000.0000',
            storageAmount: '3600000.0000',
            graceFeeAmount: '0.0000',
            totalAmount: '20700000.0000',
          },
        ],
      },
    };
  },
  useMachineUptime: () => ({
    isLoading: false,
    data: {
      from: '2026-11-01T00:00:00Z',
      to: '2026-12-01T00:00:00Z',
      items: [
        {
          machineId: 'm-1',
          displayName: 'Kiosk Crescent',
          serialNumber: 'M001',
          locationId: 'l-1',
          locationName: 'Crescent Mall',
          decommissionedAt: null,
          periodMinutes: 480,
          sellableMinutes: 300,
          offlineMinutes: 60,
          maintenanceMinutes: 60,
          disabledMinutes: 60,
          availabilityPercent: 62.5,
          alertCounts: { INFO: 0, WARNING: 1, HIGH: 0, CRITICAL: 2 },
          ticketCount: 1,
        },
      ],
    },
  }),
  useMachineOptions: () => ({ data: { items: [] } }),
  useLocationOptions: () => ({ data: { items: [] } }),
}));

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockUser = SUPER_ADMIN;
});

function openRanking() {
  fireEvent.click(screen.getByText('Xếp hạng sản phẩm'));
}

describe('ReportsPage (FR-RPT-16)', () => {
  it('test_FR_RPT_16_platform_overview_lists_brands_and_opens_slots', () => {
    renderScreen(<ReportsPage />);
    expect(screen.getByText('Maison Aurore')).toBeTruthy();
    expect(screen.getByText('Hương Việt')).toBeTruthy();
    expect(screen.getByText('HD-0001')).toBeTruthy();
    expect(screen.getAllByText(/420\.000/).length).toBeGreaterThan(0);
    // Tài khoản nền tảng: dòng thương hiệu đóng sẵn, chưa gọi danh sách slot.
    expect(mockOverviewSlots).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: /expand row|mở rộng/i })[0]!);
    expect(mockOverviewSlots).toHaveBeenCalledWith('b-1');
    const slotRow = screen.getByText('#3').closest('tr')!;
    expect(within(slotRow).getByText('Kiosk Crescent')).toBeTruthy();
    expect(within(slotRow).getByText('4,5 ml · 37 lượt')).toBeTruthy();
  });

  it('test_FR_RPT_16_brand_admin_sees_own_brand_opened', () => {
    mockUser = { id: 'ba', brandId: 'b-1', roles: ['BRAND_ADMIN'], permissions: ['report.brand'] };
    renderScreen(<ReportsPage />);
    expect(screen.queryByText('Hương Việt')).toBeNull();
    // ADR-0065 mục 6: không có bảng "mỗi thương hiệu một dòng"; số liệu tổng lên đầu trang.
    expect(screen.queryByText('Thương hiệu')).toBeNull();
    const metrics = within(document.querySelector<HTMLElement>('.dash-metrics')!);
    expect(metrics.getByText('420.000 VND')).toBeTruthy();
    expect(metrics.getByText('12 đơn')).toBeTruthy();
    expect(metrics.getByText('HD-0001')).toBeTruthy();
    // Việc cần xử lý thành cảnh báo.
    expect(screen.getByText(/1 hóa đơn đã hết hạn và đang trong ân hạn/)).toBeTruthy();
    expect(screen.getByText(/Phí lưu kho còn nợ 40\.000 VND/)).toBeTruthy();
    expect(screen.getByText(/1 slot sắp hết hàng/)).toBeTruthy();
    // Bảng từng slot có sẵn, không cần mở dòng thương hiệu.
    expect(mockOverviewSlots).toHaveBeenCalledWith('b-1');
    const slotRow = screen.getByText('#3').closest('tr')!;
    expect(within(slotRow).getByText('Kiosk Crescent')).toBeTruthy();
    expect(within(slotRow).getByText('Aurore No.5')).toBeTruthy();
    expect(within(slotRow).getByText('4,5 ml · 37 lượt')).toBeTruthy();
    expect(within(slotRow).getByText('Nợ phí lưu kho 40.000 VND')).toBeTruthy();
  });
});

describe('ReportsPage (FR-RPT-06, FR-SLT-47)', () => {
  it('xếp hạng theo thứ tự máy chủ trả, kèm tỷ lệ chọn', () => {
    renderScreen(<ReportsPage />);
    openRanking();
    const rows = screen.getAllByRole('row');
    expect(rows[1]!.textContent).toContain('Aurore No.5');
    expect(rows[1]!.textContent).toContain('25%');
    expect(rows[2]!.textContent).toContain('Hương Sen');
  });

  it('Super Admin: tab doanh thu bán gói tách phí thuê, bảo quản, đổi cách nhóm', () => {
    renderScreen(<ReportsPage />);
    fireEvent.click(screen.getByText('Doanh thu bán gói'));
    expect(screen.getByText('Gói 3 tháng')).toBeTruthy();
    expect(screen.getAllByText(/20\.700\.000/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/17\.100\.000/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('Máy').at(-1)!);
    expect(mockSales).toHaveBeenLastCalledWith(expect.objectContaining({ groupBy: 'MACHINE' }));
  });

  it('Brand Admin: không có tab doanh thu bán gói', () => {
    mockUser = { id: 'ba', brandId: 'b-1', roles: ['BRAND_ADMIN'], permissions: ['report.brand'] };
    renderScreen(<ReportsPage />);
    openRanking();
    expect(screen.getByText('Hương Sen')).toBeTruthy();
    expect(screen.queryByText('Doanh thu bán gói')).toBeNull();
  });
});

describe('ReportsPage (FR-RPT-13, FR-RPT-14)', () => {
  it('test_FR_RPT_13_uptime_tab — thời gian chạy theo máy hiện tỷ lệ sẵn sàng, thời lượng và cảnh báo', () => {
    renderScreen(<ReportsPage />);
    fireEvent.click(screen.getByText('Thời gian chạy theo máy'));
    expect(screen.getByText('Kiosk Crescent')).toBeTruthy();
    expect(screen.getByText('62.5%')).toBeTruthy();
    expect(screen.getByText('5 giờ 0 phút')).toBeTruthy();
    expect(screen.getByText('Nghiêm trọng 2')).toBeTruthy();
  });

  it('test_FR_RPT_13_uptime_tab_hidden_for_brand — Brand Admin không có tab', () => {
    mockUser = { id: 'ba', brandId: 'b-1', roles: ['BRAND_ADMIN'], permissions: ['report.brand'] };
    renderScreen(<ReportsPage />);
    expect(screen.queryByText('Thời gian chạy theo máy')).toBeNull();
  });

  it('test_FR_RPT_14_export_current_rows — xuất CSV đúng các dòng đang hiện, có BOM', async () => {
    const blobs: Blob[] = [];
    const createUrl = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:csv';
    });
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
    renderScreen(<ReportsPage />);
    openRanking();
    fireEvent.click(screen.getAllByText('Xuất CSV')[0]!.closest('button')!);
    expect(createUrl).toHaveBeenCalledTimes(1);
    // Blob của jsdom: đọc byte bằng FileReader; giải mã giữ BOM để kiểm.
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blobs[0]!);
    });
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe('Sản phẩm,Lượt chọn,Lượt xem,Tỷ lệ chọn,Số đơn');
    expect(lines[1]).toBe('Aurore No.5,5,20,25,3');
    expect(lines[2]).toBe('Hương Sen,2,0,,0');
  });
});
