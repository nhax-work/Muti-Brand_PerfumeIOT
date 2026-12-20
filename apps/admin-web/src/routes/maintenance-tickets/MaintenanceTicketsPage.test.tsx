import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clickRowAction, installDomStubs, openRowMenu, renderScreen } from '@/test-utils';
import MaintenanceTicketsPage from './MaintenanceTicketsPage';
import type { MaintenanceTicket } from './api';

vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const mockTickets: MaintenanceTicket[] = [
  {
    id: 'ticket-1',
    machineId: 'mch-1',
    ticketNumber: 'MNT-20261026-0001',
    category: 'Vòi xịt nghẹt',
    severity: 'WARNING',
    priority: 'HIGH',
    status: 'OPEN',
    assignedTo: null,
    dueAt: '2026-10-27T10:00:00Z',
    diagnosis: null,
    correctiveAction: null,
    replacementParts: null,
    postTestResult: null,
    postTestedAt: null,
    resolvedAt: null,
    closedAt: null,
    createdAt: '2026-10-26T08:00:00Z',
  },
  {
    id: 'ticket-2',
    machineId: 'mch-1',
    ticketNumber: 'MNT-20261026-0002',
    category: 'Cảm biến nắp máy',
    severity: 'CRITICAL',
    priority: 'CRITICAL',
    status: 'POST_TEST',
    assignedTo: 'user-tech-1',
    dueAt: '2026-10-26T18:00:00Z',
    diagnosis: 'Hỏng công tắc hành trình',
    correctiveAction: 'Thay mới công tắc',
    replacementParts: ['Công tắc hành trình Omron'],
    postTestResult: null,
    postTestedAt: null,
    resolvedAt: '2026-10-26T09:30:00Z',
    closedAt: null,
    createdAt: '2026-10-26T07:00:00Z',
  },
  {
    id: 'ticket-3',
    machineId: 'mch-1',
    ticketNumber: 'MNT-20261205-0003',
    category: 'WARRANTY',
    severity: 'HIGH',
    priority: 'HIGH',
    status: 'IN_PROGRESS',
    assignedTo: 'user-tech-1',
    dueAt: null,
    diagnosis: null,
    correctiveAction: null,
    replacementParts: null,
    postTestResult: null,
    postTestedAt: null,
    resolvedAt: null,
    closedAt: null,
    warrantyProvider: 'Công ty Bơm Việt',
    warrantyReference: null,
    createdAt: '2026-12-05T07:00:00Z',
  },
];

const mockMutation = () => ({
  mutateAsync: vi.fn().mockResolvedValue({}),
  isPending: false,
});
const mockPostTest = vi.fn().mockResolvedValue({});
const mockStart = vi.fn().mockResolvedValue({});
const mockWarranty = vi.fn().mockResolvedValue({});

vi.mock('./api', () => ({
  useMaintenanceTickets: () => ({
    data: { items: mockTickets, meta: { total: 2, page: 1, pageSize: 15 } },
    isLoading: false,
    refetch: vi.fn(),
  }),
  useMaintenanceTicket: () => ({
    data: mockTickets[0],
    isLoading: false,
  }),
  useMaintenanceActivities: () => ({
    data: [
      {
        id: 'act-1',
        ticketId: 'ticket-1',
        actorId: 'admin-1',
        activityType: 'CREATED',
        notes: 'Khởi tạo từ cảnh báo',
        metadata: null,
        createdAt: '2026-10-26T08:00:00Z',
      },
    ],
    isLoading: false,
  }),
  useCreateMaintenanceTicket: () => mockMutation(),
  useAssignMaintenanceTicket: () => mockMutation(),
  useResolveMaintenanceTicket: () => mockMutation(),
  useStartMaintenanceTicket: () => ({ mutateAsync: mockStart, isPending: false }),
  useSubmitPostTest: () => ({ mutateAsync: mockPostTest, isPending: false }),
  useUploadMaintenanceEvidence: () => mockMutation(),
  useSendTicketToWarranty: () => ({ mutateAsync: mockWarranty, isPending: false }),
}));

vi.mock('@/shared/lookups', () => ({
  useAssignableStaff: () => ({
    options: [{ value: 'ops-1', label: 'Trần Vận Hành' }],
    loading: false,
  }),
}));

let mockReconciliation: {
  slotId: string;
  slotNumber: number;
  systemHasBottle: boolean;
  reportedPresence: 'PRESENT' | 'ABSENT' | 'UNKNOWN';
}[] = [];
vi.mock('@/routes/machines/api', () => ({
  useSlotReconciliation: () => ({ data: mockReconciliation, isLoading: false }),
  useMachines: () => ({
    data: {
      items: [{ id: 'mch-1', displayName: 'Kiosk Vincom', serialNumber: 'SN-001' }],
      meta: { total: 1, page: 1, pageSize: 200 },
    },
    isLoading: false,
  }),
}));

let mockRoles = ['PLATFORM_SUPER_ADMIN'];
vi.mock('@/shared/auth', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', roles: mockRoles, permissions: ['maintenance.handle', 'machine.test'] },
  }),
}));
beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  mockRoles = ['PLATFORM_SUPER_ADMIN'];
});

describe('MaintenanceTicketsPage (FR-MNT-01 ÷ 03, 10, 11, 14)', () => {
  it('Ops không thấy phân công, phiếu chưa mở không có xử lý; Admin được phân công', async () => {
    mockRoles = ['OPERATIONS_STAFF'];
    renderScreen(<MaintenanceTicketsPage />);
    const menu = await openRowMenu('MNT-20261026-0001');
    expect(within(menu).queryByText('Phân công')).toBeNull();
    expect(within(menu).queryByText('Xử lý')).toBeNull();
    expect(within(menu).getByText('Mở phiếu tại máy')).toBeTruthy();
    cleanup();
    mockRoles = ['PLATFORM_SUPER_ADMIN'];
    renderScreen(<MaintenanceTicketsPage />);
    expect(within(await openRowMenu('MNT-20261026-0001')).getByText('Phân công')).toBeTruthy();
    expect(within(await openRowMenu('MNT-20261205-0003')).getByText('Xử lý')).toBeTruthy();
  });
  it('hiển thị danh sách phiếu bảo trì kèm mã phiếu, máy và trạng thái', () => {
    renderScreen(<MaintenanceTicketsPage />);

    expect(screen.getByText('MNT-20261026-0001')).toBeTruthy();
    expect(screen.getByText('MNT-20261026-0002')).toBeTruthy();
    // Tên máy và số serial nằm hai dòng trong cùng ô.
    expect(screen.getAllByText('SN-001').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Vòi xịt nghẹt')).toBeTruthy();
    expect(screen.getByText('Cảm biến nắp máy')).toBeTruthy();
  });

  it('test_FR_MNT_11_post_maintenance_checklist: phiếu POST_TEST phải tích đủ 4 bước mới gửi được', async () => {
    renderScreen(<MaintenanceTicketsPage />);
    await clickRowAction('MNT-20261026-0002', 'Test máy & checklist');
    const confirm = await screen.findByRole('dialog');
    const next = within(confirm).getByRole('button', {
      name: 'Đã test — Tiếp tục checklist',
    }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    expect(screen.queryByText('Cần hoàn thành và tích đủ các bước kiểm tra')).toBeNull();
    fireEvent.click(within(confirm).getByRole('checkbox'));
    fireEvent.click(next);

    const dialog = await screen.findByRole('dialog');
    const steps = within(dialog).getAllByRole('checkbox');
    expect(steps).toHaveLength(4);
    fireEvent.click(within(dialog).getAllByRole('radio')[0]!);
    const submit = within(dialog).getByRole('button', { name: 'OK' });

    steps.slice(0, 3).forEach((step) => fireEvent.click(step));
    fireEvent.click(submit);
    expect(
      await within(dialog).findByText('Cần hoàn thành và tích đủ các bước kiểm tra'),
    ).toBeTruthy();
    expect(mockPostTest).not.toHaveBeenCalled();

    fireEvent.click(steps[3]!);
    fireEvent.click(submit);
    await waitFor(() =>
      expect(mockPostTest).toHaveBeenCalledWith({
        id: 'ticket-2',
        body: {
          machineTestConfirmed: true,
          checklistCompleted: true,
          result: 'PASS',
          notes: undefined,
        },
      }),
    );
  });

  it('test_FR_MNT_21_pass_requires_bottles_present: công tắc chưa thấy bình thì không cho đạt', async () => {
    mockReconciliation = [
      { slotId: 's-1', slotNumber: 1, systemHasBottle: true, reportedPresence: 'PRESENT' },
      { slotId: 's-2', slotNumber: 2, systemHasBottle: true, reportedPresence: 'ABSENT' },
      { slotId: 's-3', slotNumber: 3, systemHasBottle: false, reportedPresence: 'ABSENT' },
    ];
    try {
      renderScreen(<MaintenanceTicketsPage />);
      await clickRowAction('MNT-20261026-0002', 'Test máy & checklist');
      const confirm = await screen.findByRole('dialog');
      fireEvent.click(within(confirm).getByRole('checkbox'));
      fireEvent.click(
        within(confirm).getByRole('button', { name: 'Đã test — Tiếp tục checklist' }),
      );

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/Công tắc bình chưa thấy bình ở slot #2\./)).toBeTruthy();
      // Slot 3 không có chai theo hệ thống: không nằm trong danh sách kiểm.
      expect(within(dialog).queryByText(/^#3 ·/)).toBeNull();
      within(dialog)
        .getAllByRole('checkbox')
        .forEach((step) => fireEvent.click(step));
      fireEvent.click(within(dialog).getAllByRole('radio')[0]!);
      const submit = within(dialog).getByRole('button', { name: 'OK' }) as HTMLButtonElement;
      await waitFor(() => expect(submit.disabled).toBe(true));
      // Chọn Không đạt thì vẫn gửi được.
      fireEvent.click(within(dialog).getAllByRole('radio')[1]!);
      await waitFor(() => expect(submit.disabled).toBe(false));
    } finally {
      mockReconciliation = [];
    }
  });

  it('test_FR_MNT_05_start_ticket_from_web: hỏi xác nhận rồi mới mở phiếu, chỉ với phiếu chưa xử lý', async () => {
    renderScreen(<MaintenanceTicketsPage />);
    // Phiếu OPEN có thao tác, phiếu POST_TEST thì không.
    const postTestMenu = await openRowMenu('MNT-20261026-0002');
    expect(within(postTestMenu).queryByRole('menuitem', { name: /Mở phiếu tại máy/ })).toBeNull();

    await clickRowAction('MNT-20261026-0001', /Mở phiếu tại máy/);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Mở phiếu và dừng bán để bảo trì?')).toBeTruthy();
    expect(mockStart).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: /Mở phiếu tại máy/ }));
    await waitFor(() => expect(mockStart).toHaveBeenCalledWith('ticket-1'));
  });

  it('test_FR_MNT_14_activity_labels: nhật ký hiện nhãn tiếng Việt thay cho mã', async () => {
    renderScreen(<MaintenanceTicketsPage />);
    fireEvent.click(screen.getAllByRole('button', { name: /Chi tiết/ })[0]!);
    expect(await screen.findByText('Tạo phiếu')).toBeTruthy();
    expect(screen.queryByText('CREATED')).toBeNull();
  });

  it('test_FR_MNT_20_send_to_warranty_from_web: gửi bảo hành không cần hai trường đã bỏ', async () => {
    renderScreen(<MaintenanceTicketsPage />);
    expect(screen.getByText('Bảo hành')).toBeTruthy();
    const openMenu = await openRowMenu('MNT-20261026-0001');
    expect(within(openMenu).queryByRole('menuitem', { name: /Gửi bảo hành/ })).toBeNull();

    await clickRowAction('MNT-20261205-0003', /Gửi bảo hành/);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Nhà cung cấp bảo hành')).toBeNull();
    expect(within(dialog).queryByLabelText('Mã phiếu bảo hành')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() =>
      expect(mockWarranty).toHaveBeenCalledWith({
        id: 'ticket-3',
        body: {
          notes: undefined,
        },
      }),
    );
  });

  it('mở modal tạo phiếu mới khi bấm nút Tạo phiếu bảo trì', () => {
    renderScreen(<MaintenanceTicketsPage />);

    const createBtn = screen.getByText('Tạo phiếu bảo trì');
    fireEvent.click(createBtn);

    expect(screen.getAllByText('Tạo phiếu bảo trì').length).toBeGreaterThanOrEqual(1);
  });
  it('chọn Bảo hành khi tạo phiếu không hiện hai trường nhà cung cấp/mã phiếu', async () => {
    renderScreen(<MaintenanceTicketsPage />);
    fireEvent.click(screen.getByText('Tạo phiếu bảo trì'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Nhóm sự cố'));
    fireEvent.click(
      await screen.findByText('Bảo hành', { selector: '.ant-select-item-option-content' }),
    );
    expect(within(dialog).queryByLabelText('Nhà cung cấp bảo hành')).toBeNull();
    expect(within(dialog).queryByLabelText('Mã phiếu bảo hành')).toBeNull();
  });
});
