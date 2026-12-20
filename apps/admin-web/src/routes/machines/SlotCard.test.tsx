import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/shared/i18n';
import type { Brand, MachineSlot, SlotRental } from './api';
import { SlotCard } from './components/SlotCard';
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
  cleanup();
});

function TestWrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>{children}</I18nProvider>
    </QueryClientProvider>
  );
}

/** Thao tác ngoài "Cấu hình slot" nằm trong nút ⋮. */
async function menuItem(label: string): Promise<HTMLElement> {
  if (document.querySelector('[aria-expanded="true"], .ant-dropdown-open') === null) {
    fireEvent.click(screen.getByRole('button', { name: 'Thao tác khác' }));
  }
  return (await screen.findByText(label)).closest('[role="menuitem"]') as HTMLElement;
}

describe('SlotCard Component', () => {
  const mockSlot: MachineSlot = {
    id: 's-1',
    machineId: 'm-1',
    slotNumber: 1,
    status: 'AVAILABLE',
    calibratedDosageMl: 0.12,
    lowStockThresholdMl: 5.0,
    estimatedRemainingMl: 45.0,
    estimatedRemainingSprays: 375,
    activeBottleId: 'bottle-001',
    currentRentalId: 'rental-1',
  };

  const mockBrand: Brand = {
    id: 'brand-1',
    code: 'MAISON_AURORE',
    name: 'Maison Aurore',
    logoUrl: 'https://example.com/logo.png',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00Z',
  };

  const mockRental: SlotRental = {
    id: 'rental-1',
    slotId: 's-1',
    machineId: 'm-1',
    brandId: 'brand-1',
    status: 'ACTIVE',
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: '2026-12-31T23:59:59Z',
    pricePerSpray: '35000',
    currency: 'VND',
    revenueSharePercent: 10,
  };

  it('thẻ slot hiện số hóa đơn, ngày bắt đầu, ngày kết thúc và số ngày còn lại (ADR-0062 mục 7)', () => {
    // ADR-0062 mục 7: thẻ slot hiện hợp đồng đang giữ slot — số hóa đơn, ngày bắt đầu, ngày kết thúc,
    // số ngày còn lại.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T23:59:59Z'));
    render(
      <TestWrapper>
        <SlotCard
          slot={mockSlot}
          rental={{ ...mockRental, stage: 'EXPIRING', invoiceNumber: 'HD-20260101-000007' }}
          brand={mockBrand}
        />
      </TestWrapper>,
    );

    expect(screen.getByText('HD-20260101-000007')).toBeDefined();
    expect(
      screen.getByText(
        `${formatDate('2026-01-01T00:00:00Z')} – ${formatDate('2026-12-31T23:59:59Z')}`,
      ),
    ).toBeDefined();
    expect(screen.getByText('Còn 10 ngày')).toBeDefined();
    vi.useRealTimers();
  });

  it('hiển thị đầy đủ số slot và thông tin thương hiệu đang thuê', () => {
    const onOpenConfig = vi.fn();

    render(
      <TestWrapper>
        <SlotCard
          slot={mockSlot}
          rental={mockRental}
          brand={mockBrand}
          onOpenConfig={onOpenConfig}
        />
      </TestWrapper>,
    );

    // Kiểm tra số slot
    expect(screen.getByText('Slot 1')).toBeDefined();
    // Kiểm tra tên thương hiệu
    expect(screen.getByText('Thương hiệu: Maison Aurore')).toBeDefined();
    // Mã kỹ thuật của thương hiệu không hiện cho người dùng
    expect(screen.queryByText('MAISON_AURORE')).toBeNull();
    // Kiểm tra dung tích còn lại
    expect(screen.getByText(/45 ml/)).toBeDefined();
    expect(screen.getByText(/375 lượt/)).toBeDefined();
    // Kiểm tra định lượng và ngưỡng cảnh báo
    expect(screen.getByText('0,12 ml')).toBeDefined();
    expect(screen.getByText('5 ml')).toBeDefined();
  });

  it('hiển thị nhãn slot trống khi chưa có thương hiệu nào thuê và không báo sắp hết nước hoa', () => {
    const vacantSlot: MachineSlot = {
      ...mockSlot,
      currentRentalId: null,
      activeBottleId: null,
      estimatedRemainingMl: 0,
      estimatedRemainingSprays: 0,
    };

    render(
      <TestWrapper>
        <SlotCard slot={vacantSlot} rental={undefined} brand={undefined} onOpenConfig={vi.fn()} />
      </TestWrapper>,
    );

    expect(screen.getByText(/Slot trống/)).toBeDefined();
    expect(screen.getByText(/Chưa có thương hiệu thuê/)).toBeDefined();
    expect(screen.queryByText(/Sắp hết nước hoa/)).toBeNull();
  });

  it('gọi onOpenConfig khi nhấp vào nút Cấu hình slot', () => {
    const onOpenConfig = vi.fn();

    render(
      <TestWrapper>
        <SlotCard
          slot={mockSlot}
          rental={mockRental}
          brand={mockBrand}
          onOpenConfig={onOpenConfig}
        />
      </TestWrapper>,
    );

    const configButton = screen.getByText('Cấu hình slot');
    fireEvent.click(configButton);

    expect(onOpenConfig).toHaveBeenCalledWith(mockSlot);
  });

  it('hiển thị nút Tắt slot khi slot đang khả dụng (AVAILABLE)', async () => {
    render(
      <TestWrapper>
        <SlotCard slot={mockSlot} rental={mockRental} brand={mockBrand} onOpenConfig={vi.fn()} />
      </TestWrapper>,
    );

    expect(await menuItem('Tắt slot')).toBeTruthy();
  });

  it('hiển thị nút Bật slot khi slot đang tạm ngưng (UNAVAILABLE)', async () => {
    const unavailableSlot: MachineSlot = {
      ...mockSlot,
      status: 'UNAVAILABLE',
    };

    render(
      <TestWrapper>
        <SlotCard
          slot={unavailableSlot}
          rental={mockRental}
          brand={mockBrand}
          onOpenConfig={vi.fn()}
        />
      </TestWrapper>,
    );

    expect(await menuItem('Bật slot')).toBeTruthy();
    expect(screen.getByText(/tạm ngưng/i)).toBeDefined();
  });

  it('hiển thị tên loại nước hoa và mã SKU thay vì chỉ hiển thị UUID của chai', () => {
    const mockProduct = {
      id: 'prod-001',
      name: 'Aurore Matinale',
      sku: 'MA-001',
    };

    render(
      <TestWrapper>
        <SlotCard
          slot={mockSlot}
          rental={mockRental}
          brand={mockBrand}
          product={mockProduct}
          onOpenConfig={vi.fn()}
        />
      </TestWrapper>,
    );

    // Kiểm tra tên loại nước hoa và mã SKU được hiển thị
    expect(screen.getByText('Sản phẩm: Aurore Matinale')).toBeDefined();
    expect(screen.getByText('MA-001')).toBeDefined();
    expect(screen.queryByText(/bottle-001/)).toBeNull();
  });
  it('hình chai tính mức còn lại theo dung tích chai thật, không biết dung tích thì không vẽ', () => {
    const card = (fullBottleMl: number | null) => (
      <TestWrapper>
        <SlotCard
          slot={mockSlot}
          rental={mockRental}
          brand={mockBrand}
          product={{ name: 'Aurore Matinale', fullBottleMl }}
        />
      </TestWrapper>
    );
    const { rerender } = render(card(500));
    expect(screen.getByRole('img', { name: 'Còn 45 ml, 9% chai' })).toBeTruthy();

    rerender(card(null));
    expect(screen.queryByRole('img', { name: /% chai/ })).toBeNull();
  });

  it('FR-MNT-09: nút xịt chẩn đoán chỉ hiện khi được phép, và khóa khi slot chưa hiệu chuẩn', async () => {
    const onDiagnosticDispense = vi.fn();
    const { rerender } = render(
      <TestWrapper>
        <SlotCard slot={mockSlot} rental={mockRental} brand={mockBrand} onOpenConfig={vi.fn()} />
      </TestWrapper>,
    );
    await menuItem('Tắt slot');
    expect(screen.queryByText('Xịt chẩn đoán')).toBeNull();

    rerender(
      <TestWrapper>
        <SlotCard
          slot={mockSlot}
          rental={mockRental}
          brand={mockBrand}
          onOpenConfig={vi.fn()}
          onDiagnosticDispense={onDiagnosticDispense}
        />
      </TestWrapper>,
    );
    fireEvent.click(await menuItem('Xịt chẩn đoán'));
    expect(onDiagnosticDispense).toHaveBeenCalledWith(mockSlot);

    rerender(
      <TestWrapper>
        <SlotCard
          slot={{ ...mockSlot, calibratedDosageMl: null }}
          rental={mockRental}
          brand={mockBrand}
          onOpenConfig={vi.fn()}
          onDiagnosticDispense={onDiagnosticDispense}
        />
      </TestWrapper>,
    );
    expect((await menuItem('Xịt chẩn đoán')).getAttribute('aria-disabled')).toBe('true');
  });
  it('không cho bấm xịt chẩn đoán slot DISABLED dù còn liều hiệu chuẩn', async () => {
    const onDiagnosticDispense = vi.fn();
    render(
      <TestWrapper>
        <SlotCard
          slot={{ ...mockSlot, status: 'DISABLED' }}
          rental={mockRental}
          brand={mockBrand}
          onOpenConfig={vi.fn()}
          onDiagnosticDispense={onDiagnosticDispense}
        />
      </TestWrapper>,
    );
    const button = await menuItem('Xịt chẩn đoán');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(onDiagnosticDispense).not.toHaveBeenCalled();
  });
});
