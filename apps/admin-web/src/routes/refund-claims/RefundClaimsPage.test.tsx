import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import RefundClaimsPage from './RefundClaimsPage';

const mockAssign = vi.fn();
let mockRoles = ['OPERATIONS_STAFF'];

vi.mock('@/shared/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/auth')>();
  return {
    ...actual,
    useAuth: () => ({ user: { id: 'ops-1', roles: mockRoles } }),
    useReauth: () => async () => 'reauth-token',
  };
});

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('@/shared/lookups', () => ({
  useNameLookups: () => ({
    userName: (id: string | null | undefined) => (id === 'ops-2' ? 'Trần Vận Hành' : '—'),
  }),
}));

let mockAssignedTo: string | null = null;
/** Phiếu không cần mã, chưa nối đơn (ADR-0052). */
let mockManual = false;
const mockLink = vi.fn();

const OVERDUE = {
  id: 'claim-1',
  source: 'KIOSK_QR',
  orderId: 'order-1',
  paymentReference: 'ORD-20261014-ABC123',
  status: 'OPEN',
  refundOrder: true,
  amount: '42000.0000',
  currency: 'VND',
  hasRefundAccount: true,
  assignedTo: null,
  assignedAt: null,
  payoutReference: null,
  resolutionNote: null,
  createdAt: '2026-10-12T03:00:00Z',
  closedAt: null,
  slaDueAt: '2026-10-13T03:00:00Z',
};

const CANDIDATE = {
  orderId: 'order-7',
  paymentReference: 'ORD-20261012-KHOP01',
  status: 'PAID',
  amount: '42000.0000',
  currency: 'VND',
  paidAt: '2026-10-12T02:50:00Z',
  productName: 'Rose Aurora',
  slotNumber: 2,
  machineSerial: 'M001',
  referenceMatched: true,
  claimable: true,
  hasClaim: false,
};

const DECLARATION = {
  machineSerial: 'M001',
  machineName: 'Máy sảnh A',
  incident: 'POWER_LOSS',
  paidAt: '2026-10-12T02:50:00Z',
  amount: '42000.0000',
  transferContent: 'ORD20261012KHOP01',
  product: null,
  description: null,
  candidates: [
    CANDIDATE,
    {
      ...CANDIDATE,
      orderId: 'order-8',
      paymentReference: 'ORD-20261012-DAXIT1',
      referenceMatched: false,
      claimable: false,
      status: 'DISPENSED',
    },
  ],
};

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    useRefundClaims: () => ({
      data: {
        items: [
          {
            ...OVERDUE,
            assignedTo: mockAssignedTo,
            ...(mockManual ? { source: 'MANUAL_FORM', orderId: null, paymentReference: null } : {}),
          },
        ],
        meta: { page: 1, pageSize: 20, total: 1 },
      },
      isLoading: false,
    }),
    // Phiếu ngoài trang danh sách đang xem.
    useRefundClaim: (id: string | null) => ({
      data: id === 'claim-9' ? { ...OVERDUE, id, code: 'KN-NGOAI-TRANG' } : undefined,
    }),
    useClaimDeclaration: () => ({ data: DECLARATION, isError: false }),
    useLinkOrder: () => ({ mutate: mockLink, isPending: false }),
    useAssignClaim: () => ({ mutate: mockAssign, isPending: false }),
  };
});

const mockCommandFor = vi.fn();

vi.mock('@/routes/orders/api', () => ({
  useOrderDispenseCommand: (orderId: string | undefined) => {
    mockCommandFor(orderId);
    return {
      isLoading: false,
      data: {
        status: 'FAILED',
        commandToken: 'cmd_2f8921c7',
        sentAt: '2026-10-12T02:58:00Z',
        acknowledgedAt: '2026-10-12T02:58:01Z',
        result: { success: false, failureCode: 'ACTUATOR_FAULT' },
      },
    };
  },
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
  mockAssign.mockReset();
  mockRoles = ['OPERATIONS_STAFF'];
  mockAssignedTo = null;
  mockManual = false;
  mockLink.mockReset();
});

function renderPage(entry = '/refund-claims') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter initialEntries={[entry]}>
          <RefundClaimsPage />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('Màn xử lý khiếu nại hoàn tiền (FR-ORD-20, FR-ORD-32)', () => {
  it('test_FR_ORD_32_claim_list_flags_overdue_without_exposing_account', () => {
    renderPage();
    expect(screen.getByText('ORD-20261014-ABC123')).toBeTruthy();
    expect(screen.getByText('42.000 VND')).toBeTruthy();
    expect(screen.getByText('Quá hạn xử lý')).toBeTruthy();
    expect(screen.getByText('Chưa phân công')).toBeTruthy();
  });

  it('test_FR_ORD_30_claim_list_shows_assignee_name_not_id', () => {
    mockRoles = ['PLATFORM_SUPER_ADMIN'];
    mockAssignedTo = 'ops-2';
    renderPage();
    expect(screen.getByText('Trần Vận Hành')).toBeTruthy();
    expect(screen.queryByText('ops-2')).toBeNull();
  });

  it('test_FR_ORD_20_operations_staff_takes_over_unassigned_claim', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết phiếu' }));
    // Chưa được phân công thì không có nút xem tài khoản hay ghi nhận hoàn tiền.
    expect(screen.queryByRole('button', { name: 'Xem tài khoản nhận tiền' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nhận việc' }));
    expect(mockAssign).toHaveBeenCalledWith(
      { id: 'claim-1', assigneeId: 'ops-1' },
      expect.any(Object),
    );
  });

  it('test_FR_ORD_30_super_admin_cannot_assign_or_take_over', () => {
    mockRoles = ['PLATFORM_SUPER_ADMIN'];
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết phiếu' }));
    // ADR-0066: phiếu tự giao người phụ trách máy; Super Admin không giao thủ công.
    expect(screen.queryByRole('button', { name: 'Nhận việc' })).toBeNull();
    expect(screen.queryByText('Phân công cho')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xem tài khoản nhận tiền' })).toBeNull();
  });

  it('test_FR_ORD_20_notification_link_opens_claim_outside_current_page', () => {
    renderPage('/refund-claims?id=claim-9');
    expect(screen.getByText('KN-NGOAI-TRANG')).toBeTruthy();
  });

  it('test_FR_ORD_20_claim_detail_shows_dispense_command_of_order', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết phiếu' }));
    // Người xử lý đối chiếu kết quả máy báo về của đúng đơn bị khiếu nại.
    expect(mockCommandFor).toHaveBeenCalledWith('order-1');
    expect(screen.getByText('(Dữ liệu từ máy)')).toBeTruthy();
    expect(screen.getByText('cmd_2f8921c7')).toBeTruthy();
    expect(screen.getByText('Thất bại: Bơm xịt gặp sự cố')).toBeTruthy();
  });

  it('test_FR_ORD_42_staff_links_order_before_payout', async () => {
    mockManual = true;
    mockAssignedTo = 'ops-1';
    renderPage();
    expect(screen.getByText('Chưa chọn đơn')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết phiếu' }));

    // Chưa nối đơn thì chưa ghi nhận hoàn tiền được, nhưng thấy điều khách khai.
    expect(screen.queryByRole('button', { name: 'Ghi nhận đã chuyển khoản' })).toBeNull();
    expect(
      screen.getByText('Chọn đơn của khách ở trên trước khi ghi nhận hoàn tiền.'),
    ).toBeTruthy();
    expect(screen.getByText('Máy mất điện hoặc tắt màn hình')).toBeTruthy();

    // Đơn đã xịt xong không có nút chọn.
    const buttons = screen.getAllByRole('button', { name: 'Chọn đơn này' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Chọn đơn này' })).toHaveLength(2),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Chọn đơn này' })[1]!);
    expect(mockLink).toHaveBeenCalledWith(
      { id: 'claim-1', orderId: 'order-7' },
      expect.any(Object),
    );
  });

  it('test_FR_ORD_42_only_assignee_can_choose_order', () => {
    mockManual = true;
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết phiếu' }));
    expect(screen.getByText('ORD-20261012-KHOP01')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Chọn đơn này' })).toBeNull();
  });
});
