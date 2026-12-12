import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { Location, Machine } from './api';
import { MachineLocationModal } from './components/MachineLocationModal';

const mocks = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }));
vi.mock('@/shared/api', () => ({
  api: mocks,
  unwrap: (value: unknown) => value,
  errorMessage: String,
}));
vi.mock('@/routes/locations/LocationPicker', () => ({ LocationPicker: () => null }));
const machine: Machine = {
  id: 'm1',
  locationId: 'l1',
  serialNumber: 'M001',
  displayName: 'Máy 1',
  status: 'ONLINE',
  operatingMode: 'NORMAL',
};
const location = (id: string, name: string, status: Location['status'] = 'ACTIVE'): Location => ({
  id,
  name,
  code: id,
  address: `Địa chỉ ${name}`,
  timezone: 'Asia/Ho_Chi_Minh',
  status,
  latitude: null,
  longitude: null,
});
const old = location('l1', 'Cũ');
const next = location('l2', 'Mới');
beforeAll(installDomStubs);
beforeEach(() => {
  mocks.GET.mockReset();
  mocks.POST.mockReset();
  mocks.PUT.mockReset();
  mocks.GET.mockImplementation(async (_path, args) => ({
    items: args.params.query.page === 1 ? [old, location('off', 'Ngừng dùng', 'INACTIVE')] : [next],
    meta: { page: args.params.query.page, pageSize: 100, total: 3 },
  }));
  mocks.PUT.mockResolvedValue({ ...machine, locationId: 'l2' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
async function chooseNext() {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Địa điểm' }));
  fireEvent.click(await screen.findByText('Mới (l2) — Địa chỉ Mới'));
}
describe('Đổi địa điểm trên cùng máy', () => {
  it('đọc cả trang sau, chỉ chọn địa điểm ACTIVE; gửi locationId, không đổi serial hay địa chỉ dùng chung', async () => {
    const close = vi.fn();
    renderScreen(<MachineLocationModal machine={machine} onClose={close} />);
    await chooseNext();
    expect(screen.queryByText('Ngừng dùng (off) — Địa chỉ Ngừng dùng')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(mocks.PUT).toHaveBeenCalledExactlyOnceWith('/machines/{id}', {
      params: { path: { id: 'm1' } },
      body: { locationId: 'l2' },
    });
    expect(mocks.POST).not.toHaveBeenCalled();
  });
  it('tạo địa điểm mới ngay trong form, chọn sẵn rồi lưu vào máy', async () => {
    const close = vi.fn();
    mocks.POST.mockResolvedValue(location('l3', 'Chi nhánh mới'));
    renderScreen(<MachineLocationModal machine={machine} onClose={close} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm địa điểm' }));
    // antd dùng cùng test-id cho aria-labelledby của các modal trong NODE_ENV=test.
    const editor = (await screen.findByPlaceholderText('VCB-DK')).closest<HTMLElement>(
      '[role="dialog"]',
    )!;
    fireEvent.change(within(editor).getByLabelText('Mã địa điểm'), { target: { value: 'CN3' } });
    fireEvent.change(within(editor).getByLabelText('Địa điểm'), {
      target: { value: 'Chi nhánh mới' },
    });
    fireEvent.change(within(editor).getByLabelText('Địa chỉ'), {
      target: { value: '123 Nguyễn Trãi' },
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('VCB-DK')).toBeNull());
    expect(mocks.POST).toHaveBeenCalledWith('/locations', {
      body: expect.objectContaining({
        code: 'CN3',
        name: 'Chi nhánh mới',
        address: '123 Nguyễn Trãi',
      }),
    });
    expect(mocks.PUT).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(mocks.PUT).toHaveBeenCalledWith('/machines/{id}', {
        params: { path: { id: 'm1' } },
        body: { locationId: 'l3' },
      }),
    );
  });
  it('lỗi cập nhật giữ form để thử lại, không báo lưu thành công', async () => {
    const close = vi.fn();
    mocks.PUT.mockRejectedValueOnce(new Error('Lỗi mạng'));
    renderScreen(<MachineLocationModal machine={machine} onClose={close} />);
    await chooseNext();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(mocks.PUT).toHaveBeenCalledTimes(1));
    expect(close).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });
});
