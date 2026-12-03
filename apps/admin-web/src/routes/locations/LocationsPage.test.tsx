import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import LocationsPage from './LocationsPage';

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const mocks = vi.hoisted(() => ({ POST: vi.fn(), PUT: vi.fn() }));
vi.mock('@/shared/api', () => {
  const base = { address: 'Quận 1', timezone: 'Asia/Ho_Chi_Minh', status: 'ACTIVE' };
  const items = [
    { ...base, id: 'l-1', code: 'VCB', name: 'Vincom', latitude: 10.77, longitude: 106.7 },
    { ...base, id: 'l-2', code: 'LM81', name: 'Landmark', latitude: null, longitude: null },
  ];
  return {
    api: {
      GET: () => Promise.resolve({ items, meta: { page: 1, pageSize: 20, total: 2 } }),
      ...mocks,
    },
    unwrap: (value: unknown) => value,
    errorMessage: String,
  };
});

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const latitude = () => screen.getByLabelText('Vĩ độ');
const longitude = () => screen.getByLabelText('Kinh độ');
const type = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Lưu thay đổi$/ }));

/** Mở form sửa của dòng thứ `row`. */
async function openEdit(row: number) {
  const buttons = await screen.findAllByRole('button', { name: 'Sửa địa điểm' });
  fireEvent.click(buttons[row]!);
  await screen.findByLabelText('Vĩ độ');
}

describe('LocationsPage — tọa độ (FR-MCH-03, FR-SLT-62)', () => {
  it('hiện tọa độ, sửa và xóa được; mã địa điểm không sửa được', async () => {
    renderScreen(<LocationsPage />);
    expect(await screen.findByText('10.77, 106.7')).toBeTruthy();
    await openEdit(0);
    expect(screen.getByDisplayValue('VCB').hasAttribute('disabled')).toBe(true);
    expect((latitude() as HTMLInputElement).value).toBe('10.770000');

    type(latitude(), '');
    type(longitude(), '');
    save();
    await waitFor(() =>
      expect(mocks.PUT).toHaveBeenCalledWith('/locations/{id}', {
        params: { path: { id: 'l-1' } },
        body: {
          name: 'Vincom',
          address: 'Quận 1',
          timezone: 'Asia/Ho_Chi_Minh',
          latitude: null,
          longitude: null,
        },
      }),
    );
  });

  it('chỉ nhập một nửa tọa độ thì báo lỗi, không gửi; nhập đủ thì gửi', async () => {
    renderScreen(<LocationsPage />);
    await openEdit(1);
    type(latitude(), '10.795');
    save();
    expect(await screen.findByText(/đủ cả vĩ độ và kinh độ/)).toBeTruthy();
    expect(mocks.PUT).not.toHaveBeenCalled();

    type(longitude(), '106.722');
    save();
    await waitFor(() => expect(mocks.PUT).toHaveBeenCalledTimes(1));
    expect(mocks.PUT.mock.calls[0]![1]).toMatchObject({
      params: { path: { id: 'l-2' } },
      body: { latitude: 10.795, longitude: 106.722 },
    });
  });

  it('mở sửa rồi mở thêm mới thì form trống, gọi đúng API tạo', async () => {
    renderScreen(<LocationsPage />);
    await openEdit(0);
    fireEvent.click(screen.getByRole('button', { name: /^Hủy$/ }));
    fireEvent.click(screen.getByRole('button', { name: /Thêm địa điểm/ }));
    await waitFor(() => expect((latitude() as HTMLInputElement).value).toBe(''));
    type(screen.getByPlaceholderText('VCB-DK'), 'AEON');
    type(screen.getByLabelText('Địa điểm'), 'Aeon Mall');
    save();
    await waitFor(() => expect(mocks.POST).toHaveBeenCalledTimes(1));
    expect(mocks.POST.mock.calls[0]).toEqual([
      '/locations',
      {
        body: expect.objectContaining({
          code: 'AEON',
          name: 'Aeon Mall',
          latitude: null,
          longitude: null,
        }) as unknown,
      },
    ]);
    expect(mocks.PUT).not.toHaveBeenCalled();
  });
});
