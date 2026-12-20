import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/shared/api';
import { formatDateTime } from '@/shared/format';
import { installDomStubs, renderScreen } from '@/test-utils';
import MyAgreementPage from './MyAgreementPage';

let mockRoles: string[] = ['BRAND_ADMIN'];
vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: { id: 'u-1', roles: mockRoles } }),
}));

const ACCEPTED_AT = '2026-12-01T03:00:00Z';
const current = (acceptance: { id: string; acceptedAt: string } | null) => ({
  data: {
    agreement: {
      id: 'agreement-1',
      version: '2.0',
      title: 'Hợp đồng dịch vụ ScentStation',
      content: 'Nội dung điều khoản thuê slot',
      contentHash: 'a'.repeat(64),
      isCurrent: true,
      publishedAt: '2026-11-20T03:00:00Z',
      createdAt: '2026-11-19T03:00:00Z',
    },
    acceptance,
  },
  error: null,
});

let mockQuery: { data?: unknown; error: unknown };
vi.mock('@/shared/agreement/api', () => ({
  useCurrentAgreement: () => mockQuery,
  useAcceptAgreement: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const ACCEPT_BUTTON = 'Xem và đồng ý hợp đồng';

beforeAll(installDomStubs);
beforeEach(() => {
  mockRoles = ['BRAND_ADMIN'];
  mockQuery = current({ id: 'acc-1', acceptedAt: ACCEPTED_AT });
});
afterEach(cleanup);

describe('MyAgreementPage', () => {
  it('test_FR_SLT_49_brand_reviews_accepted_agreement', () => {
    renderScreen(<MyAgreementPage />);

    expect(screen.getByText('Nội dung điều khoản thuê slot')).toBeTruthy();
    expect(screen.getByText(formatDateTime(ACCEPTED_AT))).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACCEPT_BUTTON })).toBeNull();
  });

  it('test_FR_SLT_49_brand_accepts_pending_agreement_from_page', () => {
    mockQuery = current(null);
    renderScreen(<MyAgreementPage />);

    expect(screen.getByText('Nội dung điều khoản thuê slot')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ACCEPT_BUTTON }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('test_FR_SLT_49_brand_downloads_agreement_docx', () => {
    const createUrl = vi.fn(() => 'blob:agreement');
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    let fileName = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      fileName = this.download;
    });
    renderScreen(<MyAgreementPage />);

    fireEvent.click(screen.getByRole('button', { name: /Tải hợp đồng/ }));

    expect(fileName).toBe('Hợp đồng dịch vụ ScentStation (2.0).docx');
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith('blob:agreement');
    click.mockRestore();
  });

  it('test_FR_SLT_49_no_published_agreement_shows_empty_state', () => {
    mockQuery = {
      error: new ApiRequestError(404, { code: 'NOT_FOUND', message: 'x' } as never),
    };
    renderScreen(<MyAgreementPage />);

    expect(screen.getByText('Nền tảng chưa công bố hợp đồng khung nào.')).toBeTruthy();
  });

  it('lỗi mạng hiện thông báo lỗi, không báo nhầm là chưa có hợp đồng', () => {
    mockQuery = { error: new ApiRequestError(0, null) };
    renderScreen(<MyAgreementPage />);

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Nền tảng chưa công bố hợp đồng khung nào.')).toBeNull();
  });

  it('vai trò nền tảng không mở được trang này', () => {
    mockRoles = ['PLATFORM_SUPER_ADMIN'];
    renderScreen(<MyAgreementPage />);

    expect(screen.queryByText('Nội dung điều khoản thuê slot')).toBeNull();
  });
});
