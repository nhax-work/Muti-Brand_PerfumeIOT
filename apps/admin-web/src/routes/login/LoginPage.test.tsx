import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/shared/api';
import { I18nProvider } from '@/shared/i18n';
import LoginPage from './LoginPage';

const mockLogin = vi.fn();
let signedOutElsewhere = false;

vi.mock('@/shared/auth', () => ({
  useAuth: () => ({ status: 'anonymous', login: mockLogin, signedOutElsewhere }),
}));

beforeAll(() => {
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
});

afterEach(() => {
  cleanup();
  mockLogin.mockReset();
  signedOutElsewhere = false;
});

function renderLogin(url = '/login') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/verify-email"
              element={<div data-testid="verify-route">Verify route</div>}
            />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('Màn hình đăng nhập (FR-USR-07, ADR-0040)', () => {
  it('test_FR_USR_07_login_page_prefills_email_from_query', () => {
    renderLogin('/login?email=brand%40parfum.vn');
    const emailInput = screen.getByLabelText('Email') as HTMLInputElement;
    expect(emailInput.value).toBe('brand@parfum.vn');
  });

  it('test_FR_AUTH_04_login_page_tells_why_tab_was_signed_out', () => {
    signedOutElsewhere = true;
    renderLogin();
    expect(screen.getByText(/Tab này đã đăng xuất vì có tab khác/)).toBeTruthy();
  });

  it('test_FR_USR_07_login_page_handles_email_not_verified_and_navigates_to_code_form', async () => {
    mockLogin.mockRejectedValue(
      new ApiRequestError(403, {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Email chưa được xác minh',
        details: { messageKey: 'auth.emailNotVerified' },
      }),
    );

    renderLogin('/login');

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'pending@parfum.vn' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), {
      target: { value: 'Password123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập vào bảng điều khiển' }));

    await waitFor(() => expect(mockLogin).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Email chưa được xác minh')).toBeTruthy();

    const goVerifyBtn = screen.getByRole('button', { name: 'Nhập mã xác minh' });
    fireEvent.click(goVerifyBtn);

    expect(await screen.findByTestId('verify-route')).toBeTruthy();
  });
});
