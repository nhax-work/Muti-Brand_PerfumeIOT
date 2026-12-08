import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { message } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import LocationsPage from './LocationsPage';

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// Bản đồ thật có test riêng (LocationPicker.test.tsx); ở đây chỉ cần nút giả "bấm bản đồ".
vi.mock('./LocationPicker', () => ({
  LocationPicker: ({ onPick }: { onPick: (latitude: number, longitude: number) => void }) => (
    <button type="button" onClick={() => onPick(10.795123, 106.721988)}>
      pick-on-map
    </button>
  ),
}));

const mocks = vi.hoisted(() => ({ POST: vi.fn(), PUT: vi.fn(), geocode: vi.fn() }));
vi.mock('./geocode', () => ({ geocodeAddress: mocks.geocode }));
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

  it('test_FR_SLT_62_pick_on_map_fills_both_coordinates', async () => {
    renderScreen(<LocationsPage />);
    await openEdit(1);
    // Đang lỗi "nhập cả hai" vì mới gõ một ô; chọn trên bản đồ điền cả hai và xóa lỗi.
    type(latitude(), '10.7');
    save();
    expect(await screen.findByText(/đủ cả vĩ độ và kinh độ/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'pick-on-map' }));
    await waitFor(() => expect((latitude() as HTMLInputElement).value).toBe('10.795123'));
    expect((longitude() as HTMLInputElement).value).toBe('106.721988');
    await waitFor(() => expect(screen.queryByText(/đủ cả vĩ độ và kinh độ/)).toBeNull());

    save();
    await waitFor(() => expect(mocks.PUT).toHaveBeenCalledTimes(1));
    expect(mocks.PUT.mock.calls[0]![1]).toMatchObject({
      body: { latitude: 10.795123, longitude: 106.721988 },
    });
  });

  it('test_FR_SLT_62_find_address_on_map_fills_coordinates', async () => {
    mocks.geocode.mockResolvedValue([
      { label: 'Vincom Center, 72 Lê Thánh Tôn', latitude: 10.778, longitude: 106.7019 },
      { label: 'Lê Thánh Tôn, Bến Thành', latitude: 10.7731, longitude: 106.6984 },
    ]);
    renderScreen(<LocationsPage />);
    await openEdit(1);
    type(screen.getByLabelText('Địa chỉ'), '72 Lê Thánh Tôn, Quận 1');
    fireEvent.click(screen.getByRole('button', { name: /Tìm trên bản đồ/ }));

    // Tra đúng chuỗi địa chỉ, kết quả đầu điền ngay vào hai ô.
    await waitFor(() => expect((latitude() as HTMLInputElement).value).toBe('10.778000'));
    expect(mocks.geocode).toHaveBeenCalledWith('72 Lê Thánh Tôn, Quận 1', 'vi');
    expect((longitude() as HTMLInputElement).value).toBe('106.701900');

    // Sai chỗ thì chọn kết quả khác.
    fireEvent.click(screen.getByRole('button', { name: 'Lê Thánh Tôn, Bến Thành' }));
    await waitFor(() => expect((latitude() as HTMLInputElement).value).toBe('10.773100'));
    expect(screen.queryByText('Không đúng chỗ? Chọn kết quả khác:')).toBeNull();
  });

  it('test_FR_SLT_62_find_address_not_found_keeps_coordinates', async () => {
    mocks.geocode.mockResolvedValue([]);
    const warning = vi.spyOn(message, 'warning');
    renderScreen(<LocationsPage />);
    await openEdit(0);
    fireEvent.click(screen.getByRole('button', { name: /Tìm trên bản đồ/ }));

    await waitFor(() =>
      expect(warning).toHaveBeenCalledWith(expect.stringMatching(/^Không tìm thấy địa chỉ này/)),
    );
    // Địa điểm đã có tọa độ thì giữ nguyên; trang dùng địa chỉ sẵn có để tra.
    expect(mocks.geocode).toHaveBeenCalledWith('Quận 1', 'vi');
    expect((latitude() as HTMLInputElement).value).toBe('10.770000');
  });
});
