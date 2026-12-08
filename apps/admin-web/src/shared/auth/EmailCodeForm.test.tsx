import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { I18nProvider } from '@/shared/i18n';
import { EmailCodeForm } from './EmailCodeForm';

const mockPost = vi.fn();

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
  vi.useRealTimers();
});

function renderForm(email = 'brand@parfum.vn', onVerified = vi.fn()) {
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <EmailCodeForm email={email} onVerified={onVerified} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { ...utils, onVerified };
}

function enterOtpCode(code: string) {
  const inputs = screen.getAllByRole('textbox');
  expect(inputs).toHaveLength(6);
  inputs.forEach((el, idx) => {
    fireEvent.input(el, { target: { value: code[idx]! } });
  });
}

describe('EmailCodeForm (FR-USR-07, ADR-0040)', () => {
  it('test_FR_USR_07_email_code_form_auto_submits_on_6_digits', async () => {
    mockPost.mockResolvedValue({
      data: undefined,
      response: new Response(null, { status: 204 }),
    });

    const { onVerified } = renderForm('contact@parfum.vn');
    expect(screen.getByText(/contact@parfum\.vn/)).toBeTruthy();

    enterOtpCode('123456');

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith('/auth/verify-email/code', {
      body: { email: 'contact@parfum.vn', code: '123456' },
    });
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it('test_FR_USR_07_email_code_form_shows_server_error', async () => {
    mockPost.mockResolvedValue({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Mã sai',
        details: { messageKey: 'auth.invalidVerificationCode' },
      },
      response: new Response(null, { status: 400 }),
    });

    const { onVerified } = renderForm('contact@parfum.vn');
    enterOtpCode('000000');

    expect(await screen.findByText('Mã xác minh không hợp lệ hoặc không đúng')).toBeTruthy();
    expect(onVerified).not.toHaveBeenCalled();
  });

  it('test_FR_USR_07_email_code_form_resend_starts_cooldown_countdown', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    mockPost.mockResolvedValue({
      data: undefined,
      response: new Response(null, { status: 204 }),
    });

    renderForm('contact@parfum.vn');
    const resendBtn = screen.getByRole('button', { name: 'Gửi lại mã' });
    fireEvent.click(resendBtn);

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith('/auth/verify-email/resend-code', {
      body: { email: 'contact@parfum.vn' },
    });

    const expectedSec = SPEC_CONSTRAINTS.EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC;
    const lockedBtn = await screen.findByRole('button', {
      name: new RegExp(`Gửi lại mã \\(${expectedSec}s\\)`),
    });
    expect((lockedBtn as HTMLButtonElement).disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(
      screen.getByRole('button', {
        name: new RegExp(`Gửi lại mã \\(${expectedSec - 1}s\\)`),
      }),
    ).toBeTruthy();
  });

  it('test_FR_USR_07_email_code_form_initial_cooldown_after_register', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <EmailCodeForm email="contact@parfum.vn" onVerified={vi.fn()} initialCooldownSec={60} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    // Vừa gửi mã lúc đăng ký: nút gửi lại khóa ngay, không gọi máy chủ.
    const btn = screen.getByRole('button', { name: /Gửi lại mã \(60s\)/ });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(btn);
    expect(mockPost).not.toHaveBeenCalled();
  });
});
