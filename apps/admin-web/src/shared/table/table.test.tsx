import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { RowActions } from './RowActions';
import { StatusChips } from './StatusChips';

beforeAll(installDomStubs);
afterEach(cleanup);

const MORE = 'button[aria-label="Thao tác khác"]';

async function openMenu(): Promise<HTMLElement> {
  fireEvent.click(document.querySelector(MORE)!);
  return waitFor(() => {
    const menu = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    if (!menu) throw new Error('menu chưa mở');
    return menu;
  });
}

describe('RowActions', () => {
  it('nút chính hiện sẵn, thao tác phụ nằm trong ⋮, thao tác không áp dụng thì ẩn', async () => {
    const view = vi.fn();
    const edit = vi.fn();
    renderScreen(
      <RowActions
        primary={{ key: 'view', label: 'Chi tiết', onClick: view }}
        actions={[
          { key: 'edit', label: 'Sửa', onClick: edit },
          { key: 'hidden', label: 'Ẩn đi', visible: false, onClick: vi.fn() },
        ]}
      />,
    );
    fireEvent.click(screen.getByText('Chi tiết'));
    expect(view).toHaveBeenCalled();

    const menu = await openMenu();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((el) => el.textContent),
    ).toEqual(['Sửa']);
    fireEvent.click(within(menu).getByText('Sửa'));
    expect(edit).toHaveBeenCalled();
  });

  it('không còn thao tác phụ nào thì không có nút ⋮', () => {
    renderScreen(
      <RowActions
        primary={{ key: 'view', label: 'Chi tiết', onClick: vi.fn() }}
        actions={[{ key: 'x', label: 'X', visible: false, onClick: vi.fn() }]}
      />,
    );
    expect(document.querySelector(MORE)).toBeNull();
  });

  it('thao tác có confirm hỏi lại trước khi chạy', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      <RowActions
        actions={[
          {
            key: 'remove',
            label: 'Vô hiệu hóa',
            danger: true,
            confirm: { title: 'Vô hiệu hóa tài khoản này?' },
            onClick: remove,
          },
        ]}
      />,
    );
    fireEvent.click(within(await openMenu()).getByText('Vô hiệu hóa'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Vô hiệu hóa tài khoản này?')).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Vô hiệu hóa' }));
    await waitFor(() => expect(remove).toHaveBeenCalled());
  });
});

describe('StatusChips', () => {
  it('chip "Tất cả" đứng đầu, chip đang chọn có aria-pressed, bấm chip đổi bộ lọc', () => {
    const onChange = vi.fn();
    renderScreen(
      <StatusChips
        value="OPEN"
        onChange={onChange}
        allCount={5}
        options={[
          { value: 'OPEN', label: 'Mới mở', count: 2 },
          { value: 'CLOSED', label: 'Đã đóng', count: 3 },
        ]}
      />,
    );
    const group = screen.getByRole('group', { name: 'Lọc theo trạng thái' });
    const chips = within(group).getAllByRole('button');
    expect(chips.map((b) => b.textContent)).toEqual(['Tất cả5', 'Mới mở2', 'Đã đóng3']);
    expect(chips[1]!.getAttribute('aria-pressed')).toBe('true');
    expect(chips[0]!.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(chips[0]!);
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    fireEvent.click(chips[2]!);
    expect(onChange).toHaveBeenLastCalledWith('CLOSED');
  });
});
