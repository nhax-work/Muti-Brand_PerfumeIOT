import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { ReturnPreparation } from './ReturnPreparation';
import type { BottleReturnCandidate } from './api';

const mocks = vi.hoisted(() => ({ create: vi.fn(), query: vi.fn(), refetch: vi.fn() }));
const ready: BottleReturnCandidate = {
  slotRentalId: 'rental-1',
  invoiceNumber: 'HD-001',
  brandId: 'brand-1',
  brandName: 'Brand A',
  machineName: 'Máy Q1',
  machineSerial: 'M001',
  slotNumber: 2,
  endsAt: '2026-12-01T00:00:00Z',
  status: 'ACTIVE',
  canCreate: true,
  blockedReason: null,
  bottles: [
    {
      id: 'bottle-1',
      identifier: 'CHAI-001',
      status: 'IN_STOCK',
      currentEstimatedMl: 40,
      location: 'WAREHOUSE',
    },
  ],
};
const blocked: BottleReturnCandidate = {
  ...ready,
  slotRentalId: 'rental-2',
  invoiceNumber: 'HD-002',
  canCreate: false,
  blockedReason: 'NON_RENEWAL_REQUIRED',
};
vi.mock('./api', () => ({
  useBottleReturnCandidates: mocks.query,
  useCreateBottleReturn: () => ({ mutateAsync: mocks.create, isPending: false }),
}));
beforeAll(installDomStubs);
beforeEach(() => {
  mocks.create.mockReset().mockResolvedValue({});
  mocks.query.mockReturnValue({
    data: { items: [ready, blocked], meta: { total: 2 } },
    isFetching: false,
    refetch: mocks.refetch,
  });
});
afterEach(cleanup);

describe('Chuẩn bị phiếu trả từ hợp đồng còn chai', () => {
  it('hiển thị mã, thương hiệu, máy và lý do chưa thể trả; không yêu cầu tự gõ UUID', () => {
    renderScreen(<ReturnPreparation />);
    expect(screen.getByText('HD-001')).toBeDefined();
    expect(screen.getByText('Chưa xác nhận không gia hạn')).toBeDefined();
    const row = screen.getByText('HD-002').closest('tr')!;
    expect(within(row).queryByText('Lập phiếu trả hàng')).toBeNull();
    fireEvent.click(
      within(screen.getByText('HD-001').closest('tr')!).getByText('Lập phiếu trả hàng'),
    );
    expect(screen.getByText('Tháo chai & Lập phiếu trả hàng')).toBeDefined();
    expect(document.querySelector('input[placeholder="Mã chai nước hoa"]')).toBeNull();
  });

  it('chọn chai theo hợp đồng và gửi đúng ID, không lấy mã hiển thị làm UUID', async () => {
    renderScreen(<ReturnPreparation />);
    fireEvent.click(
      within(screen.getByText('HD-001').closest('tr')!).getByText('Lập phiếu trả hàng'),
    );
    const input = screen.getByLabelText('Danh sách chai trả về');
    fireEvent.mouseDown(input);
    fireEvent.click(screen.getByText('CHAI-001 · 40 ml · Trong kho'));
    fireEvent.click(screen.getByText('Xác nhận'));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        slotRentalId: 'rental-1',
        bottles: [{ bottleId: 'bottle-1' }],
      }),
    );
  });

  it('lỗi tải dữ liệu không bị hiển thị như một danh sách trống thành công', () => {
    mocks.query.mockReturnValue({ isError: true, refetch: mocks.refetch });
    renderScreen(<ReturnPreparation />);
    expect(screen.getByText('Không tải được danh sách hợp đồng. Hãy thử làm mới.')).toBeDefined();
  });
});
