import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { DoorAccessCard } from './components/DoorAccessCard';

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  data: {
    authorized: false,
    serviceAuthorized: false,
    manualUntil: null as string | null,
  },
}));
vi.mock('./api', () => ({
  useDoorAccess: () => ({ data: mocks.data, isPending: false, isError: false }),
  useSetDoorAccess: () => ({ mutate: mocks.mutate, isPending: false }),
}));
beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.data = { authorized: false, serviceAuthorized: false, manualUntil: null };
});
describe('Quyền mở cửa', () => {
  it('cho phép 120 giây và hướng dẫn chờ ESP, không nói đã nhả chốt', () => {
    renderScreen(<DoorAccessCard machineId="A" canOperate />);
    expect(screen.getByText(/Chờ ESP nhận cấu hình/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cho phép mở cửa' }));
    expect(mocks.mutate).toHaveBeenCalledWith(120, expect.any(Object));
  });
  it('người chỉ xem không có nút cấp quyền', () => {
    renderScreen(<DoorAccessCard machineId="A" canOperate={false} />);
    expect(screen.queryByRole('button', { name: 'Cho phép mở cửa' })).toBeNull();
  });
  it('thu hồi quyền tạm không kết thúc phiên dịch vụ', () => {
    mocks.data = {
      authorized: true,
      serviceAuthorized: true,
      manualUntil: new Date().toISOString(),
    };
    renderScreen(<DoorAccessCard machineId="A" canOperate />);
    expect(screen.getByText(/Thu hồi quyền tạm không kết thúc phiên này/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thu hồi quyền tạm' }));
    expect(mocks.mutate).toHaveBeenCalledWith(0, expect.any(Object));
  });
});
