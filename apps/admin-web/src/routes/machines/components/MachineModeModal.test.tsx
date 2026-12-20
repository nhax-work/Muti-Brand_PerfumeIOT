import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { MachineModeModal } from './MachineModeModal';
import type { Machine } from '../api';

const mockMutateAsync = vi.fn().mockResolvedValue({});
const BTN_DISABLE = 'Xác nhận Vô hiệu hóa';
const BTN_NORMAL = 'Kích hoạt Bình thường';

vi.mock('../api', async () => ({
  ...(await vi.importActual<typeof import('../api')>('../api')),
  useSetMachineMode: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
}));

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  mockMutateAsync.mockClear();
});

const mockMachineNormal: Machine = {
  id: 'm-1',
  locationId: 'loc-1',
  serialNumber: 'M001',
  displayName: 'Máy Thử Nghiệm 1',
  status: 'ONLINE',
  operatingMode: 'NORMAL',
  slotCount: 4,
  lastSeenAt: '2026-10-21T08:00:00Z',
  firmwareVersion: '1.0.0',
  configurationVersion: 1,
};

const mockMachineDraining: Machine = {
  ...mockMachineNormal,
  id: 'm-2',
  operatingMode: 'DRAINING',
  drainingOrdersCount: 3,
};

describe('MachineModeModal (FR-MNT-05, FR-MNT-17, FR-MCH-09)', () => {
  it('máy đang DRAINING: hiển thị thông báo còn đơn dở dang', () => {
    renderScreen(<MachineModeModal machine={mockMachineDraining} open={true} onClose={vi.fn()} />);

    // Nói bằng lời, không hiện mã chế độ.
    expect(screen.getAllByText(/dừng bán chờ bảo trì/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/DRAINING/)).toBeNull();
    expect(screen.getByText(/còn 3 đơn dở dang/)).toBeTruthy();
  });

  it('chọn Bảo trì: hiển thị hướng dẫn dừng bán an toàn và checkbox ép bảo trì khẩn cấp', async () => {
    renderScreen(<MachineModeModal machine={mockMachineNormal} open={true} onClose={vi.fn()} />);

    // Click chọn Bảo trì
    fireEvent.click(screen.getByText('Bảo trì'));

    expect(await screen.findByText(/Ép bảo trì ngay lập tức/)).toBeTruthy();
    expect(screen.getAllByText(/Kiosk dừng nhận đơn mới/).length).toBeGreaterThan(0);
  });

  it('bật ép bảo trì khẩn cấp: cảnh báo hủy đơn xuất hiện và nút đổi sang màu đỏ', async () => {
    renderScreen(<MachineModeModal machine={mockMachineNormal} open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Bảo trì'));
    const checkbox = await screen.findByRole('checkbox');
    fireEvent.click(checkbox);

    expect(await screen.findByText(/CẢNH BÁO: máy dừng ngay/)).toBeTruthy();
    expect(screen.getByText('Ép sang Bảo trì ngay')).toBeTruthy();
  });

  it('gửi yêu cầu ép bảo trì kèm lý do gọi useSetMachineMode với force: true', async () => {
    renderScreen(<MachineModeModal machine={mockMachineNormal} open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Bảo trì'));
    const checkbox = await screen.findByRole('checkbox');
    fireEvent.click(checkbox);

    // Điền lý do bắt buộc
    const reasonInput = screen.getByPlaceholderText(/Bắt buộc nhập lý do/);
    fireEvent.change(reasonInput, { target: { value: 'Sự cố rò rỉ buồng chứa' } });

    fireEvent.click(screen.getByText('Ép sang Bảo trì ngay'));

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({
        id: 'm-1',
        operatingMode: 'MAINTENANCE',
        reason: 'Sự cố rò rỉ buồng chứa',
        force: true,
      });
    });
  });

  it('danh sách máy tải lại (object máy mới, cùng chế độ) không làm mất tick ép bảo trì và lý do đang nhập', async () => {
    const view = renderScreen(
      <MachineModeModal machine={mockMachineNormal} open={true} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByText('Bảo trì'));
    const checkbox = await screen.findByRole<HTMLInputElement>('checkbox');
    fireEvent.click(checkbox);
    const reasonInput = screen.getByPlaceholderText<HTMLTextAreaElement>(/Bắt buộc nhập lý do/);
    fireEvent.change(reasonInput, { target: { value: 'Rò rỉ' } });

    view.rerender(
      <MachineModeModal
        machine={{ ...mockMachineNormal, lastSeenAt: '2026-10-21T08:00:05Z' }}
        open={true}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(true);
    expect(screen.getByPlaceholderText<HTMLTextAreaElement>(/Bắt buộc nhập lý do/).value).toBe(
      'Rò rỉ',
    );
    expect(screen.getByText('Ép sang Bảo trì ngay')).toBeTruthy();
  });

  it('test_FR_MCH_11_disable_requires_reason: vô hiệu hóa máy phải nhập lý do', async () => {
    renderScreen(<MachineModeModal machine={mockMachineNormal} open={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('Vô hiệu hóa'));
    const reasonInput = screen.getByPlaceholderText('Bắt buộc nhập lý do khi vô hiệu hóa máy');
    fireEvent.click(screen.getByText(BTN_DISABLE));
    expect(await screen.findAllByText('Bắt buộc nhập lý do khi vô hiệu hóa máy')).toBeTruthy();
    expect(mockMutateAsync).not.toHaveBeenCalled();

    fireEvent.change(reasonInput, { target: { value: 'Dời máy sang địa điểm khác' } });
    fireEvent.click(screen.getByText(BTN_DISABLE));
    await waitFor(() =>
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'm-1',
          operatingMode: 'DISABLED',
          reason: 'Dời máy sang địa điểm khác',
        }),
      ),
    );
  });

  it('chọn lại đúng chế độ đang chạy thì nút xác nhận bị khóa', () => {
    renderScreen(<MachineModeModal machine={mockMachineNormal} open={true} onClose={vi.fn()} />);
    const button = screen.getByText(BTN_NORMAL).closest('button')!;
    expect(button.disabled).toBe(true);
  });
});
