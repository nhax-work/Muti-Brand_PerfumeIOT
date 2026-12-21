import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import { clickRowAction, installDomStubs, renderScreen } from '@/test-utils';
import ShipmentsPage from './ShipmentsPage';
import type {
  Bottle,
  InventoryBatch,
  RefillSession,
  RefillWorkItem,
  ShipmentDeclaration,
} from './api';

async function confirmMachineTestBeforeChecklist() {
  const dialog = await screen.findByRole('dialog', { name: 'Test máy trước checklist' });
  const next = within(dialog).getByRole('button', {
    name: 'Đã test — Tiếp tục checklist',
  }) as HTMLButtonElement;
  expect(next.disabled).toBe(true);
  fireEvent.click(within(dialog).getByRole('checkbox'));
  fireEvent.click(next);
}

function completeRefillChecks(dialog: HTMLElement) {
  for (const label of [
    'Đã mở cửa máy an toàn, không còn khách đang dùng',
    'Đã tháo chai cũ (nếu có) và đối chiếu mã chai',
    'Đã lắp chai mới đúng khớp nối, kiểm tra không rò rỉ',
    'Đã đóng kín cửa máy và kiểm tra đèn sẵn sàng',
  ])
    fireEvent.click(within(dialog).getByText(label));
}

interface MockUser {
  id: string;
  brandId: string | null;
  roles: string[];
  permissions: string[];
}

const INVENTORY_STAFF: MockUser = {
  id: 'u-staff',
  brandId: null,
  roles: ['INVENTORY_STAFF'],
  permissions: ['inventory.manage', 'machine.view'],
};
const BRAND_ADMIN: MockUser = {
  id: 'u-brand',
  brandId: 'brand-1',
  roles: ['BRAND_ADMIN'],
  permissions: ['inventory.declare', 'product.manage'],
};
const SUPER_ADMIN: MockUser = {
  id: 'u-admin',
  brandId: null,
  roles: ['PLATFORM_SUPER_ADMIN'],
  permissions: ['inventory.verify', 'inventory.manage', 'machine.view'],
};

let mockUser: MockUser = INVENTORY_STAFF;

vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: mockUser }),
}));

const shipments: ShipmentDeclaration[] = [
  {
    id: 'decl-1',
    brandId: 'brand-1',
    fragranceProductId: 'prod-1',
    productName: 'Aurore Matinale',
    declaredQuantity: 20,
    declaredBottleVolumeMl: 50,
    expectedShipDate: '2026-10-25',
    expiryDate: '2030-06-30',
    status: 'DECLARED',
    receivedQuantity: null,
    receivedBottleVolumeMl: null,
    discrepancyNotes: null,
    receivedBy: null,
    receivedAt: null,
    resultingBatchId: null,
    createdAt: '2026-10-21T09:00:00Z',
  },
  {
    id: 'decl-2',
    brandId: 'brand-1',
    fragranceProductId: 'prod-2',
    productName: 'Aurore Nocturne',
    declaredQuantity: 10,
    declaredBottleVolumeMl: 50,
    expectedShipDate: null,
    status: 'DISCREPANCY',
    receivedQuantity: 9,
    receivedBottleVolumeMl: 50,
    discrepancyNotes: 'Vỡ 1 chai',
    receivedBy: 'u-staff',
    receivedAt: '2026-10-21T10:00:00Z',
    resultingBatchId: 'batch-pending',
    createdAt: '2026-10-20T09:00:00Z',
  },
];

function batch(id: string, status: InventoryBatch['authenticityStatus']): InventoryBatch {
  return {
    id,
    brandId: 'brand-1',
    fragranceProductId: 'prod-2',
    productName: 'Aurore Nocturne',
    sourceDeclarationId: 'decl-2',
    batchNumber: `LOT-${id}`,
    receivedAt: '2026-10-21T10:00:00Z',
    expiresAt: null,
    quantityReceived: 9,
    declaredVolumeMl: 500,
    receivedVolumeMl: 450,
    consumedVolumeMl: 12.5,
    decantedVolumeMl: 0,
    decantLossMl: 0,
    authenticityStatus: status,
    authenticityDocumentUrl: status === 'NOT_SUBMITTED' ? null : 'https://docs.test/a.pdf',
    authenticityDocumentType: null,
    authenticitySubmittedAt: null,
    authenticityVerifiedAt: null,
    authenticityRejectionReason: status === 'REJECTED' ? 'Chứng từ mờ' : null,
  };
}

const batches = [
  batch('pending', 'PENDING'),
  batch('approved', 'APPROVED'),
  batch('rejected', 'REJECTED'),
];

const sessions: RefillSession[] = [
  {
    id: 'refill-1',
    brandId: 'brand-1',
    machineId: 'mch-1',
    slotId: 'slot-1',
    oldBottleId: null,
    newBottleId: null,
    performedBy: 'u-staff',
    status: 'STARTED',
    checklistCompleted: false,
    notes: null,
    startedAt: '2026-10-21T11:00:00Z',
    completedAt: null,
  },
  {
    id: 'refill-2',
    brandId: 'brand-1',
    machineId: 'mch-1',
    slotId: 'slot-2',
    oldBottleId: null,
    newBottleId: 'bottle-1',
    performedBy: 'u-staff',
    status: 'COMPLETED',
    checklistCompleted: true,
    notes: 'Thay chai',
    startedAt: '2026-10-20T11:00:00Z',
    completedAt: '2026-10-20T11:20:00Z',
  },
];

/** Việc cần nạp (ADR-0026): đang nạp dở, làm được ngay, và bị chặn. */
function work(
  extra: Partial<RefillWorkItem> & Pick<RefillWorkItem, 'slotId' | 'kind'>,
): RefillWorkItem {
  return {
    slotNumber: 1,
    machineId: 'mch-1',
    machineName: 'Máy Vincom',
    machineSerial: 'M001',
    locationName: 'Vincom Đồng Khởi',
    slotRentalId: `rental-${extra.slotId}`,
    brandId: 'brand-1',
    brandName: 'Maison Aurore',
    fragranceProductId: 'prod-9',
    productName: 'Hương Sen',
    blocker: null,
    pendingShipment: false,
    estimatedRemainingSprays: null,
    refillRequestId: null,
    refillRequestReason: null,
    refillRequestStatus: null,
    scheduledAt: null,
    openRefillSessionId: null,
    suggestedBottle: null,
    availableBottleCount: 0,
    ...extra,
  };
}

const worklist: RefillWorkItem[] = [
  work({
    slotId: 'slot-1',
    kind: 'LOW_STOCK',
    estimatedRemainingSprays: 12,
    openRefillSessionId: 'refill-1',
    suggestedBottle: {
      id: 'bottle-low',
      identifier: 'SEN-1-004',
      currentEstimatedMl: 50,
      expiresAt: null,
    },
    availableBottleCount: 3,
  }),
  work({
    slotId: 'slot-3',
    slotNumber: 3,
    kind: 'REFILL_REQUEST',
    estimatedRemainingSprays: 4,
    refillRequestId: 'req-3',
    refillRequestReason: 'LOW_STOCK',
    refillRequestStatus: 'ACCEPTED',
    suggestedBottle: {
      id: 'bottle-3',
      identifier: 'SEN-1-001',
      currentEstimatedMl: 50,
      expiresAt: null,
    },
    availableBottleCount: 2,
  }),
  work({
    slotId: 'slot-4',
    slotNumber: 4,
    kind: 'FIRST_INSTALL',
    blocker: 'NO_STOCK',
    pendingShipment: true,
  }),
];

const list = <T,>(items: T[]) => ({
  data: { items, meta: { total: items.length, page: 1, pageSize: 200 } },
  isLoading: false,
});
const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
const mockCreate = vi.fn().mockResolvedValue({ id: 'decl-new' });
const mockReceive = vi.fn().mockResolvedValue({ batch: null });
const mockRejectShipment = vi.fn().mockResolvedValue({ id: 'decl-1', status: 'CANCELLED' });
const mockAddPhoto = vi.fn().mockResolvedValue({});
const mockOpenRefill = vi.fn().mockResolvedValue({});
const mockCloseRefill = vi.fn().mockResolvedValue({});
const mockCancelRefill = vi.fn().mockResolvedValue({});
let mockProductInStock: Bottle[] = [];
let mockEmptyIssues: {
  id: string;
  sealCodes: string[];
  plannedVolumeMl?: number;
  createdAt: string;
  receivedAt?: string;
}[] = [];

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  useShipmentDeclarations: () => list(shipments),
  useEmptyBottleIssues: () => list(mockEmptyIssues),
  useInventoryBatches: () => list(batches),
  useRefillSessions: () => list(sessions),
  useRefillWorklist: () => ({ data: { items: worklist }, isLoading: false }),
  useStockBottles: () => list([]),
  useProductInStockBottles: () => list(mockProductInStock),
  useBrandProducts: () =>
    list([
      { id: 'prod-1', name: 'Aurore Matinale', fullBottleVolumeMl: 75 },
      { id: 'prod-2', name: 'Chưa khai thể tích', fullBottleVolumeMl: null },
    ]),
  useMachinesForRefill: () =>
    list([{ id: 'mch-1', displayName: 'Kiosk Crescent', serialNumber: 'M001' }]),
  useMachineSlots: () => ({ data: [], isLoading: false }),
  useCreateShipmentDeclaration: () => ({ mutateAsync: mockCreate, isPending: false }),
  useAddShipmentPhoto: () => ({ mutateAsync: mockAddPhoto, isPending: false }),
  useDeleteShipmentPhoto: () => mutation(),
  useAddShipmentEvidence: () => mutation(),
  useDeleteShipmentEvidence: () => mutation(),
  useReceiveShipment: () => ({ mutateAsync: mockReceive, isPending: false }),
  useRejectShipment: () => ({ mutateAsync: mockRejectShipment, isPending: false }),
  useSubmitAuthenticity: () => mutation(),
  useApproveAuthenticity: () => mutation(),
  useRejectAuthenticity: () => mutation(),
  useInventoryReport: () => ({
    data: [
      {
        brandId: 'brand-1',
        fragranceProductId: 'prod-1',
        productName: 'Aurore Matinale',
        batchId: 'batch-1',
        machineId: 'mch-1',
        slotId: 'slot-1',
        estimatedRemainingMl: 35,
        estimatedRemainingSprays: 350,
        lowStock: false,
      },
    ],
    isLoading: false,
    refetch: vi.fn(),
  }),
  useOpenRefillSession: () => ({ mutateAsync: mockOpenRefill, isPending: false }),
  useCloseRefillSession: () => ({ mutateAsync: mockCloseRefill, isPending: false }),
  useCancelRefillSession: () => ({ mutateAsync: mockCancelRefill, isPending: false }),
  useAllBrands: () => ({ data: { items: [] }, isLoading: false }),
  useBottles: () => ({
    data: { items: [], meta: { page: 1, pageSize: 20, total: 0 } },
    isLoading: false,
  }),
  useBottleHistory: () => ({
    data: { items: [], meta: { page: 1, pageSize: 20, total: 0 } },
    isLoading: false,
    error: null,
  }),
  useCreateInventoryBatch: () => mutation(),
  useRegisterBottle: () => mutation(),
  useRemoveBottleFromSlot: () => mutation(),
  useCreateInventoryAdjustment: () => mutation(),
}));

function openTab(name: RegExp) {
  fireEvent.click(screen.getByRole('radio', { name }));
}

/**
 * Nút mang đúng nhãn. `getAllByRole('button', { name })` phải tính accessible name cho mọi phần tử
 * của bảng antd — chậm tới hàng phút trên jsdom — nên tìm theo chữ rồi lọc phần tử nằm trong nút.
 */
function buttonsLabelled(label: string): HTMLElement[] {
  return screen.queryAllByText(label).filter((el) => el.closest('button') !== null);
}

describe('ShipmentsPage', () => {
  beforeAll(() => {
    installDomStubs();
  });

  afterEach(() => {
    cleanup();
    mockUser = INVENTORY_STAFF;
    mockProductInStock = [];
    mockEmptyIssues = [];
    mockRejectShipment.mockClear();
  });

  it('Inventory Staff vào được màn, tiếp nhận khai báo DECLARED, không khai báo thay thương hiệu', () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Khai báo gửi hàng/);
    expect(screen.getByText('Aurore Matinale')).toBeTruthy();
    expect(screen.getByText('Vỡ 1 chai')).toBeTruthy();
    expect(screen.getAllByText('Tiếp nhận & Đối soát')).toHaveLength(1);
    expect(screen.queryByText('Khai báo gửi hàng mới')).toBeNull();
  });

  it('Brand Admin khai báo được, không thấy nút tiếp nhận', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<ShipmentsPage />);
    expect(screen.getByText('Khai báo gửi hàng mới')).toBeTruthy();
    expect(screen.queryByText('Tiếp nhận & Đối soát')).toBeNull();
  });

  it('Brand Admin nộp giấy tờ cho lô chưa duyệt, lô đã duyệt thì không', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<ShipmentsPage />);
    openTab(/Lô hàng & Giấy tờ/);
    expect(screen.getByText('LOT-approved')).toBeTruthy();
    expect(screen.getByText('Chứng từ mờ')).toBeTruthy();
    // Lô PENDING và REJECTED có nút nộp; lô APPROVED không.
    expect(screen.getAllByText('Nộp giấy tờ chính hãng')).toHaveLength(2);
    expect(screen.queryByText('Duyệt chính hãng')).toBeNull();
  });

  it('Super Admin chỉ duyệt/từ chối lô đang chờ duyệt', () => {
    mockUser = SUPER_ADMIN;
    renderScreen(<ShipmentsPage />);
    openTab(/Lô hàng & Giấy tờ/);
    expect(buttonsLabelled('Duyệt chính hãng')).toHaveLength(1);
    // 'Từ chối duyệt' cũng là nhãn trạng thái REJECTED — đếm nút, không đếm chữ.
    expect(buttonsLabelled('Từ chối duyệt')).toHaveLength(1);
    expect(screen.queryByText('Nộp giấy tờ chính hãng')).toBeNull();
  });

  it('Phiếu nạp hiện tên máy, chỉ phiếu đang mở mới có nút hoàn tất', () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Phiếu nạp nước hoa/);
    expect(screen.getAllByText('Kiosk Crescent')).toHaveLength(2);
    expect(screen.getByText('Đang thao tác')).toBeTruthy();
    expect(screen.getByText('Hoàn tất')).toBeTruthy();
    // Phiếu đang mở có nút hoàn tất ở bảng phiếu và ở việc cần nạp tương ứng.
    expect(buttonsLabelled('Hoàn tất nạp')).toHaveLength(2);
    expect(buttonsLabelled('Mở phiếu nạp').length).toBeGreaterThanOrEqual(1);
  });

  it('test_FR_INV_36_worklist_default_tab_for_inventory_staff — Thủ Kho vào thẳng việc cần nạp: loại việc, lý do bị chặn, chai gợi ý', () => {
    renderScreen(<ShipmentsPage />);
    expect(screen.getByText('Làm được ngay')).toBeTruthy();
    expect(screen.getByText('Theo yêu cầu bổ sung')).toBeTruthy();
    expect(screen.getByText('SEN-1-001')).toBeTruthy();
    expect(screen.getByText('2 chai lắp được')).toBeTruthy();
    // Bị chặn vì hàng chưa về: nằm ở nhóm "Đang vướng", nói rõ lý do và không có nút mở phiếu.
    expect(screen.getByText('Đang vướng')).toBeTruthy();
    const blocked = screen.getByText('Chờ kho nhận hàng thương hiệu đã khai báo').closest('tr')!;
    expect(within(blocked).getByText('Lắp chai đầu tiên')).toBeTruthy();
    expect(within(blocked).queryByText('Mở phiếu nạp')).toBeNull();
  });

  it('test_FR_INV_36_open_from_worklist_links_request — mở phiếu từ việc: đúng slot, gắn yêu cầu bổ sung', async () => {
    mockOpenRefill.mockClear();
    renderScreen(<ShipmentsPage />);
    const row = screen.getByText('SEN-1-001').closest('tr')!;
    fireEvent.click(within(row).getByText('Mở phiếu nạp'));
    const dialog = await screen.findByRole('dialog');
    expect(
      (within(dialog).getByRole('combobox', { name: 'Máy' }) as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (within(dialog).getByRole('combobox', { name: 'Slot' }) as HTMLInputElement).disabled,
    ).toBe(true);
    fireEvent.click(within(dialog).getByText('OK'));
    await waitFor(() =>
      expect(mockOpenRefill).toHaveBeenCalledWith({ slotId: 'slot-3', refillRequestId: 'req-3' }),
    );
  });

  it('test_FR_INV_36_close_preselects_suggested_bottle — hoàn tất nạp chọn sẵn chai gợi ý', async () => {
    mockCloseRefill.mockClear();
    renderScreen(<ShipmentsPage />);
    const row = screen.getByText('SEN-1-004').closest('tr')!;
    fireEvent.click(within(row).getByText('Hoàn tất nạp'));
    await confirmMachineTestBeforeChecklist();
    const dialog = await screen.findByRole('dialog');
    completeRefillChecks(dialog);
    const photo = new File(['refill'], 'da-nap.jpg', { type: 'image/jpeg' });
    fireEvent.change(dialog.querySelector('input[type=file]')!, { target: { files: [photo] } });
    await within(dialog).findByText('da-nap.jpg');
    fireEvent.change(within(dialog).getByPlaceholderText('XXXXX-XXXXX'), {
      target: { value: 'ab3k7-9xq2m' },
    });
    fireEvent.click(within(dialog).getByText('Tem còn nguyên vẹn, không có chữ VOID'));
    fireEvent.click(within(dialog).getByText('OK'));
    await waitFor(() =>
      expect(mockCloseRefill).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'refill-1',
          machineTestConfirmed: true,
          newBottleId: 'bottle-low',
          sealCode: 'ab3k7-9xq2m',
          sealIntact: true,
          photos: [photo],
        }),
      ),
    );
  });

  it('test_FR_INV_41_close_requires_seal — thiếu mã tem hoặc chưa xác nhận tem thì không gửi', async () => {
    mockCloseRefill.mockClear();
    renderScreen(<ShipmentsPage />);
    const row = screen.getByText('SEN-1-004').closest('tr')!;
    fireEvent.click(within(row).getByText('Hoàn tất nạp'));
    await confirmMachineTestBeforeChecklist();
    const dialog = await screen.findByRole('dialog');
    completeRefillChecks(dialog);
    fireEvent.click(within(dialog).getByText('OK'));
    await waitFor(() =>
      expect(within(dialog).getByText('Phải xác nhận tem còn nguyên vẹn')).toBeTruthy(),
    );
    expect(mockCloseRefill).not.toHaveBeenCalled();
  });

  it('hoàn tất nạp phải đủ 4 bước và ít nhất một ảnh', async () => {
    mockCloseRefill.mockClear();
    renderScreen(<ShipmentsPage />);
    fireEvent.click(within(screen.getByText('SEN-1-004').closest('tr')!).getByText('Hoàn tất nạp'));
    await confirmMachineTestBeforeChecklist();
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText('XXXXX-XXXXX'), {
      target: { value: 'ab3k7-9xq2m' },
    });
    fireEvent.click(within(dialog).getByText('Tem còn nguyên vẹn, không có chữ VOID'));
    fireEvent.click(within(dialog).getByText('OK'));
    await waitFor(() =>
      expect(
        within(dialog).getByText('Cần ít nhất một ảnh chứng minh đã nạp trước khi hoàn tất phiếu.'),
      ).toBeTruthy(),
    );
    expect(mockCloseRefill).not.toHaveBeenCalled();
    completeRefillChecks(dialog);
    fireEvent.click(within(dialog).getByText('OK'));
    await waitFor(() =>
      expect(
        within(dialog).getByText('Cần ít nhất một ảnh chứng minh đã nạp trước khi hoàn tất phiếu.'),
      ).toBeTruthy(),
    );
    expect(mockCloseRefill).not.toHaveBeenCalled();
  });

  it('test_FR_INV_37_cancel_requires_reason — hủy phiếu phải nhập lý do, rồi gửi đúng phiếu', async () => {
    mockCancelRefill.mockClear();
    renderScreen(<ShipmentsPage />);
    await clickRowAction('SEN-1-004', 'Hủy phiếu');
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog)
      .getAllByText('Hủy phiếu')
      .find((el) => el.closest('button'))!;
    fireEvent.click(submit);
    await waitFor(() => expect(within(dialog).getByText('Nhập lý do hủy phiếu nạp')).toBeTruthy());
    expect(mockCancelRefill).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Mở nhầm slot' } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(mockCancelRefill).toHaveBeenCalledWith({ id: 'refill-1', reason: 'Mở nhầm slot' }),
    );
  });

  it('Brand Admin xem phiếu nạp nhưng không mở hay đóng phiếu', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<ShipmentsPage />);
    openTab(/Phiếu nạp nước hoa/);
    expect(screen.queryByText('Mở phiếu nạp')).toBeNull();
    expect(screen.queryByText('Hoàn tất nạp')).toBeNull();
  });

  it('Hiển thị tab Báo cáo tồn kho với dữ liệu tồn kho', () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Báo cáo tồn kho/);
    expect(screen.getByText('Tổng số mặt hàng')).toBeTruthy();
    expect(screen.getByText('Vị trí sắp hết')).toBeTruthy();
    expect(screen.getAllByText('Aurore Matinale').length).toBeGreaterThanOrEqual(1);
  });
});

describe('ShipmentsPage — ảnh khai báo gửi hàng (FR-INV-22, ADR-0024)', () => {
  beforeAll(installDomStubs);
  afterEach(() => {
    cleanup();
    mockUser = INVENTORY_STAFF;
    mockProductInStock = [];
    mockCreate.mockClear();
    mockAddPhoto.mockClear();
    mockRejectShipment.mockClear();
  });

  function renderAt(entry: string) {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemoryRouter initialEntries={[entry]}>
            <ShipmentsPage />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
  }

  const DEFAULT_SEALS = [
    'SEAL1-AAAAA',
    'SEAL2-BBBBB',
    'SEAL3-CCCCC',
    'SEAL4-DDDDD',
    'SEAL5-EEEEE',
    'SEAL6-FFFFF',
    'SEAL7-GGGGG',
    'SEAL8-HHHHH',
  ];

  function seedEmptyIssue(count = 8) {
    mockEmptyIssues = [
      {
        id: 'issue-default',
        sealCodes: DEFAULT_SEALS.slice(0, count),
        plannedVolumeMl: count * 100,
        createdAt: '2026-12-21T02:00:00Z',
        receivedAt: '2026-12-21T02:00:00Z',
      },
    ];
  }

  async function pickSealCode(dialog: HTMLElement, bottleNo: number, code: string) {
    const combobox = within(dialog).getByRole('combobox', { name: `Mã tem chai ${bottleNo}` });
    fireEvent.mouseDown(combobox);
    const opt = await waitFor(() => {
      const dropdowns = [...document.querySelectorAll('.ant-select-dropdown')].filter(
        (el) => !el.classList.contains('ant-select-dropdown-hidden'),
      );
      const latest = dropdowns.at(-1);
      const item = latest
        ? [...latest.querySelectorAll('.ant-select-item-option')].find(
            (o) => o.textContent?.trim() === code,
          )
        : undefined;
      if (item) return item as HTMLElement;
      throw new Error(`Option ${code} not found`);
    });
    fireEvent.click(opt);
  }

  /** Điền phần số liệu của pop-up khai báo (sản phẩm đã chọn sẵn qua `?product=`). */
  async function fillNumbers(dialog: HTMLElement) {
    fireEvent.change(within(dialog).getAllByRole('spinbutton')[0]!, { target: { value: '8' } });
    await fillAllVolumes(dialog, '100');
    for (let i = 0; i < 8; i++) {
      await pickSealCode(dialog, i + 1, DEFAULT_SEALS[i]!);
    }
    pickExpiry(dialog);
  }

  /** ADR-0065 mục 8: nhập nhanh một dung tích cho mọi chai. */
  async function fillAllVolumes(dialog: HTMLElement, value: string) {
    const all = await within(dialog).findByLabelText('Cùng một dung tích');
    fireEvent.change(all, { target: { value } });
    fireEvent.click(within(dialog).getByText('Áp cho mọi chai'));
  }

  function pickExpiry(dialog: HTMLElement) {
    const input = within(dialog).getByLabelText('Hạn sử dụng');
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: '2030-06-30' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
  }

  it('test_FR_INV_22_declare_blocked_without_empty_bottle_seals — brand mới chưa nhận chai rỗng thì hiện cảnh báo và khóa nút Khai báo', async () => {
    mockUser = BRAND_ADMIN;
    mockEmptyIssues = [];
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Chưa có mã tem chai rỗng để khai báo gửi hàng')).toBeTruthy();
    const submitBtn = within(dialog).getByText('Khai báo').closest('button')!;
    expect(submitBtn.disabled).toBe(true);
    fireEvent.click(submitBtn);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('test_FR_INV_22_declare_allows_upload_photos_after_sealing', async () => {
    mockUser = BRAND_ADMIN;
    seedEmptyIssue(8);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Ảnh lô hàng trước khi đóng gói')).toBeTruthy();
    expect(within(dialog).getByText('Ảnh kiện hàng đã đóng gói')).toBeTruthy();
    await fillNumbers(dialog);
    fireEvent.click(within(dialog).getByText('Khai báo'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  });

  it('test_FR_INV_22_declare_uploads_photos_after_creating_declaration', async () => {
    mockUser = BRAND_ADMIN;
    seedEmptyIssue(8);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    await fillNumbers(dialog);
    const inputs = dialog.querySelectorAll<HTMLInputElement>('input[type=file]');
    const before = new File(['a'], 'lo-hang.jpg', { type: 'image/jpeg' });
    const packed = new File(['b'], 'kien-hang.png', { type: 'image/png' });
    fireEvent.change(inputs[0]!, { target: { files: [before] } });
    fireEvent.change(inputs[1]!, { target: { files: [packed] } });
    await waitFor(() => expect(within(dialog).getByText('lo-hang.jpg')).toBeTruthy());

    fireEvent.click(within(dialog).getByText('Khai báo'));
    await waitFor(() => expect(mockAddPhoto).toHaveBeenCalledTimes(2));
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        fragranceProductId: 'prod-1',
        declaredQuantity: 8,
        declaredBottleVolumesMl: Array(8).fill(100),
        expiryDate: '2030-06-30',
      }),
    );
    expect(mockAddPhoto).toHaveBeenNthCalledWith(1, {
      id: 'decl-new',
      kind: 'BEFORE_PACKING',
      file: before,
    });
    expect(mockAddPhoto).toHaveBeenNthCalledWith(2, {
      id: 'decl-new',
      kind: 'PACKED',
      file: packed,
    });
  });

  it('cho phép khai báo tổng dung tích dưới 500 ml (ví dụ 1 chai × 200 ml)', async () => {
    mockUser = BRAND_ADMIN;
    seedEmptyIssue(1);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getAllByRole('spinbutton')[0]!, { target: { value: '1' } });
    await fillAllVolumes(dialog, '200');
    await pickSealCode(dialog, 1, DEFAULT_SEALS[0]!);
    pickExpiry(dialog);
    fireEvent.click(within(dialog).getByText('Khai báo'));
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          declaredQuantity: 1,
          declaredBottleVolumesMl: [200],
          sealCodes: [DEFAULT_SEALS[0]],
        }),
      ),
    );
  });

  it('test_FR_INV_22_bottle_volume_limit — dung tích chai nhập tay từ 100 ml đến 500 ml', async () => {
    mockUser = BRAND_ADMIN;
    seedEmptyIssue(2);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getAllByRole('spinbutton')[0]!, { target: { value: '2' } });
    await fillAllVolumes(dialog, '500');
    const second = within(dialog).getByLabelText<HTMLInputElement>('Chai 2');
    expect(second.readOnly).toBe(false);
    fireEvent.change(second, { target: { value: '50' } });
    pickExpiry(dialog);
    fireEvent.click(within(dialog).getByText('Khai báo'));
    expect(
      await within(dialog).findByText('Dung tích mỗi chai phải ít nhất 100 ml và không quá 500 ml'),
    ).toBeTruthy();
    expect(mockCreate).not.toHaveBeenCalled();

    fireEvent.change(second, { target: { value: '600' } });
    fireEvent.click(within(dialog).getByText('Khai báo'));
    expect(
      await within(dialog).findByText('Dung tích mỗi chai phải ít nhất 100 ml và không quá 500 ml'),
    ).toBeTruthy();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('test_FR_INV_22_declare_requires_expiry — thiếu hạn sử dụng thì không gửi', async () => {
    mockUser = BRAND_ADMIN;
    seedEmptyIssue(2);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    const item = within(dialog).getByLabelText('Hạn sử dụng').closest('.ant-form-item')!;
    fireEvent.click(within(dialog).getByText('Khai báo'));
    await waitFor(() => expect(item.className).toContain('ant-form-item-has-error'));
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('test_FR_INV_26_receive_shows_brand_expiry_read_only — kho thấy hạn thương hiệu khai, không có ô nhập', async () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Khai báo gửi hàng/);
    fireEvent.click(buttonsLabelled('Tiếp nhận & Đối soát')[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('30/06/2030')).toBeTruthy();
    expect(dialog.querySelector('.ant-picker')).toBeNull();
  });

  it('test_FR_INV_25_volume_discrepancy_requires_note — dung tích thực nhận khác khai báo thì bắt ghi chú', async () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Khai báo gửi hàng/);
    fireEvent.click(buttonsLabelled('Tiếp nhận & Đối soát')[0]!);
    const dialog = await screen.findByRole('dialog');
    const [, volume] = within(dialog).getAllByRole<HTMLInputElement>('spinbutton');
    await waitFor(() => expect(volume!.value).toBe('50'));
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Số hiệu lô/ }), {
      target: { value: 'LOT-1' },
    });
    fireEvent.change(volume!, { target: { value: '45' } });
    fireEvent.click(within(dialog).getByText('Xác nhận tiếp nhận'));
    expect(
      await within(dialog).findByText(
        'Số chai hoặc dung tích chai thực nhận lệch khai báo — bắt buộc ghi chú lý do',
      ),
    ).toBeTruthy();
    expect(mockReceive).not.toHaveBeenCalled();
  });

  it('test_FR_INV_22_declaration_missing_photos_flagged_and_warned_on_receive', async () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Khai báo gửi hàng/);
    // decl-1 còn DECLARED, chưa có ảnh: gắn cờ Thiếu ảnh.
    expect(screen.getAllByText('Thiếu ảnh')).toHaveLength(1);
    fireEvent.click(buttonsLabelled('Tiếp nhận & Đối soát')[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/chưa gửi đủ ảnh lô hàng và kiện hàng/)).toBeTruthy();
  });

  it('test_FR_INV_22_brand_sees_add_photos_button_for_declared_without_photos', () => {
    mockUser = BRAND_ADMIN;
    renderScreen(<ShipmentsPage />);
    expect(buttonsLabelled('Bổ sung ảnh')).toHaveLength(1);
  });

  it('test_FR_INV_22_warns_and_confirms_when_stock_remains — kho còn hàng thì hiện cảnh báo và bắt xác nhận trước khi gửi', async () => {
    mockCreate.mockClear();
    mockAddPhoto.mockClear();
    mockUser = BRAND_ADMIN;
    mockProductInStock = [
      {
        id: 'btl-stock-1',
        brandId: 'brand-1',
        fragranceProductId: 'prod-1',
        batchId: 'batch-approved',
        identifier: 'AM-001',
        kind: 'ORIGINAL',
        initialVolumeMl: 75,
        currentEstimatedMl: 75,
        status: 'IN_STOCK',
        owner: 'BRAND',
        slotId: null,
        expiresAt: null,
        createdAt: '2026-10-20T09:00:00Z',
      } as Bottle,
    ];
    seedEmptyIssue(8);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Kho vẫn còn hàng của sản phẩm này')).toBeTruthy();

    await fillNumbers(dialog);
    const inputs = dialog.querySelectorAll<HTMLInputElement>('input[type=file]');
    fireEvent.change(inputs[0]!, {
      target: { files: [new File(['a'], 'lo-hang.jpg', { type: 'image/jpeg' })] },
    });
    fireEvent.change(inputs[1]!, {
      target: { files: [new File(['b'], 'kien-hang.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(within(dialog).getByText('lo-hang.jpg')).toBeTruthy());

    fireEvent.click(within(dialog).getByText('Khai báo'));
    const confirmTitle = await screen.findByText('Xác nhận gửi thêm khi kho vẫn còn hàng');
    const confirmDialog = confirmTitle.closest<HTMLElement>('[role="dialog"]')!;
    expect(mockCreate).not.toHaveBeenCalled();

    fireEvent.click(within(confirmDialog).getByText('Vẫn gửi hàng'));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  });

  it('test_FR_INV_22_per_bottle_volumes_paste — dán danh sách điền dung tích từng chai theo thứ tự', async () => {
    mockUser = BRAND_ADMIN;
    seedEmptyIssue(3);
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getAllByRole('spinbutton')[0]!, { target: { value: '3' } });
    await within(dialog).findByLabelText('Chai 3');
    fireEvent.click(within(dialog).getByText('Dán danh sách'));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Dán danh sách' }), {
      target: { value: '500, 470\n250' },
    });
    fireEvent.click(within(dialog).getByText('Điền theo danh sách'));
    expect(within(dialog).getByText('Đã khai 3/3 chai · tổng 1.220 ml')).toBeTruthy();
    for (let i = 0; i < 3; i++) {
      await pickSealCode(dialog, i + 1, DEFAULT_SEALS[i]!);
    }
    pickExpiry(dialog);
    fireEvent.click(within(dialog).getByText('Khai báo'));
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          declaredQuantity: 3,
          declaredBottleVolumesMl: [500, 470, 250],
          sealCodes: DEFAULT_SEALS.slice(0, 3),
        }),
      ),
    );
  });

  it('test_FR_INV_22_edit_declared_quantity_syncs_bottles_and_seals — sửa số lượng khai báo từ 4 xuống 3, chọn mã tem mặc định trống, không trùng', async () => {
    mockCreate.mockClear();
    mockUser = BRAND_ADMIN;
    mockEmptyIssues = [
      {
        id: 'issue-1',
        sealCodes: ['V3VQB-RP66H', '5F3P7-Z8VJR', 'KYOJH-RM9ZS', 'TWEY2-YADNF'],
        plannedVolumeMl: 1500,
        createdAt: '2026-12-21T02:00:00Z',
        receivedAt: '2026-12-21T02:00:00Z',
      },
    ];
    renderAt('/shipments?declare=1&product=prod-1');
    const dialog = await screen.findByRole('dialog');
    const qtyInput = await within(dialog).findByLabelText('Số lượng khai báo');
    expect((qtyInput as HTMLInputElement).readOnly).toBe(false);
    await within(dialog).findByLabelText('Chai 4');
    expect(
      within(dialog).getByText(
        'Vui lòng chọn đúng mã tem đã dán trên từng chai (không chọn trùng tem).',
      ),
    ).toBeTruthy();

    fireEvent.change(qtyInput, { target: { value: '3' } });
    await waitFor(() => {
      expect(within(dialog).queryByLabelText('Chai 4')).toBeNull();
    });

    fireEvent.change(within(dialog).getByLabelText('Chai 1'), { target: { value: '500' } });
    fireEvent.change(within(dialog).getByLabelText('Chai 2'), { target: { value: '500' } });
    fireEvent.change(within(dialog).getByLabelText('Chai 3'), { target: { value: '400' } });
    expect(within(dialog).getByText('Đã khai 3/3 chai · tổng 1.400 ml')).toBeTruthy();

    // Mặc định chưa chọn tem nào → bấm khai báo phải báo lỗi yêu cầu chọn đủ mã tem.
    pickExpiry(dialog);
    fireEvent.click(within(dialog).getByText('Khai báo'));
    expect(await within(dialog).findByText('Chọn đủ mã tem cho từng chai')).toBeTruthy();
    expect(mockCreate).not.toHaveBeenCalled();

    const getVisibleOption = async (code: string) =>
      waitFor(() => {
        const dropdowns = [...document.querySelectorAll('.ant-select-dropdown')].filter(
          (el) => !el.classList.contains('ant-select-dropdown-hidden'),
        );
        const latest = dropdowns.at(-1);
        const item = latest
          ? [...latest.querySelectorAll('.ant-select-item-option')].find(
              (opt) => opt.textContent?.trim() === code,
            )
          : undefined;
        if (item) return item as HTMLElement;
        throw new Error(`Option ${code} not found in latest visible dropdown`);
      });

    const pickSeal = async (bottleNo: number, code: string) => {
      const combobox = within(dialog).getByRole('combobox', { name: `Mã tem chai ${bottleNo}` });
      fireEvent.mouseDown(combobox);
      fireEvent.click(await getVisibleOption(code));
    };

    await pickSeal(1, 'V3VQB-RP66H');
    // Kiểm tra mã đã chọn ở chai 1 bị vô hiệu hóa ở chai 2 để tránh trùng.
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Mã tem chai 2' }));
    await waitFor(async () => {
      const dupOption = await getVisibleOption('V3VQB-RP66H');
      expect(dupOption.classList.contains('ant-select-item-option-disabled')).toBe(true);
    });
    fireEvent.click(await getVisibleOption('KYOJH-RM9ZS'));
    await pickSeal(3, 'TWEY2-YADNF');

    fireEvent.click(within(dialog).getByText('Khai báo'));
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          emptyBottleIssueId: 'issue-1',
          declaredQuantity: 3,
          declaredBottleVolumesMl: [500, 500, 400],
          sealCodes: ['V3VQB-RP66H', 'KYOJH-RM9ZS', 'TWEY2-YADNF'],
        }),
      ),
    );
  });

  it('test_FR_INV_26_per_bottle_receive — mã tem điền sẵn từng ô, sửa tem hiện ghi nhận chênh lệch và bắt ghi chú', async () => {
    const original = shipments[0]!;
    shipments[0] = {
      ...original,
      declaredQuantity: 2,
      declaredBottleVolumesMl: [500, 250],
      sealCodes: ['AB3K7-9XQ2M', 'CD4L8-2YR3N'],
    };
    try {
      renderScreen(<ShipmentsPage />);
      openTab(/Khai báo gửi hàng/);
      fireEvent.click(buttonsLabelled('Tiếp nhận & Đối soát')[0]!);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Tổng: 750 ml')).toBeTruthy();
      expect(within(dialog).getByText('Chai 1: 500 ml')).toBeTruthy();
      expect(within(dialog).getByText('Chai 2: 250 ml')).toBeTruthy();

      const seal1 = within(dialog).getByRole('textbox', {
        name: 'Mã tem thực nhận trên chai vật lý Chai 1',
      }) as HTMLInputElement;
      const seal2 = within(dialog).getByRole('textbox', {
        name: 'Mã tem thực nhận trên chai vật lý Chai 2',
      }) as HTMLInputElement;
      expect(seal1.value).toBe('AB3K7-9XQ2M');
      expect(seal2.value).toBe('CD4L8-2YR3N');

      fireEvent.change(within(dialog).getByRole('textbox', { name: /Số hiệu lô/ }), {
        target: { value: 'LOT-1' },
      });
      fireEvent.change(seal1, { target: { value: 'XY9Z1-2AB3C' } });
      expect(await within(dialog).findByText('Đã sửa từ AB3K7-9XQ2M')).toBeTruthy();
      expect(within(dialog).getByText('Đã chỉnh sửa đối soát (1 mục)')).toBeTruthy();
      expect(within(dialog).getByText('Chai 1 (mã tem): AB3K7-9XQ2M → XY9Z1-2AB3C')).toBeTruthy();

      fireEvent.change(
        within(dialog).getByRole('spinbutton', { name: 'Thể tích chai (ml) Chai 2' }),
        {
          target: { value: '240' },
        },
      );
      expect(await within(dialog).findByText('Đã sửa từ 250 ml')).toBeTruthy();
      expect(within(dialog).getByText('Đã chỉnh sửa đối soát (2 mục)')).toBeTruthy();
      expect(within(dialog).getByText('Chai 2 (dung tích): 250 ml → 240 ml')).toBeTruthy();
      fireEvent.click(within(dialog).getByText('Xác nhận tiếp nhận'));
      expect(
        await within(dialog).findByText(
          'Số chai hoặc dung tích chai thực nhận lệch khai báo — bắt buộc ghi chú lý do',
        ),
      ).toBeTruthy();
      fireEvent.change(within(dialog).getByRole('textbox', { name: /Ghi chú chênh lệch/ }), {
        target: { value: 'Chai 1 đổi tem XY9Z1-2AB3C, Chai 2 nhãn 240 ml' },
      });
      fireEvent.click(within(dialog).getByText('Xác nhận tiếp nhận'));
      await waitFor(() =>
        expect(mockReceive).toHaveBeenCalledWith(
          expect.objectContaining({
            receivedQuantity: 2,
            receivedSealCodes: ['XY9Z1-2AB3C', 'CD4L8-2YR3N'],
            receivedBottleVolumesMl: [null, 240],
          }),
        ),
      );
      expect(mockReceive.mock.calls.at(-1)![0]).not.toHaveProperty('receivedBottleVolumeMl');
    } finally {
      shipments[0] = original;
      mockReceive.mockClear();
    }
  });

  it('test_FR_INV_22_view_shipment_detail — xem chi tiết khai báo gửi hàng kèm phần đã chỉnh sửa', async () => {
    const original = shipments[0]!;
    shipments[0] = {
      ...original,
      status: 'DISCREPANCY',
      declaredQuantity: 2,
      receivedQuantity: 2,
      declaredBottleVolumesMl: [500, 500],
      receivedBottleVolumesMl: [500, 300],
      sealCodes: ['E1GNT-80N0D', '9KRYZ-HCY51'],
      receivedSealCodes: ['8JNT2-J97KZ', 'E2SKF-103XP'],
      discrepancyNotes: 'Sai tem và dung tích chai 2',
    };
    try {
      mockUser = BRAND_ADMIN;
      renderScreen(<ShipmentsPage />);
      fireEvent.click(buttonsLabelled('Xem chi tiết')[0]!);
      const dialog = await screen.findByRole('dialog', { name: 'Chi tiết khai báo gửi hàng' });
      expect(within(dialog).getByText('Aurore Matinale')).toBeTruthy();
      expect(within(dialog).getByText('Ngày khai báo')).toBeTruthy();
      expect(within(dialog).getByText('Ngày tiếp nhận')).toBeTruthy();
      expect(within(dialog).getByText('Đã chỉnh sửa đối soát (3 mục)')).toBeTruthy();
      expect(within(dialog).getByText('Chai 1 (mã tem): E1GNT-80N0D → 8JNT2-J97KZ')).toBeTruthy();
      expect(within(dialog).getByText('Chai 2 (mã tem): 9KRYZ-HCY51 → E2SKF-103XP')).toBeTruthy();
      expect(within(dialog).getByText('Chai 2 (dung tích): 500 ml → 300 ml')).toBeTruthy();
    } finally {
      shipments[0] = original;
    }
  });

  it('test_FR_INV_22_excludes_already_used_seals — đã gửi 2 tem, kho sửa 1 tem thì chỉ trừ mã thực nhận', async () => {
    const original = shipments[0]!;
    shipments[0] = {
      ...original,
      status: 'DISCREPANCY',
      declaredQuantity: 2,
      receivedQuantity: 2,
      sealCodes: ['V3VQB-RP66H', '5F3P7-Z8VJR'],
      receivedSealCodes: ['KYOJH-RM9ZS', '5F3P7-Z8VJR'],
    };
    mockUser = BRAND_ADMIN;
    mockEmptyIssues = [
      {
        id: 'issue-1',
        sealCodes: ['V3VQB-RP66H', '5F3P7-Z8VJR', 'KYOJH-RM9ZS', 'TWEY2-YADNF'],
        plannedVolumeMl: 2000,
        createdAt: '2026-12-21T02:00:00Z',
        receivedAt: '2026-12-21T02:00:00Z',
      },
    ];
    try {
      renderAt('/shipments?declare=1&product=prod-1');
      const dialog = await screen.findByRole('dialog');
      await waitFor(() => {
        expect((within(dialog).getByLabelText('Số lượng khai báo') as HTMLInputElement).value).toBe(
          '2',
        );
      });
      expect(within(dialog).getByText(/2 tem \(1000 ml\)/)).toBeTruthy();
      expect(within(dialog).queryByLabelText('Chai 3')).toBeNull();
      fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Mã tem chai 1' }));
      await waitFor(() => {
        const dropdowns = [...document.querySelectorAll('.ant-select-dropdown')].filter(
          (el) => !el.classList.contains('ant-select-dropdown-hidden'),
        );
        const latest = dropdowns.at(-1)!;
        const labels = [...latest.querySelectorAll('.ant-select-item-option')].map((el) =>
          el.textContent?.trim(),
        );
        expect(labels).toEqual(['V3VQB-RP66H', 'TWEY2-YADNF']);
      });
    } finally {
      shipments[0] = original;
    }
  });

  it('test_FR_INV_24_staff_rejects_shipment_with_reason — kho từ chối khai báo kèm lý do bắt buộc', async () => {
    renderScreen(<ShipmentsPage />);
    openTab(/Khai báo gửi hàng/);
    await clickRowAction('Aurore Matinale', 'Từ chối');
    const dialog = await screen.findByRole('dialog', { name: 'Từ chối khai báo gửi hàng' });
    fireEvent.click(
      within(dialog)
        .getAllByText('Từ chối')
        .find((el) => el.closest('button'))!,
    );
    expect(await within(dialog).findByText('Bắt buộc nhập lý do')).toBeTruthy();
    expect(mockRejectShipment).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByRole('textbox', { name: /Lý do từ chối/ }), {
      target: { value: 'Kho hiện vẫn còn đủ chai dự trữ' },
    });
    fireEvent.click(
      within(dialog)
        .getAllByText('Từ chối')
        .find((el) => el.closest('button'))!,
    );
    await waitFor(() =>
      expect(mockRejectShipment).toHaveBeenCalledWith({
        id: 'decl-1',
        reason: 'Kho hiện vẫn còn đủ chai dự trữ',
      }),
    );
  });
});
