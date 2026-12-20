import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, openRowMenu, renderScreen } from '@/test-utils';
import UsersPage from './UsersPage';

vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: { id: 'sa-1', brandId: null, roles: ['PLATFORM_SUPER_ADMIN'] } }),
}));
vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const user = (id: string, extra: Record<string, unknown>) => ({
  id,
  email: `${id}@x.local`,
  fullName: id,
  status: 'ACTIVE',
  roles: ['OPERATIONS_STAFF'],
  brandId: null,
  createdAt: '2026-10-01T00:00:00Z',
  ...extra,
});

const mockCreate = vi.fn().mockResolvedValue({
  ...user('new-admin', { roles: ['BRAND_ADMIN'] }),
  temporaryPassword: 'Tmp-Secret-123456',
});
const mockReset = vi.fn().mockResolvedValue({ temporaryPassword: 'Reset-999999999' });

vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useUsers: () => ({
    data: {
      items: [
        user('sa-1', { roles: ['PLATFORM_SUPER_ADMIN'], fullName: 'Tôi' }),
        user('ops-1', { fullName: 'Nhân viên A' }),
      ],
      meta: { page: 1, pageSize: 20, total: 2 },
    },
    isLoading: false,
  }),
  useBrandOptions: () => ({ data: { items: [{ id: 'b-1', name: 'Maison Aurore' }] } }),
  useCreateUser: () => ({ mutateAsync: mockCreate, isPending: false }),
  useDisableUser: () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined) }),
  useResetPassword: () => ({ mutateAsync: mockReset }),
}));

beforeAll(installDomStubs);
afterEach(cleanup);

describe('UsersPage (FR-USR-01 ÷ 05)', () => {
  it('chỉ cho tạo nhân viên vận hành / kho (không có Super Admin hay Brand Admin), rồi hiện mật khẩu tạm đúng một lần', async () => {
    renderScreen(<UsersPage />);
    fireEvent.click(screen.getByText('Thêm tài khoản'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Họ tên'), {
      target: { value: 'Nhân viên kho B' },
    });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'inv-b@x.local' },
    });

    // Mở dropdown vai trò: chỉ có Nhân viên vận hành và Nhân viên kho.
    fireEvent.mouseDown(within(dialog).getByRole('combobox'));
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'Nhân viên vận hành' })).toBeTruthy();
    expect(within(listbox).getByRole('option', { name: 'Nhân viên kho' })).toBeTruthy();
    expect(within(listbox).queryByRole('option', { name: 'Quản trị nền tảng' })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: 'Quản trị thương hiệu' })).toBeNull();

    const dropdown = document.querySelector<HTMLElement>('.ant-select-dropdown')!;
    fireEvent.click(within(dropdown).getByText('Nhân viên kho'));

    // FR-USR-08: thiếu CCCD thì không gửi.
    fireEvent.click(within(dialog).getByText('Tạo tài khoản'));
    expect(await within(dialog).findByText('Cần xác nhận nhân viên đã đồng ý')).toBeTruthy();
    expect(mockCreate).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Số CCCD'), {
      target: { value: '001203456789' },
    });
    fireEvent.change(within(dialog).getByLabelText('Họ tên trên CCCD'), {
      target: { value: 'NGUYEN VAN B' },
    });
    const front = new File(['f'], 'front.png', { type: 'image/png' });
    const back = new File(['b'], 'back.png', { type: 'image/png' });
    const [frontInput, backInput] = Array.from(
      dialog.querySelectorAll<HTMLInputElement>('input[type="file"]'),
    );
    fireEvent.change(frontInput!, { target: { files: [front] } });
    fireEvent.change(backInput!, { target: { files: [back] } });
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByText('Tạo tài khoản'));
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith({
        email: 'inv-b@x.local',
        fullName: 'Nhân viên kho B',
        role: 'INVENTORY_STAFF',
        identity: { idNumber: '001203456789', idFullName: 'NGUYEN VAN B', front, back },
      }),
    );
    expect(await screen.findByText('Tmp-Secret-123456')).toBeTruthy();
  });

  it('không có thao tác trên chính tài khoản đang đăng nhập', async () => {
    renderScreen(<UsersPage />);
    const myRow = screen.getByText('Tôi').closest('tr')!;
    expect(myRow.querySelector('button[aria-label="Thao tác khác"]')).toBeNull();
    const menu = await openRowMenu('Nhân viên A');
    expect(within(menu).getByText('Vô hiệu hóa')).toBeTruthy();
    // Tài khoản cũ chưa có CCCD: gắn cờ và cho bổ sung.
    expect(screen.getByText('Thiếu CCCD')).toBeTruthy();
    expect(within(menu).getByText('Bổ sung CCCD')).toBeTruthy();
    expect(within(menu).queryByText('Xem CCCD')).toBeNull();
  });
});
