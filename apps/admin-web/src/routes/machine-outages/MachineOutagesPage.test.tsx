import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import MachineOutagesPage from './MachineOutagesPage';

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const ENDED = {
  id: 'o-1',
  machineId: 'm-1',
  machineDisplayName: 'Máy Vincom',
  locationName: 'Vincom Đồng Khởi',
  startedAt: '2026-12-01T00:00:00Z',
  endedAt: '2026-12-03T12:00:00Z',
  status: 'PENDING',
  decidedByName: null,
  decidedAt: null,
  decisionNote: null,
  createdAt: '2026-12-02T00:01:00Z',
};
const ONGOING = { ...ENDED, id: 'o-2', machineDisplayName: 'Máy Landmark', endedAt: null };
const CAUSES = [
  {
    occurredAt: '2026-12-01T00:00:00Z',
    connectionStatus: 'OFFLINE',
    operatingMode: null,
    reason: null,
  },
  {
    occurredAt: '2026-12-02T00:00:00Z',
    connectionStatus: null,
    operatingMode: 'MAINTENANCE',
    reason: 'Thay bo mạch',
  },
];
const RENTALS = [
  {
    rentalId: 'r-1',
    invoiceNumber: 'HD-1',
    brandId: 'b-1',
    brandName: 'Maison Aurore',
    slotNumber: 2,
    days: 3,
    previousEndsAt: '2027-01-01T00:00:00Z',
    newEndsAt: '2027-01-04T00:00:00Z',
    deductedGraceFee: '40000.0000',
  },
];

const mockApprove = vi.fn().mockResolvedValue({});
const mockReject = vi.fn().mockResolvedValue({});
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useMachineOutages: () => ({
    isLoading: false,
    data: { items: [ENDED, ONGOING], meta: { page: 1, pageSize: 20, total: 2 } },
  }),
  useMachineOutage: (id: string) => ({
    data: { ...(id === 'o-1' ? ENDED : ONGOING), causes: CAUSES, rentals: RENTALS },
  }),
  useApproveOutage: () => ({ mutateAsync: mockApprove, isPending: false }),
  useRejectOutage: () => ({ mutateAsync: mockReject, isPending: false }),
}));

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MachineOutagesPage (FR-SLT-57, FR-SLT-58)', () => {
  it('xem thời gian, nguyên nhân, số ngày bù và phần phí đã trừ rồi đồng ý', async () => {
    renderScreen(<MachineOutagesPage />);
    expect(screen.getAllByText('60 giờ').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText('Chi tiết')[0]!);
    expect(await screen.findByText('(Thay bo mạch)')).toBeTruthy();
    expect(screen.getByText('+3')).toBeTruthy();
    expect(screen.getByText(/Maison Aurore đã bị trừ 40.000/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đồng ý' }));
    await waitFor(() => expect(mockApprove).toHaveBeenCalledWith({ id: 'o-1', note: undefined }));
  });

  it('từ chối phải có lý do', async () => {
    renderScreen(<MachineOutagesPage />);
    fireEvent.click(screen.getAllByText('Chi tiết')[0]!);
    const reject = await screen.findByRole('button', { name: 'Từ chối' });
    expect((reject as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByPlaceholderText(/Ghi chú/), {
      target: { value: 'Lỗi do thương hiệu' },
    });
    fireEvent.click(reject);
    await waitFor(() =>
      expect(mockReject).toHaveBeenCalledWith({ id: 'o-1', reason: 'Lỗi do thương hiệu' }),
    );
  });

  it('máy còn ngừng bán thì chưa cho quyết định', async () => {
    renderScreen(<MachineOutagesPage />);
    fireEvent.click(screen.getAllByText('Chi tiết')[1]!);
    expect(await screen.findByText('Máy chưa bán lại nên chưa quyết định được.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đồng ý' })).toBeNull();
  });
});
