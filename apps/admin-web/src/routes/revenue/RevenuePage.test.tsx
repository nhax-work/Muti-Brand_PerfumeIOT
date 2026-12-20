import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import RevenuePage from './RevenuePage';

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const row = (
  key: string,
  label: string,
  sublabel: string | null,
  brandRevenue: string,
  platformRevenue: string,
  orderCountBrand: number,
  orderCountPlatform: number,
  forfeitedCount = 0,
) => ({
  key,
  label,
  sublabel,
  brandRevenue,
  platformRevenue,
  orderCountBrand,
  orderCountPlatform,
  forfeitedCount,
});

const useRevenueOrders = vi.fn((_filter: unknown, enabled: boolean) => ({
  isLoading: false,
  data: enabled
    ? {
        items: [
          {
            id: 'o-1',
            paidAt: '2026-10-05T03:00:00Z',
            paymentReference: 'PAY-0001',
            status: 'FORFEITED',
            revenueOwner: 'PLATFORM',
            amount: '50000.0000',
            currency: 'VND',
            brandId: 'b-1',
            brandName: 'Maison Aurore',
            machineId: 'm-1',
            machineDisplayName: 'Máy Landmark 81 #1',
            machineSerial: 'M001',
            slotNumber: 2,
            productName: 'Aurore Rouge',
          },
        ],
        meta: { page: 1, pageSize: 20, total: 1 },
      }
    : undefined,
}));

vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useRevenueSplit: () => ({
    isLoading: false,
    data: {
      periodStart: '2026-10-01',
      periodEnd: '2026-10-21',
      currency: 'VND',
      brandRevenue: '10000000.0000',
      platformRevenue: '250000.0000',
      orderCountBrand: 400,
      orderCountPlatform: 5,
      forfeitedCount: 3,
      byDay: [row('2026-10-05', '2026-10-05', null, '10000000.0000', '250000.0000', 400, 5, 3)],
      byBrand: [
        row('b-1', 'Maison Aurore', 'MAU', '6000000.0000', '250000.0000', 240, 5),
        row('b-2', 'Nhà Hương Việt', 'NHV', '4000000.0000', '0.0000', 160, 0),
      ],
      byMachine: [row('m-1', 'Máy Landmark 81 #1', 'M001', '10000000.0000', '250000.0000', 400, 5)],
      bySlot: [
        row(
          's-1',
          'Máy Landmark 81 #1 · #1',
          'M001 · Maison Aurore',
          '6000000.0000',
          '0.0000',
          240,
          0,
        ),
        row(
          's-2',
          'Máy Landmark 81 #1 · #2',
          'M001 · Maison Aurore, Nhà Hương Việt',
          '4000000.0000',
          '250000.0000',
          160,
          5,
        ),
      ],
      byProduct: [],
    },
  }),
  useRevenueOrders: (filter: unknown, enabled: boolean) => useRevenueOrders(filter, enabled),
  useMachineOptions: () => ({ data: { items: [] } }),
}));

beforeAll(installDomStubs);
afterEach(cleanup);

describe('RevenuePage (FR-REV-04)', () => {
  it('hiện hai nguồn doanh thu tách bạch kèm số đơn và khoảng thời gian', () => {
    renderScreen(<RevenuePage />);
    expect(screen.getByText('Doanh thu thương hiệu')).toBeTruthy();
    expect(screen.getByText('Doanh thu nền tảng')).toBeTruthy();
    const metrics = within(document.querySelector<HTMLElement>('.dash-metrics')!);
    expect(metrics.getByText('400 đơn')).toBeTruthy();
    expect(metrics.getByText('5 đơn')).toBeTruthy();
    expect(screen.getByText('Từ 01/10/2026 đến 21/10/2026')).toBeTruthy();
  });

  it('test_FR_REV_04_revenue_detail_totals — tổng, trung bình mỗi đơn và lượt bỏ', () => {
    renderScreen(<RevenuePage />);
    expect(screen.getByText('Tổng doanh thu')).toBeTruthy();
    expect(screen.getByText('405 đơn · trung bình 25.309 VND/đơn')).toBeTruthy();
    expect(screen.getByText('Khách bỏ lượt')).toBeTruthy();
    expect(screen.getByText('0,7% số đơn được tính')).toBeTruthy();
  });

  it('test_FR_REV_04_revenue_detail_by_brand — mỗi thương hiệu một dòng, tách hai nguồn', () => {
    renderScreen(<RevenuePage />);
    const brandRow = screen.getByText('Maison Aurore').closest('tr')!;
    expect(within(brandRow).getByText('MAU')).toBeTruthy();
    expect(within(brandRow).getByText('240 đơn')).toBeTruthy();
    expect(within(brandRow).getByText('5 đơn')).toBeTruthy();
    expect(screen.getByText('Nhà Hương Việt').closest('tr')).toBeTruthy();
  });

  it('test_FR_REV_04_revenue_detail_by_slot — mỗi slot một dòng, tách rõ cột máy và cột slot (ADR-0065)', () => {
    renderScreen(<RevenuePage />);
    fireEvent.click(screen.getByText('Theo slot'));
    expect(screen.getByRole('columnheader', { name: 'Máy' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Slot' })).toBeTruthy();
    const slotRow = screen.getByText('Slot #2').closest('tr')!;
    expect(within(slotRow).getByText('Máy Landmark 81 #1')).toBeTruthy();
    expect(within(slotRow).getByText('M001')).toBeTruthy();
    expect(within(slotRow).getByText('Maison Aurore, Nhà Hương Việt')).toBeTruthy();
    expect(within(slotRow).getByText('160 đơn')).toBeTruthy();
    const slotRow1 = screen.getByText('Slot #1').closest('tr')!;
    expect(within(slotRow1).getByText('Máy Landmark 81 #1')).toBeTruthy();
    expect(within(slotRow1).getByText('Maison Aurore')).toBeTruthy();
  });

  it('test_FR_REV_04_revenue_detail_orders — tab từng đơn mới tải danh sách đơn', () => {
    renderScreen(<RevenuePage />);
    expect(useRevenueOrders).toHaveBeenLastCalledWith(expect.anything(), false);

    fireEvent.click(screen.getByText('Từng đơn'));

    expect(useRevenueOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, pageSize: 20 }),
      true,
    );
    const orderRow = screen.getByText('PAY-0001').closest('tr')!;
    expect(within(orderRow).getByText('Aurore Rouge')).toBeTruthy();
    expect(within(orderRow).getByText('M001 · Slot #2')).toBeTruthy();
    expect(within(orderRow).getByText('Nền tảng')).toBeTruthy();
  });
});
