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
    data: { session, canStart: false, canStop: true },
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
  session = {
    id: 'test1',
    machineId: 'm1',
    ownerId: 'u1',
    isOwner: true,
    contextKind: 'MACHINE',
    contextId: null,
    restrictedSlot: null,
    status: 'ACTIVE',
    leaseUntil: new Date().toISOString(),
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
  it('giữ xịt một lượt riêng theo thời gian cấu hình, NULL dùng 0,1 giây', () => {
    panel();
    expect(screen.getByText(/Một lượt xịt dùng 0.1 giây/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xịt một lượt' }));
    expect(mocks.command).toHaveBeenCalledWith(
      { sessionId: 'test1', action: 'SPRAY', slot: 1 },
      expect.anything(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Thử bằng nút vật lý' }));
    expect(mocks.command).toHaveBeenLastCalledWith(
      { sessionId: 'test1', action: 'BUTTON', slot: 1 },
      expect.anything(),
    );
  });
  it('đổi giây PRIME thành ms; chạy liên tục là thao tác riêng có xác nhận', async () => {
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
  it.each(['door', 'driver', 'owner'] as const)(
    'khóa phát lệnh khi %s nhưng vẫn cho STOP',
    (cause) => {
      if (cause === 'owner') session.isOwner = false;
      else if (cause === 'door') session.device!.doorOpen = true;
      else session.device!.driverHealthy = false;
      panel();
      expect(
        (screen.getByRole('button', { name: 'Xịt một lượt' }) as HTMLButtonElement).disabled,
      ).toBe(true);
      expect((screen.getByRole('button', { name: 'DỪNG TẢI' }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    },
  );
  it('đóng bảng gửi yêu cầu dừng và thoát phiên, không để bơm tự chạy nền', () => {
    const result = panel();
    result.unmount();
    expect(mocks.end).toHaveBeenCalledWith('test1');
  });
});
