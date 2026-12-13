/**
 * Tiện ích test giao diện: jsdom thiếu `matchMedia` và `ResizeObserver` mà antd cần, và mọi màn
 * hình cần QueryClient + I18nProvider + router. Chỉ dùng trong `*.test.tsx`.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PropsWithChildren, ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { message, notification } from 'antd';
import { I18nProvider } from '@/shared/i18n';

export function installDomStubs(): void {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

  message.success = vi.fn().mockReturnValue(() => {});
  message.error = vi.fn().mockReturnValue(() => {});
  message.warning = vi.fn().mockReturnValue(() => {});
  message.info = vi.fn().mockReturnValue(() => {});
  message.open = vi.fn().mockReturnValue(() => {});

  notification.success = vi.fn();
  notification.error = vi.fn();
  notification.warning = vi.fn();
  notification.info = vi.fn();
  notification.open = vi.fn();
}

export function renderScreen(ui: ReactElement, path = '/') {
  const client = new QueryClient();
  return render(ui, {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>
        <I18nProvider>
          <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>
    ),
  });
}

/** Dòng bảng chứa chữ `rowText` (mã phiếu, tên máy…). */
export function tableRow(rowText: string | RegExp): HTMLElement {
  const row = screen.getByText(rowText).closest('tr');
  if (!row) throw new Error(`Không thấy dòng bảng chứa ${String(rowText)}`);
  return row;
}

/** Mở menu ⋮ (shared/table/RowActions) của một dòng; trả về menu để tìm mục thao tác. */
export async function openRowMenu(rowText: string | RegExp): Promise<HTMLElement> {
  // Tìm theo thuộc tính, không theo role: `getByRole` tính style từng phần tử, trên màn nhiều CSS-in-JS
  // (Kho) mất hàng chục giây.
  const button = tableRow(rowText).querySelector<HTMLElement>('button[aria-label="Thao tác khác"]');
  if (!button) throw new Error(`Dòng ${String(rowText)} không có nút ⋮`);
  fireEvent.click(button);
  return waitFor(() => {
    const menus = document.querySelectorAll<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    if (menus.length === 0) throw new Error('Menu ⋮ chưa mở');
    return menus[menus.length - 1]!;
  });
}

/** Mở menu ⋮ của một dòng rồi bấm mục `action`. */
export async function clickRowAction(rowText: string | RegExp, action: string | RegExp) {
  const menu = await openRowMenu(rowText);
  // Tên của mục gồm cả nhãn biểu tượng (`check-circle Checklist…`), nên so khớp một phần.
  const name =
    typeof action === 'string' ? new RegExp(action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : action;
  fireEvent.click(within(menu).getByRole('menuitem', { name }));
}
