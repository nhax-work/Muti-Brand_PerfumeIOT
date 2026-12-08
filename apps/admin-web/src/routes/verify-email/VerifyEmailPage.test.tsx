import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import VerifyEmailPage from './VerifyEmailPage';

const mockPost = vi.fn();
const mockReloadUser = vi.fn().mockResolvedValue(undefined);

vi.mock('@/shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/auth')>();
  return {
    ...actual,
    useAuth: () => ({ reloadUser: mockReloadUser }),
  };
});

vi.mock('@/shared/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api')>();
  return { ...actual, api: { POST: (...args: unknown[]) => mockPost(...args) } };
});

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
  mockPost.mockReset();
  mockReloadUser.mockClear();
});

function renderPage(url: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/login" element={<div data-testid="login-route">Login</div>} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('Màn hình xác minh email (FR-USR-07, ADR-0040)', () => {
  it('test_FR_USR_07_verify_email_page_warns_when_params_missing', () => {
    renderPage('/verify-email');
    expect(
      screen.getByText(
        'Không tìm thấy địa chỉ email cần xác minh. Vui lòng quay lại trang đăng nhập.',
      ),
    ).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('test_FR_USR_07_verify_email_page_shows_code_form_for_email_query', async () => {
    mockPost.mockResolvedValue({
      data: undefined,
      response: new Response(null, { status: 204 }),
    });

    renderPage('/verify-email?email=brand%40parfum.vn');
    expect(screen.getByText(/brand@parfum\.vn/)).toBeTruthy();

    const otpInputs = screen.getAllByRole('textbox');
    expect(otpInputs).toHaveLength(6);
    otpInputs.forEach((el, idx) => {
      fireEvent.input(el, { target: { value: '654321'[idx]! } });
    });

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith('/auth/verify-email/code', {
      body: { email: 'brand@parfum.vn', code: '654321' },
    });

    expect(await screen.findByText('Email đã được xác minh')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByTestId('login-route')).toBeTruthy();
  });

  it('test_FR_USR_07_verify_email_page_legacy_token_calls_api_and_shows_success', async () => {
    mockPost.mockResolvedValue({
      data: undefined,
      response: new Response(null, { status: 204 }),
    });

    renderPage('/verify-email?token=valid-token-123456');

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith('/auth/verify-email', {
      body: { token: 'valid-token-123456' },
    });

    expect(await screen.findByText('Email đã được xác minh')).toBeTruthy();
    expect(mockReloadUser).toHaveBeenCalledTimes(1);
  });

  it('test_FR_USR_07_verify_email_page_legacy_token_handles_failure', async () => {
    mockPost.mockResolvedValue({
      error: { code: 'VALIDATION_ERROR', message: 'Mã xác minh email đã hết hạn' },
      response: new Response(null, { status: 400 }),
    });

    renderPage('/verify-email?token=expired-token-123456');

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Xác minh email thất bại')).toBeTruthy();
    expect(mockReloadUser).not.toHaveBeenCalled();
  });
});
