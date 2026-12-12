import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { notification } from 'antd';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import type { MachineSlot } from './api';
import { SlotConfigModal } from './components/SlotConfigModal';

const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('./api', () => ({ useUpdateSlotConfig: () => ({ mutateAsync: mocks.save }) }));
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: false,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    })),
  });
});
beforeEach(() => {
  mocks.save.mockResolvedValue({});
  vi.spyOn(notification, 'open').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mocks.save.mockClear();
});
const slot: MachineSlot = {
  id: 'slot-1',
  machineId: 'machine-1',
  slotNumber: 1,
  status: 'AVAILABLE',
  actuatorRunMs: 100,
  calibratedDosageMl: 0.12,
  lowStockThresholdMl: 5,
};
function modal(value: MachineSlot = slot, close = vi.fn()) {
  return (
    <I18nProvider>
      <SlotConfigModal open slot={value} onClose={close} />
    </I18nProvider>
  );
}
describe('Thời gian bơm theo giây trên web', () => {
  it('NULL hiện ô trống với mặc định trên bo và lưu NULL', async () => {
    render(modal({ ...slot, actuatorRunMs: null }));
    const input = await screen.findByRole('spinbutton', { name: /Thời gian bơm mỗi lượt/ });
    expect((input as HTMLInputElement).value).toBe('');
    expect((input as HTMLInputElement).placeholder).toContain('0.1');
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'slot-1',
          actuatorRunMs: null,
        }),
      ),
    );
  });
  it('nút dùng mặc định xóa số đã đặt và lưu NULL', async () => {
    render(modal({ ...slot, actuatorRunMs: 250 }));
    await screen.findByRole('spinbutton', { name: /Thời gian bơm mỗi lượt/ });
    fireEvent.click(screen.getByRole('button', { name: /Dùng mặc định trên bo/ }));
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          actuatorRunMs: null,
        }),
      ),
    );
  });
  it('xóa trực tiếp ô nhập cũng lưu NULL', async () => {
    render(modal());
    const input = await screen.findByRole('spinbutton', { name: /Thời gian bơm mỗi lượt/ });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          actuatorRunMs: null,
        }),
      ),
    );
  });
  it('hiện 100 ms thành 0,1 giây', async () => {
    render(modal());
    const input = await screen.findByRole('spinbutton', { name: /Thời gian bơm mỗi lượt/ });
    expect((input as HTMLInputElement).value).toBe('0.100');
  });
  it('lưu 0,25 giây thành 250 ms cho đúng slot', async () => {
    const close = vi.fn();
    render(modal(slot, close));
    const input = await screen.findByRole('spinbutton', { name: /Thời gian bơm mỗi lượt/ });
    fireEvent.change(input, { target: { value: '0.25' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        id: 'slot-1',
        actuatorRunMs: 250,
        calibratedDosageMl: 0.12,
        lowStockThresholdMl: 5,
      }),
    );
    expect(close).toHaveBeenCalledOnce();
  });
  it('đổi slot thì nạp thời gian riêng của slot mới', async () => {
    const view = render(modal());
    view.rerender(modal({ ...slot, id: 'slot-2', slotNumber: 2, actuatorRunMs: 600 }));
    await waitFor(() =>
      expect(
        (screen.getByRole('spinbutton', { name: /Thời gian bơm mỗi lượt/ }) as HTMLInputElement)
          .value,
      ).toBe('0.600'),
    );
  });
});
