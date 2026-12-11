import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen, tableRow } from '@/test-utils';
import BrandComplaintsPage from './BrandComplaintsPage';

const SUPER_ADMIN = { id: 'sa', brandId: null as string | null, roles: ['PLATFORM_SUPER_ADMIN'] };
const BRAND_ADMIN = { id: 'ba', brandId: 'b-1' as string | null, roles: ['BRAND_ADMIN'] };
let mockUser = SUPER_ADMIN;
vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: mockUser }),
}));
vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/routes/brand-payouts/api', () => ({
  useBrandNames: () => ({ data: { items: [{ id: 'b-1', name: 'Maison Aurore' }] } }),
}));

const OPEN = {
  id: 'c-1',
  complaintNumber: 12,
  brandId: 'b-1',
  brandName: 'Maison Aurore',
  category: 'MACHINE',
  subject: 'Slot 3 không bán được',
  referenceText: 'HD-0001',
  status: 'OPEN',
  lastMessageAt: '2026-12-08T03:00:00Z',
  closedAt: null,
  createdAt: '2026-12-08T03:00:00Z',
};
const DETAIL = {
  ...OPEN,
  messages: [
    {
      id: 'm-1',
      authorSide: 'BRAND',
      authorName: 'Lan',
      body: 'Từ chiều qua slot 3 báo lỗi.',
      createdAt: '2026-12-08T03:00:00Z',
    },
    {
      id: 'm-2',
      authorSide: 'PLATFORM',
      authorName: null,
      body: 'Kỹ thuật đang tới máy.',
      createdAt: '2026-12-08T04:00:00Z',
    },
  ],
};
let mockDetail: Record<string, unknown> = DETAIL;

const mockCreate = vi.fn().mockResolvedValue({ ...DETAIL, id: 'c-2' });
const mockReply = vi.fn().mockResolvedValue(DETAIL);
const mockClose = vi.fn().mockResolvedValue({ ...DETAIL, status: 'CLOSED' });
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useBrandComplaints: () => ({
    isLoading: false,
    data: { items: [OPEN], meta: { page: 1, pageSize: 20, total: 1 } },
  }),
  useBrandComplaint: (id: string | null) => ({
    isLoading: false,
    data: id ? mockDetail : undefined,
  }),
  useCreateBrandComplaint: () => ({ mutateAsync: mockCreate, isPending: false }),
  useReplyBrandComplaint: () => ({ mutateAsync: mockReply, isPending: false }),
  useCloseBrandComplaint: () => ({ mutateAsync: mockClose, isPending: false }),
}));

/** Mở một ô chọn antd rồi bấm lựa chọn theo nhãn. */
async function pick(combobox: HTMLElement, label: string) {
  fireEvent.mouseDown(combobox);
  await waitFor(() =>
    expect(
      [...document.querySelectorAll('.ant-select-item-option-content')].some(
        (el) => el.textContent === label,
      ),
    ).toBe(true),
  );
  const option = [...document.querySelectorAll('.ant-select-item-option-content')]
    .reverse()
    .find((el) => el.textContent === label)!;
  fireEvent.click(option);
}

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockUser = SUPER_ADMIN;
  mockDetail = DETAIL;
});

describe('BrandComplaintsPage (FR-BND-12..14, ADR-0039)', () => {
  it('test_FR_BND_12_brand_sends_complaint_and_sees_payout_hint', async () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<BrandComplaintsPage />);
    expect(screen.queryByRole('columnheader', { name: 'Thương hiệu' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Gửi khiếu nại/ }));
    const dialog = await screen.findByRole('dialog');
    const combos = dialog.querySelectorAll<HTMLElement>('[role="combobox"]');
    await pick(combos[0]!, 'Chi trả doanh thu');
    expect(await screen.findByText(/chỉ cách đó hoãn việc chuyển tiền/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Slot số 3 ở Vincom/), {
      target: { value: '  Hỏi lịch chi trả  ' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Mô tả việc gì xảy ra/), {
      target: { value: 'Kỳ 11 khi nào chuyển?' },
    });
    const buttons = screen.getAllByRole('button', { name: /Gửi khiếu nại/ });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith({
        category: 'PAYOUT',
        subject: 'Hỏi lịch chi trả',
        message: 'Kỳ 11 khi nào chuyển?',
      }),
    );
  });

  it('test_FR_BND_14_platform_sees_brand_column_and_cannot_open_complaint', () => {
    renderScreen(<BrandComplaintsPage />);
    expect(screen.getByRole('columnheader', { name: 'Thương hiệu' })).toBeTruthy();
    expect(screen.getAllByText('Maison Aurore').length).toBeGreaterThan(0);
    expect(screen.getByText('#12')).toBeTruthy();
    // Nhãn trạng thái có cả ở chip lọc lẫn trong bảng: kiểm trong bảng.
    expect(within(tableRow('#12')).getByText('Chờ nền tảng trả lời')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Gửi khiếu nại/ })).toBeNull();
  });

  it('test_FR_BND_13_platform_replies_and_closes_from_drawer', async () => {
    renderScreen(<BrandComplaintsPage />);
    fireEvent.click(screen.getByText('Chi tiết'));
    expect(await screen.findByText('Từ chiều qua slot 3 báo lỗi.')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Nhập tin nhắn'), {
      target: { value: 'Đã thay nút, mời kiểm tra lại.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi tin nhắn' }));
    await waitFor(() =>
      expect(mockReply).toHaveBeenCalledWith({ id: 'c-1', body: 'Đã thay nút, mời kiểm tra lại.' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đóng phiếu' }));
    const confirm = await screen.findAllByRole('button', { name: 'Đóng phiếu' });
    fireEvent.click(confirm[confirm.length - 1]!);
    await waitFor(() => expect(mockClose).toHaveBeenCalledWith('c-1'));
  });

  it('test_FR_BND_13_brand_sees_platform_as_scentstation_and_closed_ticket_has_no_reply_box', async () => {
    mockUser = BRAND_ADMIN;
    mockDetail = { ...DETAIL, status: 'CLOSED', closedAt: '2026-12-08T05:00:00Z' };
    renderScreen(<BrandComplaintsPage />);
    fireEvent.click(screen.getByText('Chi tiết'));

    expect(await screen.findByText('ScentStation')).toBeTruthy();
    expect(screen.getByText('Lan · Maison Aurore')).toBeTruthy();
    expect(screen.getByText(/Phiếu đã đóng lúc/)).toBeTruthy();
    expect(screen.queryByPlaceholderText('Nhập tin nhắn')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đóng phiếu' })).toBeNull();
  });
});
