import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import { installDomStubs } from '@/test-utils';
import { RouteError } from './RouteError';

const reload = vi.fn();

function renderFailingRoute(error: Error) {
  const router = createMemoryRouter([
    {
      path: '/',
      errorElement: <RouteError />,
      lazy: () => Promise.reject(error),
    },
  ]);
  return render(
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>,
  );
}

beforeAll(installDomStubs);
beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RouteError', () => {
  it('chunk của bản deploy trước không còn: tự tải lại trang', async () => {
    renderFailingRoute(new TypeError('Failed to fetch dynamically imported module: /assets/a.js'));

    expect(
      await screen.findByText('Hệ thống vừa được cập nhật', undefined, { timeout: 5000 }),
    ).toBeTruthy();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('vừa tự tải lại mà vẫn lỗi: không lặp, hiện nút tải lại', async () => {
    sessionStorage.setItem('scentstation.staleBuildReloadAt', String(Date.now()));
    renderFailingRoute(new TypeError('Failed to fetch dynamically imported module: /assets/a.js'));

    expect(
      await screen.findByText('Không mở được trang này', undefined, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tải lại trang/ })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it('lỗi khác: hiện thông báo thay cho màn hình lỗi mặc định, không tự tải lại', async () => {
    renderFailingRoute(new Error('boom'));

    expect(
      await screen.findByText('Không mở được trang này', undefined, { timeout: 5000 }),
    ).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});
