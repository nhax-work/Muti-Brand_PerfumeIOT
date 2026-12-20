import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clickRowAction } from '@/test-utils';
import { I18nProvider } from '@/shared/i18n';
import MySlotsPage from './MySlotsPage';
import { periodRange } from './period';

const mockNavigate = vi.fn();
/** Máy mà trang hỏi sơ đồ (FR-RPT-12) — ghi lại để kiểm không hỏi máy chỉ có slot chờ nạp. */
const mapRequests: string[][] = [];
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => mockNavigate,
}));

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const rental = (id: string, slotId: string, extra: Record<string, unknown>) => ({
  id,
  slotId,
  machineId: 'm-1',
  brandId: 'b-1',
  status: 'ACTIVE',
  stage: 'ACTIVE',
  startsAt: '2026-09-16T00:00:00Z',
  endsAt: '2027-09-16T00:00:00Z',
  currency: 'VND',
  fragranceProductId: 'p-1',
  pricePerSpray: '35000.0000',
  ...extra,
});

const RENTALS = [
  rental('r-selling', 's-1', {}),
  rental('r-unpriced', 's-2', { pricePerSpray: null }),
  rental('r-ended', 's-3', { status: 'CLOSED', stage: 'ENDED' }),
  // Đã cấu hình nhưng chưa lắp chai: chưa có trên sơ đồ máy, tên sản phẩm tra từ danh mục. Nằm trên
  // máy khác để kiểm trang không hỏi sơ đồ máy chỉ có slot chờ nạp.
  rental('r-awaiting', 's-4', {
    machineId: 'm-2',
    status: 'DRAFT',
    stage: 'AWAITING_STOCK',
    fragranceProductId: 'p-2',
  }),
];

vi.mock('@/routes/rentals/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/routes/rentals/api')>()),
  useBrandProducts: () => ({
    data: {
      items: [
        {
          id: 'p-1',
          name: 'Aurore Matinale',
          sku: 'MA-001',
          defaultPrice: '35000.0000',
          status: 'ACTIVE',
        },
        {
          id: 'p-2',
          name: 'Aurore Soir',
          sku: 'MA-002',
          defaultPrice: '40000.0000',
          status: 'ACTIVE',
        },
      ],
    },
    isLoading: false,
  }),
  useAssignProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/routes/shipments/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/routes/shipments/api')>()),
  useShipmentDeclarations: () => ({ data: { items: [] } }),
  useInventoryBatches: () => ({ data: { items: [] } }),
}));

const machineMaps = [
  {
    data: [
      {
        slotNumber: 1,
        mine: true,
        available: true,
        slotId: 's-1',
        productName: 'Aurore Matinale',
        estimatedRemainingSprays: 412,
      },
      {
        slotNumber: 2,
        mine: true,
        available: false,
        slotId: 's-2',
        productName: 'Aurore Nocturne',
        estimatedRemainingSprays: 90,
        lowStock: true,
      },
      { slotNumber: 3, mine: false, available: false },
    ],
  },
];

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    useMyRentals: () => ({
      data: { items: RENTALS, meta: { page: 1, pageSize: 100, total: 4 } },
      isLoading: false,
      refetch: vi.fn(),
    }),
    useInvoices: (ids: string[]) =>
      ids.map((id, i) => ({
        data: {
          rentalId: id,
          slotNumber: i + 1,
          machineDisplayName: 'Máy Vincom #1',
          locationName: 'Vincom Đồng Khởi',
        },
      })),
    useMachineMaps: (ids: string[]) => {
      mapRequests.push([...ids]);
      return machineMaps;
    },
    useBrandSlotReport: () => ({
      data: [
        {
          slotRentalId: 'r-selling',
          slotId: 's-1',
          machineId: 'm-1',
          orderCount: 12,
          revenue: '420000.0000',
        },
        {
          slotRentalId: 'r-unpriced',
          slotId: 's-2',
          machineId: 'm-1',
          orderCount: 0,
          revenue: '0.0000',
        },
      ],
      isLoading: false,
      refetch: vi.fn(),
    }),
  };
});

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
  mockNavigate.mockReset();
});

function renderPage(initialEntry = '/my-slots') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <MySlotsPage />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('MySlotsPage — Slot của tôi', () => {
  it('chỉ liệt kê slot đang giữ, ghép số slot, trạng thái bán, lượt còn lại và doanh thu', () => {
    renderPage();
    const sellingRow = screen.getByText(/^Slot #1 · /).closest('tr')!;
    expect(within(sellingRow).getByText('Aurore Matinale')).toBeTruthy();
    expect(within(sellingRow).getByText('Đang bán')).toBeTruthy();
    expect(within(sellingRow).getByText('412')).toBeTruthy();
    // Cột "Đã bán trong kỳ": một đơn là một lượt xịt.
    const soldCell = within(sellingRow).getByText('12').closest('.two-line')!;
    expect(soldCell.textContent).toBe('12lượt xịt');
    expect(within(sellingRow).getByText(/420\.000 VND/)).toBeTruthy();

    // Slot chưa đặt giá: chưa nhận đơn (FR-SLT-29) — hiện "Chưa cấu hình", không phải "Tạm ngưng".
    const unpricedRow = screen.getByText(/^Slot #2 · /).closest('tr')!;
    expect(within(unpricedRow).getByText('Chưa cấu hình')).toBeTruthy();

    // Hóa đơn đã kết thúc không thuộc "slot của tôi".
    expect(screen.queryByText(/^Slot #4/)).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(4); // tiêu đề + 3 slot
  });

  it('slot chờ nạp hàng đã cấu hình: tên sản phẩm lấy từ danh mục, nhãn Chờ nạp hàng chỉ hiện một lần', () => {
    renderPage();
    const row = screen.getByText(/^Slot #3 · /).closest('tr')!;
    expect(within(row).getByText('Aurore Soir')).toBeTruthy();
    expect(within(row).getAllByText('Chờ nạp hàng')).toHaveLength(1);
  });

  it('chỉ hỏi sơ đồ máy có slot đã lắp chai — máy chỉ có slot chờ nạp trả 403 cho thương hiệu', () => {
    mapRequests.length = 0;
    renderPage();
    expect(mapRequests.at(-1)).toEqual(['m-1']);
  });

  it('nút Cấu hình mở modal cấu hình ngay tại trang, không rời Slot của tôi', async () => {
    renderPage();
    // Slot sắp hết: nút hiện sẵn là "Yêu cầu bổ sung", Cấu hình nằm trong ⋮.
    await clickRowAction(/^Slot #2 · /, 'Cấu hình');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Cấu hình slot')).toBeTruthy();
    expect(within(dialog).getByText('Máy Vincom #1 · Slot #2')).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('quay về từ trang tạo sản phẩm (?configure=&product=) thì modal mở lại với sản phẩm mới chọn sẵn', async () => {
    renderPage('/my-slots?configure=r-unpriced&product=p-2');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Máy Vincom #1 · Slot #2')).toBeTruthy();
    expect(within(dialog).getByText('Aurore Soir')).toBeTruthy();
    expect(await within(dialog).findByText('Giá mỗi lượt xịt: 40.000 VND')).toBeTruthy();
  });

  it('nút Hóa đơn vẫn dẫn tới trang hóa đơn của slot', async () => {
    renderPage();
    await clickRowAction(/^Slot #2 · /, 'Hóa đơn');
    expect(mockNavigate).toHaveBeenCalledWith('/rentals/r-unpriced');
  });
});

describe('periodRange', () => {
  const now = new Date(2026, 9, 16, 14, 30); // 16/10/2026 theo giờ máy chạy test

  it('tháng này: từ đầu tháng tới đầu tháng sau', () => {
    expect(periodRange('thisMonth', now)).toEqual({
      from: new Date(2026, 9, 1).toISOString(),
      to: new Date(2026, 10, 1).toISOString(),
    });
  });

  it('tháng trước và toàn bộ', () => {
    expect(periodRange('lastMonth', now)).toEqual({
      from: new Date(2026, 8, 1).toISOString(),
      to: new Date(2026, 9, 1).toISOString(),
    });
    expect(periodRange('all', now)).toEqual({});
  });
});

describe('MySlotsPage — gợi ý yêu cầu bổ sung (FR-RFQ-03)', () => {
  it('test_FR_RFQ_03_suggest_refill_on_low_stock — slot máy chủ gắn lowStock hiện nhãn và nút, mở yêu cầu điền sẵn hóa đơn', () => {
    renderPage();
    expect(screen.getAllByText('Sắp hết')).toHaveLength(1);
    const buttons = screen.getAllByText('Yêu cầu bổ sung');
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    expect(mockNavigate).toHaveBeenCalledWith('/refill-requests?rentalId=r-unpriced');
  });
});
