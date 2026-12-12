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
  it('giữ xịt một lượt riêng theo thời gian cấu hình, NULL dùng 0,1 giây', () => {
    panel();
    expect(screen.getByText(/Một lượt xịt dùng 0.1 giây/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xịt một lượt' }));
    expect(mocks.command).toHaveBeenCalledWith(
      { sessionId: 'test1', action: 'SPRAY', slot: 1 },
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Thử trọn luồng: nút → van → bơm' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'BUTTON', slot: 1 },
      expect.anything(),
    );
  });
  it('PRIME hiện một chữ số thập phân, nhận 0,1 giây và tăng theo bước 0,1', () => {
    panel();
    const input = screen.getByRole('spinbutton', {
      name: /Thời gian PRIME liên tục/,
    }) as HTMLInputElement;
    expect(input.value).toBe('10.0');
    expect(input.step).toBe('0.1');
    for (const [value, shown, durationMs] of [
      ['1', '1.0', 1000],
      ['0,1', '0.1', 100],
    ] as const) {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      expect(input.value).toBe(shown);
      fireEvent.click(screen.getByRole('button', { name: 'PRIME liên tục theo thời gian' }));
      expect(mocks.command).toHaveBeenLastCalledWith(
        { sessionId: 'test1', action: 'PRIME', slot: 1, durationMs },
        expect.anything(),
      );
    }
  });
  it('đổi giây PRIME thành ms; chạy liên tục là thao tác riêng có xác nhận', async () => {
    session.device!.doorOpen = true;
    panel();
    const input = screen.getByRole('spinbutton', { name: /Thời gian PRIME liên tục/ });
    fireEvent.change(input, { target: { value: '60' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'PRIME liên tục theo thời gian' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'PRIME', slot: 1, durationMs: 60000 },
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Giữ bơm chạy đến Dừng' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() =>
      expect(mocks.command).toHaveBeenLastCalledWith(
        { sessionId: 'test1', action: 'CONTINUOUS', slot: 1 },
        expect.anything(),
      ),
    );
  });
  it('lặp đến STOP khác chạy liên tục; bộ đếm tự cập nhật từ ESP', () => {
    const result = panel();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lặp xịt đến khi bấm Dừng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, runForMs: 0 },
      expect.anything(),
    );
    session = {
      ...session,
      device: { ...session.device!, repeatCompleted: 127, repeatActive: true },
    };
    result.rerender(<DeviceTestDrawer machineId="m1" onClose={vi.fn()} />);
    expect(screen.getByText('127')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Xịt một lượt' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'DỪNG TẢI' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'STOP' },
      expect.anything(),
    );
  });
  it.each([
    ['0.1', 100],
    ['0,1', 100],
    ['0.001', 1],
  ] as const)('REPEAT nhận tổng thời gian %s giây, không bị đẩy lên 1 giây', (value, runForMs) => {
    panel();
    const total = screen.getByRole('spinbutton', { name: 'Tổng thời gian chạy REPEAT (giây)' });
    const pulse = screen.getByRole('spinbutton', { name: 'Thời gian một lượt REPEAT (giây)' });
    fireEvent.change(pulse, { target: { value: '0,1' } });
    fireEvent.blur(pulse);
    fireEvent.change(total, { target: { value } });
    fireEvent.blur(total);
    fireEvent.click(screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs: 100, runForMs },
      expect.anything(),
    );
  });
  it('tổng thời gian để trống không gửi nhầm lệnh vô hạn; chọn đến Dừng vẫn dùng được', () => {
    panel();
    const total = screen.getByRole('spinbutton', { name: 'Tổng thời gian chạy REPEAT (giây)' });
    fireEvent.change(total, { target: { value: '' } });
    fireEvent.blur(total);
    const button = screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(mocks.command).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lặp xịt đến khi bấm Dừng' }));
    fireEvent.click(button);
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, runForMs: 0 },
      expect.anything(),
    );
  });
  it('nhập thời gian một lượt REPEAT theo giây, giữ riêng tổng thời gian và xịt một lượt', () => {
    panel();
    const pulse = screen.getByRole('spinbutton', { name: 'Thời gian một lượt REPEAT (giây)' });
    fireEvent.change(pulse, { target: { value: '0.25' } });
    fireEvent.blur(pulse);
    fireEvent.click(screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs: 250, runForMs: 10000 },
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lặp xịt đến khi bấm Dừng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs: 250, runForMs: 0 },
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xịt một lượt' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'SPRAY', slot: 1 },
      expect.anything(),
    );
    fireEvent.change(pulse, { target: { value: '' } });
    fireEvent.blur(pulse);
    fireEvent.click(screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'REPEAT', slot: 1, runForMs: 0 },
      expect.anything(),
    );
  });
  it('REPEAT để trống hiện đúng thời gian slot và chuẩn hóa số nhập theo giới hạn', () => {
    slot.actuatorRunMs = 300;
    panel();
    const pulse = screen.getByRole('spinbutton', { name: 'Thời gian một lượt REPEAT (giây)' });
    expect((pulse as HTMLInputElement).placeholder).toBe('Theo slot: 0.3 giây');
    for (const [value, durationMs] of [
      ['0', 1],
      ['3.5', 3499],
    ] as const) {
      fireEvent.change(pulse, { target: { value } });
      fireEvent.blur(pulse);
      fireEvent.click(screen.getByRole('button', { name: 'Lặp xịt và đếm lượt' }));
      expect(mocks.command).toHaveBeenLastCalledWith(
        { sessionId: 'test1', action: 'REPEAT', slot: 1, durationMs, runForMs: 10000 },
        expect.anything(),
      );
    }
  });
  it.each([
    ['Xịt một lượt', { action: 'SPRAY', slot: 1 }],
    ['Thử trọn luồng: nút → van → bơm', { action: 'BUTTON', slot: 1 }],
    ['Thử đèn 1 giây', { action: 'LIGHT', slot: 1, durationMs: 1000 }],
    ['Lặp xịt và đếm lượt', { action: 'REPEAT', slot: 1, runForMs: 10000 }],
    ['PRIME liên tục theo thời gian', { action: 'PRIME', slot: 1, durationMs: 10000 }],
  ] as const)('cửa mở vẫn cho %s trong TEST và hiển thị trạng thái cửa thật', (label, command) => {
    session.device!.doorOpen = true;
    panel();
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
