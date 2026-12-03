import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { DecommissionModal } from '@/routes/machines/components/DecommissionModal';
import RentalRelocationsPage from './RentalRelocationsPage';

let roles = ['BRAND_ADMIN'];
vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: { id: 'u', roles } }),
}));
vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const BASE = {
  id: 'rl-1',
  slotRentalId: 'rental-1',
  invoiceNumber: 'HD-1',
  brandId: 'b-1',
  brandName: 'Maison Aurore',
  machineId: 'm-1',
  machineDisplayName: 'Máy Vincom',
  locationName: 'Vincom Đồng Khởi',
  decommissionReason: 'MACHINE_REMOVED',
  fromSlotNumber: 2,
  status: 'PENDING',
  canRelocate: true,
  notifiedAt: '2026-12-01T00:00:00Z',
  respondBy: '2026-12-08T00:00:00Z',
  remainingDays: 100,
  remainingValue: '3616438.0000',
  currency: 'VND',
  toSlotId: null,
  toSlotNumber: null,
  toMachineDisplayName: null,
  returnMethod: null,
  shippingAddress: null,
  decidedAt: null,
  autoDecided: false,
  resumedAt: null,
  refundReference: null,
  refundedAt: null,
};
const SLOT = {
  slotId: 's-9',
  slotNumber: 4,
  machineId: 'm-2',
  machineDisplayName: 'Máy Landmark',
  locationName: 'Landmark 81',
  monthlyRentPrice: '1000000.0000',
};
let detail: Record<string, unknown> = { ...BASE, candidateSlots: [SLOT] };
let ongoing: Record<string, unknown> | null = null;

const mockChoose = vi.fn().mockResolvedValue({});
const mockRefund = vi.fn().mockResolvedValue({});
const mockDecommission = vi.fn().mockResolvedValue({});
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useRentalRelocations: () => ({
    isLoading: false,
    data: { items: [detail], meta: { page: 1, pageSize: 20, total: 1 } },
  }),
  useRentalRelocation: () => ({ data: detail, error: null }),
  useChooseRelocation: () => ({ mutateAsync: mockChoose, isPending: false }),
  useRefundRelocation: () => ({ mutateAsync: mockRefund, isPending: false }),
  useOngoingOutage: () => ({ data: ongoing, isSuccess: true, isLoading: false, error: null }),
  useDecommissionMachine: () => ({ mutateAsync: mockDecommission, isPending: false }),
}));

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  roles = ['BRAND_ADMIN'];
  detail = { ...BASE, candidateSlots: [SLOT] };
  ongoing = null;
});

const submitChoice = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Gửi lựa chọn' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
};

describe('RentalRelocationsPage (FR-SLT-59 ÷ 61)', () => {
  it('Brand Admin: chọn slot mới rồi gửi', async () => {
    renderScreen(<RentalRelocationsPage />);
    fireEvent.click(screen.getByText('Chi tiết'));
    expect(await screen.findByText(/Bạn giữ nguyên 100 ngày còn lại/)).toBeTruthy();
    const submit = screen.getByRole('button', { name: 'Gửi lựa chọn' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Slot mới' }));
    fireEvent.click(await screen.findByTitle('Landmark 81 — Máy Landmark — Slot #4'));
    await submitChoice();
    await waitFor(() =>
      expect(mockChoose).toHaveBeenCalledWith({
        id: 'rl-1',
        body: { choice: 'RELOCATE', toSlotId: 's-9' },
      }),
    );
  });

  it('Brand Admin: hết slot phù hợp thì chỉ còn hoàn tiền; gửi hàng phải có địa chỉ', async () => {
    detail = { ...BASE, candidateSlots: [] };
    renderScreen(<RentalRelocationsPage />);
    fireEvent.click(screen.getByText('Chi tiết'));
    expect(
      await screen.findByText('Không còn slot trống phù hợp nên chỉ chọn được hoàn tiền.'),
    ).toBeTruthy();
    expect(screen.queryByText('Chuyển sang slot khác')).toBeNull();

    fireEvent.click(screen.getByText('Giao tận nơi cho thương hiệu'));
    const submit = screen.getByRole('button', { name: 'Gửi lựa chọn' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Địa chỉ nhận hàng'), {
      target: { value: ' 12 Nguyễn Huệ ' },
    });
    await submitChoice();
    await waitFor(() =>
      expect(mockChoose).toHaveBeenCalledWith({
        id: 'rl-1',
        body: {
          choice: 'REFUND',
          returnMethod: 'SHIP_TO_BRAND',
          shippingAddress: '12 Nguyễn Huệ',
        },
      }),
    );
  });

  it('Super Admin: không chọn thay thương hiệu, chỉ ghi nhận hoàn tiền', async () => {
    roles = ['PLATFORM_SUPER_ADMIN'];
    renderScreen(<RentalRelocationsPage />);
    fireEvent.click(screen.getByText('Chi tiết'));
    expect((await screen.findAllByText('Maison Aurore')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Chọn cách xử lý')).toBeNull();
    cleanup();

    detail = { ...BASE, status: 'REFUND_PENDING', candidateSlots: [] };
    renderScreen(<RentalRelocationsPage />);
    fireEvent.click(screen.getByText('Chi tiết'));
    fireEvent.change(await screen.findByPlaceholderText('Mã giao dịch'), {
      target: { value: 'FT-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận đã hoàn tiền' }));
    await waitFor(() =>
      expect(mockRefund).toHaveBeenCalledWith({ id: 'rl-1', refundReference: 'FT-1' }),
    );
  });
});

describe('DecommissionModal (FR-SLT-59)', () => {
  const fill = async () => {
    fireEvent.change(await screen.findByPlaceholderText('Vì sao gỡ máy này'), {
      target: { value: 'Hết hợp đồng' },
    });
    fireEvent.click(screen.getByText('Tôi hiểu thao tác này không hủy được'));
  };
  const submitButton = () =>
    screen.getByRole('button', { name: 'Báo gỡ máy' }) as HTMLButtonElement;

  it('phải có ghi chú và xác nhận; không có lần ngừng bán thì không gửi lựa chọn bù ngày', async () => {
    const onClose = vi.fn();
    renderScreen(<DecommissionModal machineId="m-1" machineName="Máy Vincom" onClose={onClose} />);
    expect(submitButton().disabled).toBe(true);
    await fill();
    fireEvent.click(submitButton());
    await waitFor(() =>
      expect(mockDecommission).toHaveBeenCalledWith({
        id: 'm-1',
        body: { reason: 'MACHINE_REMOVED', note: 'Hết hợp đồng' },
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('máy đang ngừng bán: hiện trước số ngày bù và bắt chọn đồng ý hay từ chối', async () => {
    ongoing = {
      id: 'o-1',
      startedAt: '2026-12-01T00:00:00Z',
      rentals: [{ rentalId: 'r-1', brandName: 'Maison Aurore', slotNumber: 2, days: 3 }],
    };
    renderScreen(<DecommissionModal machineId="m-1" machineName="Máy Vincom" onClose={vi.fn()} />);
    expect(await screen.findByText('Maison Aurore, slot #2: thêm 3 ngày')).toBeTruthy();
    await fill();
    expect(submitButton().disabled).toBe(true);
    fireEvent.click(screen.getByText('Từ chối, lấy ghi chú ở trên làm lý do'));
    fireEvent.click(submitButton());
    await waitFor(() =>
      expect(mockDecommission).toHaveBeenCalledWith({
        id: 'm-1',
        body: { reason: 'MACHINE_REMOVED', note: 'Hết hợp đồng', approveOngoingOutage: false },
      }),
    );
  });
});
