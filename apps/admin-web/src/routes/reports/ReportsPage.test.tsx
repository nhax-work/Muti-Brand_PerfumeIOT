import { cleanup, fireEvent, screen } from '@testing-library/react';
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

const mockSales = vi.fn();
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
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

describe('ReportsPage (FR-RPT-06, FR-SLT-47)', () => {
  it('xếp hạng theo thứ tự máy chủ trả, kèm tỷ lệ chọn', () => {
    renderScreen(<ReportsPage />);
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
    expect(screen.getByText('Aurore No.5')).toBeTruthy();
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
