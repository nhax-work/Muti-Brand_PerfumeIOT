import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { DeviceTestSession, MachineSlot } from './api';
import { DeviceTestDrawer } from './components/DeviceTestDrawer';

const mocks = vi.hoisted(() => ({
  begin: vi.fn(),
  command: vi.fn(),
  renew: vi.fn(),
  end: vi.fn(),
}));
let session: DeviceTestSession;
let hasSession = true;
const slot: MachineSlot = {
  id: 's1',
  machineId: 'm1',
  slotNumber: 1,
  status: 'AVAILABLE',
  actuatorRunMs: null,
  calibratedDosageMl: 0.17,
  lowStockThresholdMl: 5,
};
vi.mock('./api', () => ({
  useDeviceTestSession: () => ({
    data: { session: hasSession ? session : null, canStart: !hasSession, canStop: hasSession },
    isLoading: false,
    isError: false,
  }),
  useMachineSlots: () => ({ data: [slot] }),
  useOpenDeviceTest: () => ({ mutate: mocks.begin }),
  useDeviceTestAction: () => ({ mutate: mocks.command }),
  useRenewDeviceTest: () => ({ mutate: mocks.renew }),
  useStopDeviceTest: () => ({ mutate: mocks.end }),
}));
beforeAll(installDomStubs);
beforeEach(() => {
  hasSession = true;
  slot.actuatorRunMs = null;
  session = {
    id: 'test1',
    machineId: 'm1',
    ownerId: 'u1',
    isOwner: true,
    contextKind: 'MACHINE',
    contextId: null,
    restrictedSlot: null,
    status: 'ACTIVE',
    leaseUntil: new Date(Date.now() + 40000).toISOString(),
    createdAt: new Date().toISOString(),
    lastDeviceAt: null,
    failureReason: null,
    commands: [],
    device: {
      testMode: true,
      pumpRunning: false,
      continuousRunning: false,
      repeatActive: false,
      repeatCompleted: 0,
      slot: 0,
      targetMs: 0,
      remainingMs: 0,
      driverHealthy: true,
      faultCode: 'NONE',
      doorOpen: false,
      cycleState: 'OFF',
      cycleSlot: 0,
    },
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function panel() {
  return renderScreen(<DeviceTestDrawer machineId="m1" onClose={vi.fn()} />);
}
describe('Bảng TEST web', () => {
  it.each([false, true])('TEST theo phiếu nạp khóa chọn slot (đã có phiên: %s)', (active) => {
    hasSession = active;
    session.restrictedSlot = 1;
    renderScreen(
      <DeviceTestDrawer
        machineId="m1"
        contextKind="REFILL"
        contextId="r1"
        initialSlot={1}
        onClose={vi.fn()}
      />,
    );
    expect(
      (screen.getByRole('combobox', { name: 'Slot cần thử' }) as HTMLInputElement).disabled,
    ).toBe(true);
  });
  it('thử nút nhấn vẫn lấy cấu hình slot, độc lập ô thời gian xịt một lượt', () => {
    panel();
    expect(screen.getByText(/Thử nút nhấn dùng thời gian slot: 0.1 giây/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử trọn luồng: nút → van → bơm' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'BUTTON', slot: 1 },
      expect.anything(),
    );
  });

  it.each([
    ['0,1', '0.1', 100],
    ['1.000', '1', 1000],
    ['1.19', '1.1', 1100],
    ['3.4', '3.4', 3400],
  ] as const)(
    'xịt một lượt %s giây chỉ giữ %s và không đổi thời gian slot',
    (value, shown, durationMs) => {
      slot.actuatorRunMs = 800;
      panel();
      const field = screen.getByRole('spinbutton', {
        name: 'Thời gian xịt một lượt (giây)',
      }) as HTMLInputElement;
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
      expect(field.value).toBe(shown);
      fireEvent.click(screen.getByRole('button', { name: 'Xịt một lượt' }));
      expect(mocks.command).toHaveBeenCalledWith(
        { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs, runForMs: durationMs + 250 },
        expect.anything(),
      );
      expect(durationMs + 250).toBeLessThan(durationMs + 500);
      expect(slot.actuatorRunMs).toBe(800);
      fireEvent.change(field, { target: { value: '' } });
      fireEvent.blur(field);
      expect(
        (screen.getByRole('button', { name: 'Xịt một lượt' }) as HTMLButtonElement).disabled,
      ).toBe(true);
      expect(mocks.command).toHaveBeenCalledTimes(1);
    },
  );

  it('các ô thời gian khởi tạo bằng 0 và chưa nhập thì không phát PRIME/REPEAT', () => {
    panel();
    for (const name of [
      'Thời gian xịt một lượt (giây)',
      'Thời gian một lượt REPEAT (giây)',
      'Tổng thời gian chạy REPEAT (giây)',
      /Thời gian PRIME liên tục/,
    ])
      expect((screen.getByRole('spinbutton', { name }) as HTMLInputElement).value).toBe('0');
    for (const name of ['Xịt một lượt', 'Lặp xịt và đếm lượt', 'PRIME liên tục theo thời gian']) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(mocks.command).not.toHaveBeenCalled();
  });
  it.each([
    ['1.000', '1', 1000],
    ['1.29', '1.2', 1200],
    ['0,19', '0.1', 100],
    ['1.1', '1.1', 1100],
  ] as const)('PRIME %s chỉ giữ chữ số đầu tiên, hiển thị %s', (input, shown, durationMs) => {
    panel();
    const field = screen.getByRole('spinbutton', {
      name: /Thời gian PRIME liên tục/,
    }) as HTMLInputElement;
    fireEvent.change(field, { target: { value: input } });
    fireEvent.blur(field);
    expect(field.value).toBe(shown);
    fireEvent.click(screen.getByRole('button', { name: 'PRIME liên tục theo thời gian' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'PRIME', slot: 1, durationMs },
      expect.anything(),
    );
  });
  it('REPEAT lấy thời gian tự nhập; 0 hoặc để trống không tự thành chạy vô hạn', () => {
    const result = panel();
    const pulse = screen.getByRole('spinbutton', { name: 'Thời gian một lượt REPEAT (giây)' });
    const total = screen.getByRole('spinbutton', { name: 'Tổng thời gian chạy REPEAT (giây)' });
    const button = screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }) as HTMLButtonElement;
    fireEvent.change(pulse, { target: { value: '0.29' } });
    fireEvent.blur(pulse);
    expect(button.disabled).toBe(true);
    fireEvent.change(total, { target: { value: '1.19' } });
    fireEvent.blur(total);
    fireEvent.click(button);
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs: 200, runForMs: 1100 },
      expect.anything(),
    );
    fireEvent.change(total, { target: { value: '' } });
    fireEvent.blur(total);
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lặp xịt đến khi bấm Dừng' }));
    fireEvent.click(button);
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs: 200, runForMs: 0 },
      expect.anything(),
    );
    session = {
      ...session,
      device: { ...session.device!, repeatCompleted: 127, repeatActive: true },
    };
    result.rerender(<DeviceTestDrawer machineId="m1" onClose={vi.fn()} />);
    expect(screen.getByText('127')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'DỪNG TẢI' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'STOP' },
      expect.anything(),
    );
  });
  it('chạy liên tục vẫn yêu cầu xác nhận và không phụ thuộc ô thời gian', async () => {
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Giữ bơm chạy đến Dừng' }));
    expect(mocks.command).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() =>
      expect(mocks.command).toHaveBeenCalledWith(
        { sessionId: 'test1', action: 'CONTINUOUS', slot: 1 },
        expect.anything(),
      ),
    );
  });
  it.each([
    ['Xịt một lượt', { action: 'REPEAT', slot: 1, durationMs: 100, runForMs: 350 }],
    ['Thử trọn luồng: nút → van → bơm', { action: 'BUTTON', slot: 1 }],
    ['Thử đèn 1 giây', { action: 'LIGHT', slot: 1, durationMs: 1000 }],
    ['Lặp xịt và đếm lượt', { action: 'REPEAT', slot: 1, durationMs: 100, runForMs: 10000 }],
    ['PRIME liên tục theo thời gian', { action: 'PRIME', slot: 1, durationMs: 10000 }],
  ] as const)('cửa mở vẫn cho %s trong TEST và hiển thị trạng thái cửa thật', (label, command) => {
    session.device!.doorOpen = true;
    panel();
    for (const [name, value] of [
      ['Thời gian xịt một lượt (giây)', '0.1'],
      ['Thời gian một lượt REPEAT (giây)', '0.1'],
      ['Tổng thời gian chạy REPEAT (giây)', '10'],
      [/Thời gian PRIME liên tục/, '10'],
    ] as const) {
      const input = screen.getByRole('spinbutton', { name });
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    }
    expect(screen.getByText('Cửa đang mở. Chế độ TEST vẫn cho phép chạy thiết bị.')).toBeTruthy();
    const button = screen.getByRole('button', { name: label });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', ...command },
      expect.anything(),
    );
  });
  it.each(['driver', 'owner'] as const)('khóa phát lệnh khi %s nhưng vẫn cho STOP', (cause) => {
    if (cause === 'owner') session.isOwner = false;
    else session.device!.driverHealthy = false;
    panel();
    expect(
      (screen.getByRole('button', { name: 'Xịt một lượt' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: 'DỪNG TẢI' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
  it('luồng nút hiển thị trạng thái từ ESP: chờ nhấn → chạy bơm/van → kết thúc; không tự phát thêm lượt', () => {
    const result = panel();
    expect(screen.getByText(/đèn nút sáng chờ → nhả và nhấn/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử trọn luồng: nút → van → bơm' }));
    const update = (cycleState: 'WAITING' | 'RUNNING' | 'FINISHED', pumpRunning: boolean) => {
      session = {
        ...session,
        device: { ...session.device!, cycleState, cycleSlot: 1, pumpRunning },
      };
      result.rerender(<DeviceTestDrawer machineId="m1" onClose={vi.fn()} />);
    };
    update('WAITING', false);
    expect(screen.getByText('Nhả rồi nhấn đúng nút 1 trong 60 giây để thử một lượt.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Xịt một lượt' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    update('RUNNING', true);
    expect(screen.getByText('ESP đang chạy lượt thử nút → van → bơm ở slot 1.')).toBeTruthy();
    update('FINISHED', false);
    expect(screen.getByText(/Lượt thử chờ nút đã kết thúc/)).toBeTruthy();
    expect(mocks.command).toHaveBeenCalledTimes(1);
    expect(
      (screen.getByRole('button', { name: 'Thử trọn luồng: nút → van → bơm' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
  it('rời trang chỉ dừng tải, không tự thoát phiên TEST', () => {
    const result = panel();
    result.unmount();
    expect(mocks.command).toHaveBeenCalledWith({ sessionId: 'test1', action: 'STOP' });
    expect(mocks.end).not.toHaveBeenCalled();
  });
  it('hết lease hiển thị TEST còn mở và cho gia hạn lại, chặn tải mới', () => {
    session.leaseUntil = new Date(Date.now() - 1000).toISOString();
    panel();
    expect(
      (screen.getByRole('button', { name: 'Xịt một lượt' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục điều khiển TEST' }));
    expect(mocks.renew).toHaveBeenCalledWith('test1', expect.anything());
    expect(mocks.end).not.toHaveBeenCalled();
  });
  it('nút thoát TEST vẫn kết thúc phiên rõ ràng', () => {
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Dừng và thoát TEST' }));
    expect(mocks.end).toHaveBeenCalledWith('test1', expect.anything());
  });
});
