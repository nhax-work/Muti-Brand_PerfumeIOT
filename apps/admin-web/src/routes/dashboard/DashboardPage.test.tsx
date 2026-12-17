import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import DashboardPage from './DashboardPage';
import type { PlatformDashboard, TimeSeriesPoint } from './api';

const mockDashboard: PlatformDashboard = {
  machinesByConnectionStatus: {
    ONLINE: 9,
    OFFLINE: 1,
  },
  machinesByOperatingMode: {
    NORMAL: 9,
    MAINTENANCE: 1,
  },
  orders: {
    total: 1200,
    byStatus: {
      PAID: 1180,
      DISPENSED: 1100,
      FORFEITED: 50,
      FAILED: 30,
    },
    revenue: '50000000',
    currency: 'VND',
  },
  dispense: {
    successCount: 1100,
    failureCount: 30,
    unknownCount: 0,
    successRate: 0.973,
  },
  openAlerts: 3,
  openTickets: 3,
  machineBreakdown: [
    {
      machineId: 'm-1',
      serialNumber: 'SN-001',
      displayName: 'Kiosk Vincom',
      locationName: 'Tầng 1 TTTM Vincom',
      connectionStatus: 'ONLINE',
      operatingMode: 'NORMAL',
      totalPaidOrders: 500,
      successCount: 480,
      forfeitedCount: 15,
      failureCount: 5,
      successRate: 0.99,
      forfeitedRate: 0.03,
      failureRate: 0.01,
      forfeitedAlert: false,
    },
    {
      machineId: 'm-2',
      serialNumber: 'SN-002',
      displayName: 'Kiosk Crescent',
      locationName: 'Sảnh Crescent Mall',
      connectionStatus: 'ONLINE',
      operatingMode: 'NORMAL',
      totalPaidOrders: 100,
      successCount: 80,
      forfeitedCount: 18,
      failureCount: 2,
      successRate: 0.975,
      forfeitedRate: 0.18,
      failureRate: 0.025,
      forfeitedAlert: true,
    },
  ],
};

const mockTimeseries: TimeSeriesPoint[] = [
  {
    bucket: '2026-10-25',
    orderCount: 120,
    revenue: '5000000',
  },
  {
    bucket: '2026-10-26',
    orderCount: 95,
    revenue: '4200000',
  },
];

const SUPER_ADMIN = {
  id: 'admin-1',
  fullName: 'Super Admin Test',
  roles: ['PLATFORM_SUPER_ADMIN'],
  permissions: ['report.platform', 'report.brand', 'maintenance.handle', 'inventory.manage'],
};
let mockUser: Record<string, unknown> = SUPER_ADMIN;
let mockHasSlot: boolean | undefined = true;
const VERIFIED_BRAND = {
  id: 'b-1',
  name: 'Brand Test',
  taxCode: '0123456789',
  businessLicenseNumber: 'GP-1',
  payoutAccountMasked: { bankCode: 'VCB', maskedAccountNumber: '****9999', accountHolder: 'CTY' },
  legalVerifiedAt: '2026-11-01T00:00:00Z',
};
let mockBrand: Record<string, unknown> | undefined = VERIFIED_BRAND;

vi.mock('@/shared/auth', () => ({
  useAuth: () => ({ user: mockUser }),
}));

vi.mock('@/routes/shipments/InventoryReportTab', () => ({
  InventoryReportTab: () => <div>inventory-report-tab</div>,
}));

let mockSalesStops: { machineId: string; machineName: string }[] = [];
vi.mock('@/app/layouts/status-api', () => ({
  useMachineSalesStops: (enabled: boolean) => ({
    data: enabled ? { items: mockSalesStops } : undefined,
  }),
}));

let mockReviewTotal = 0;
vi.mock('@/routes/orders/api', () => ({
  useManualReviewOrders: (_page: number, enabled: boolean) => ({
    data: enabled ? { items: [], meta: { total: mockReviewTotal } } : undefined,
  }),
}));

let mockWaitingComplaints = 0;
vi.mock('@/routes/brand-complaints/api', () => ({
  useBrandComplaints: (_search: unknown, enabled: boolean) => ({
    data: enabled
      ? { items: [], meta: { page: 1, pageSize: 1, total: mockWaitingComplaints } }
      : undefined,
  }),
}));

vi.mock('@/routes/brand-profile/api', () => ({
  useMyBrand: (enabled: boolean) => ({ data: enabled ? mockBrand : undefined }),
}));

vi.mock('./api', () => ({
  usePlatformDashboard: () => ({
    data: mockDashboard,
    isLoading: false,
    refetch: vi.fn(),
  }),
  useOrdersTimeseries: () => ({
    data: mockTimeseries,
    isLoading: false,
    refetch: vi.fn(),
  }),
  useBrandHasSlot: (enabled: boolean) => ({
    hasSlot: enabled ? mockHasSlot : undefined,
    isLoading: false,
  }),
}));

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  mockUser = SUPER_ADMIN;
  mockHasSlot = true;
  mockBrand = VERIFIED_BRAND;
  mockWaitingComplaints = 0;
  mockSalesStops = [];
  mockReviewTotal = 0;
});

const BRAND_ADMIN = {
  id: 'brand-1',
  fullName: 'Brand Test',
  roles: ['BRAND_ADMIN'],
  permissions: ['report.brand'],
};

describe('DashboardPage (FR-RPT-01, 02, 04, ADR-0015)', () => {
  it('hiển thị đầy đủ KPI, tỉ lệ xịt và cảnh báo bảo trì', () => {
    renderScreen(<DashboardPage />);

    expect(screen.getByText('Tổng quan nền tảng')).toBeTruthy();
    expect(screen.getByText('1.200')).toBeTruthy();
    expect(screen.getByText('Kiosk Vincom')).toBeTruthy();
    expect(screen.getByText('Kiosk Crescent')).toBeTruthy();
    expect(screen.getByText('Bỏ lượt trên 10%')).toBeTruthy(); // Cảnh báo forfeited rate > 10%
  });

  it('vẽ biểu đồ theo thời gian, đơn theo trạng thái và kết quả xịt theo máy', () => {
    const { container } = renderScreen(<DashboardPage />);

    expect(
      container.querySelector('svg[aria-label^="Doanh thu và số đơn theo thời gian"]'),
    ).toBeTruthy();
    fireEvent.click(screen.getByText('Đơn theo trạng thái'));
    expect(container.querySelector('ul[aria-label="Đơn theo trạng thái"]')).toBeTruthy();
    // Nhãn trạng thái tiếng Việt, không lộ mã PAID/FORFEITED.
    expect(screen.getByText('Đã thanh toán')).toBeTruthy();
    expect(screen.queryByText('FORFEITED')).toBeNull();
    // Đoạn thanh có tên, số lượng và tỷ lệ cho trình đọc màn hình (ADR-0015: bỏ lượt tách khỏi lỗi).
    expect(container.querySelector('[aria-label="Khách bỏ lượt: 18 (18,0%)"]')).toBeTruthy();
    expect(screen.getByText('99,0%')).toBeTruthy();
  });

  it('chuyển sang dạng bảng để đọc từng con số theo thời gian', () => {
    renderScreen(<DashboardPage />);

    fireEvent.click(screen.getAllByLabelText('Bảng')[0]!);
    expect(screen.getByText('25/10/2026')).toBeTruthy();
    expect(screen.getByText('26/10/2026')).toBeTruthy();
    expect(screen.getByText('120')).toBeTruthy();
  });

  it('test_FR_RPT_01_dashboard_revenue_formats_money_string', () => {
    renderScreen(<DashboardPage />);

    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('test_FR_RPT_07_inventory_staff_dashboard_shows_inventory_report', () => {
    mockUser = {
      id: 'inv-1',
      fullName: 'Inventory Test',
      roles: ['INVENTORY_STAFF'],
      permissions: ['inventory.manage', 'machine.view'],
    };
    renderScreen(<DashboardPage />);

    expect(screen.getByText('Tổng quan tồn kho')).toBeTruthy();
    expect(screen.getByText('inventory-report-tab')).toBeTruthy();
    expect(screen.queryByText('Tổng quan thương hiệu')).toBeNull();
    expect(screen.queryByText('Tổng quan nền tảng')).toBeNull();
  });

  it('test_FR_RPT_02_brand_admin_dashboard_shows_timeseries_only', () => {
    mockUser = {
      id: 'brand-1',
      fullName: 'Brand Test',
      roles: ['BRAND_ADMIN'],
      permissions: ['report.brand'],
    };
    renderScreen(<DashboardPage />);

    expect(screen.getByText('Tổng quan thương hiệu')).toBeTruthy();
    expect(screen.getByText('Doanh thu và đơn hàng của thương hiệu')).toBeTruthy();
    expect(screen.queryByText('Đơn theo trạng thái')).toBeNull();
    expect(screen.queryByText('Kiosk Vincom')).toBeNull();
  });

  it('test_FR_SLT_19_brand_without_slot_sees_rent_now_button', () => {
    mockUser = BRAND_ADMIN;
    mockHasSlot = false;
    renderScreen(<DashboardPage />);

    expect(screen.getByText('Thương hiệu chưa thuê slot nào')).toBeTruthy();
    const rentNow = screen.getByRole('link', { name: /Thuê slot ngay/ });
    expect(rentNow.getAttribute('href')).toBe('/rentals/available');
  });

  it('test_FR_SLT_19_brand_with_slot_hides_rent_now_button', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<DashboardPage />);

    expect(screen.queryByText('Thuê slot ngay')).toBeNull();
  });

  it('test_FR_SLT_19_platform_user_never_sees_rent_now_button', () => {
    mockHasSlot = false;
    renderScreen(<DashboardPage />);

    expect(screen.queryByText('Thuê slot ngay')).toBeNull();
  });
});

describe('DashboardPage — nhắc xác minh pháp nhân (FR-BND-09, FR-BND-10)', () => {
  it('test_FR_BND_09_dashboard_prompts_brand_to_declare_legal_profile', () => {
    mockUser = BRAND_ADMIN;
    mockBrand = {
      ...VERIFIED_BRAND,
      taxCode: null,
      payoutAccountMasked: null,
      legalVerifiedAt: null,
    };
    renderScreen(<DashboardPage />);

    expect(screen.getByText('Cần xác minh pháp nhân để nhận doanh thu')).toBeTruthy();
    const declare = screen.getByRole('link', { name: /Khai báo ngay/ });
    expect(declare.getAttribute('href')).toBe('/brand-profile#legal-profile');
  });

  it('test_FR_BND_10_dashboard_shows_pending_without_action_when_declared', () => {
    mockUser = BRAND_ADMIN;
    mockBrand = { ...VERIFIED_BRAND, legalVerifiedAt: null };
    renderScreen(<DashboardPage />);

    expect(screen.getByText('Hồ sơ pháp nhân đang chờ xác minh')).toBeTruthy();
    expect(screen.queryByText('Khai báo ngay')).toBeNull();
  });

  it('test_FR_BND_10_dashboard_hides_legal_notice_when_verified', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<DashboardPage />);

    expect(screen.queryByText('Cần xác minh pháp nhân để nhận doanh thu')).toBeNull();
    expect(screen.queryByText('Hồ sơ pháp nhân đang chờ xác minh')).toBeNull();
  });
});

describe('DashboardPage — khiếu nại chờ trả lời (FR-BND-14, ADR-0039)', () => {
  it('test_FR_BND_14_super_admin_sees_waiting_complaints_with_link', () => {
    mockWaitingComplaints = 3;
    renderScreen(<DashboardPage />);

    expect(
      screen.getByText('Có 3 phiếu khiếu nại của thương hiệu đang chờ nền tảng trả lời.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /Khiếu nại chờ trả lời/ }).getAttribute('href')).toBe(
      '/brand-complaints',
    );
  });

  it('test_FR_BND_14_no_notice_when_nothing_waiting_or_for_brand_admin', () => {
    renderScreen(<DashboardPage />);
    expect(screen.queryByText('Khiếu nại chờ trả lời')).toBeNull();
    cleanup();

    mockUser = BRAND_ADMIN;
    mockWaitingComplaints = 5;
    renderScreen(<DashboardPage />);
    expect(screen.queryByText('Khiếu nại chờ trả lời')).toBeNull();
  });
});

describe('DashboardPage — việc cần xử lý', () => {
  it('gom máy dừng bán, đơn cần kiểm tra, cảnh báo và phiếu bảo trì, mỗi dòng dẫn tới nơi xử lý', () => {
    mockSalesStops = [{ machineId: 'm-1', machineName: 'Kiosk Vincom' }];
    mockReviewTotal = 7;
    renderScreen(<DashboardPage />);

    expect(screen.getByText('14 việc')).toBeTruthy();
    expect(screen.getByText('Kiosk Vincom đang không nhận đơn mới')).toBeTruthy();
    const href = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href(/Máy dừng bán/)).toBe('/machines/m-1');
    expect(href(/Đơn cần kiểm tra thủ công/)).toBe('/orders?tab=review');
    expect(href(/Cảnh báo đang mở/)).toBe('/alerts');
    expect(href(/Phiếu bảo trì đang mở/)).toBe('/maintenance-tickets');
  });

  it('thương hiệu không thấy danh sách việc của nền tảng', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<DashboardPage />);
    expect(screen.queryByText('Cần xử lý')).toBeNull();
  });
});
