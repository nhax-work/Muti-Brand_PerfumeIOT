import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { DispenseCommand, MachineSlot } from './api';
import { DiagnosticDispenseModal } from './components/DiagnosticDispenseModal';

const CREATED: DispenseCommand = {
  id: 'diag-1',
  machineId: 'm-1',
  slotId: 's-2',
  commandType: 'DIAGNOSTIC',
  commandToken: 'cmd_diag_1',
  status: 'CREATED',
  expiresAt: '2026-12-09T00:01:00Z',
  createdAt: '2026-12-09T00:00:00Z',
  result: null,
};
const mockDiagnose = vi.fn().mockResolvedValue(CREATED);
let resultCommand: DispenseCommand | undefined;
let readError = false;
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useDiagnosticDispense: () => ({ mutateAsync: mockDiagnose, isPending: false }),
  useDiagnosticCommand: () => ({ data: resultCommand, isError: readError }),
}));

const SLOT: MachineSlot = {
  id: 's-2',
  machineId: 'm-1',
  slotNumber: 2,
  status: 'MAINTENANCE',
  calibratedDosageMl: 0.12,
  lowStockThresholdMl: 5,
  estimatedRemainingMl: 40,
  estimatedRemainingSprays: 333,
  activeBottleId: null,
  currentRentalId: null,
};

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  mockDiagnose.mockReset().mockResolvedValue(CREATED);
  resultCommand = undefined;
  readError = false;
});

describe('DiagnosticDispenseModal (FR-MNT-09, FR-DSP-20)', () => {
  it('xác nhận thì gửi lệnh chẩn đoán cho đúng máy, đúng slot, kèm ghi chú', async () => {
    const onClose = vi.fn();
    renderScreen(<DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={onClose} />);
    expect(screen.getByText('Xịt chẩn đoán slot 2')).toBeTruthy();
    expect(screen.getByText(/không tạo đơn và không tính doanh thu/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Ghi chú (không bắt buộc)'), {
      target: { value: 'Kiểm tra sau thay bơm' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xịt chẩn đoán' }));
    await waitFor(() =>
      expect(mockDiagnose).toHaveBeenCalledWith({
        machineId: 'm-1',
        slotId: 's-2',
        note: 'Kiểm tra sau thay bơm',
      }),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(
      await screen.findByText('Đang chờ kết quả từ thiết bị. Chưa xác nhận xịt thành công.'),
    ).toBeTruthy();
    expect(screen.queryByText('Thiết bị đã hoàn tất chu kỳ xịt chẩn đoán.')).toBeNull();
  });

  it('không có slot được chọn thì không mở hộp thoại', () => {
    renderScreen(<DiagnosticDispenseModal machineId="m-1" slot={null} onClose={vi.fn()} />);
    expect(screen.queryByText(/Xịt chẩn đoán slot/)).toBeNull();
  });

  it('ACK chưa phải thành công; chỉ RESULT thành công mới báo hoàn tất và nhắc quan sát cơ khí', async () => {
    const view = renderScreen(
      <DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xịt chẩn đoán' }));
    await screen.findByText('cmd_diag_1');
    resultCommand = { ...CREATED, status: 'ACKNOWLEDGED' };
    view.rerender(<DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />);
    expect(screen.queryByText('Thiết bị đã hoàn tất chu kỳ xịt chẩn đoán.')).toBeNull();
    resultCommand = {
      ...CREATED,
      status: 'SUCCEEDED',
      result: { commandId: 'diag-1', success: true, receivedAt: '2026-12-09T00:00:03Z' },
    };
    view.rerender(<DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />);
    expect(screen.getByText('Thiết bị đã hoàn tất chu kỳ xịt chẩn đoán.')).toBeTruthy();
    expect(screen.getByText(/Kiểm tra thực tế bơm, van và tia xịt/)).toBeTruthy();
    expect(mockDiagnose).toHaveBeenCalledTimes(1);
  });

  it.each(['REJECTED', 'FAILED', 'UNKNOWN', 'EXPIRED'] as const)(
    'trạng thái %s không báo thành công và không tự xịt lại',
    async (status) => {
      const view = renderScreen(
        <DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Xịt chẩn đoán' }));
      await screen.findByText('cmd_diag_1');
      resultCommand = { ...CREATED, status };
      view.rerender(<DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />);
      expect(screen.queryByText('Thiết bị đã hoàn tất chu kỳ xịt chẩn đoán.')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Xịt chẩn đoán' })).toBeNull();
      expect(mockDiagnose).toHaveBeenCalledTimes(1);
    },
  );

  it('lỗi đọc trạng thái không phát lại lệnh', async () => {
    renderScreen(<DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />);
    readError = true;
    fireEvent.click(screen.getByRole('button', { name: 'Xịt chẩn đoán' }));
    expect(
      await screen.findByText('Chưa đọc được kết quả từ máy chủ. Không tự gửi lại lệnh xịt.'),
    ).toBeTruthy();
    expect(mockDiagnose).toHaveBeenCalledTimes(1);
  });

  it('chặn nhấn xác nhận hai lần khi yêu cầu đầu chưa kết thúc', async () => {
    let resolve!: (command: DispenseCommand) => void;
    mockDiagnose.mockReturnValueOnce(
      new Promise<DispenseCommand>((done) => {
        resolve = done;
      }),
    );
    renderScreen(<DiagnosticDispenseModal machineId="m-1" slot={SLOT} onClose={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Xịt chẩn đoán' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mockDiagnose).toHaveBeenCalledTimes(1);
    resolve(CREATED);
    await screen.findByText('cmd_diag_1');
  });
});
