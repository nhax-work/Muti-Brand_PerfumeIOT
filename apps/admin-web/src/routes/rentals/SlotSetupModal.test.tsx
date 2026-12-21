import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Modal } from 'antd';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EmptyBottleIssue, InventoryBatch, ShipmentDeclaration } from '@/routes/shipments/api';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { Product, SlotRental } from './api';
import { SlotSetupModal } from './SlotSetupModal';

const mockNavigate = vi.fn();
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => mockNavigate,
}));

const product = (id: string, name: string, extra: Partial<Product> = {}): Product => ({
  id,
  brandId: 'b-1',
  sku: `SKU-${id}`,
  name,
  defaultPrice: '30000.0000',
  currency: 'VND',
  status: 'ACTIVE',
  allergenCodes: [],
  otherAllergens: null,
  ...extra,
});

let mockProducts: Product[] = [];
let mockShipments: Partial<ShipmentDeclaration>[] = [];
let mockEmptyIssues: Partial<EmptyBottleIssue>[] = [];
let mockBatches: Partial<InventoryBatch>[] = [];
const mockAssign = vi.fn().mockResolvedValue({});
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  useBrandProducts: () => ({ data: { items: mockProducts }, isLoading: false }),
  useAssignProduct: () => ({ mutateAsync: mockAssign, isPending: false }),
}));
vi.mock('@/routes/shipments/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/routes/shipments/api')>()),
  useShipmentDeclarations: () => ({ data: { items: mockShipments } }),
  useEmptyBottleIssues: () => ({ data: { items: mockEmptyIssues } }),
  useInventoryBatches: () => ({ data: { items: mockBatches } }),
}));

const baseRental: SlotRental = {
  id: 'r-1',
  slotId: 's-1',
  brandId: 'b-1',
  status: 'DRAFT',
  stage: 'AWAITING_STOCK',
  startsAt: '2026-11-11T00:00:00Z',
  endsAt: '2027-02-11T00:00:00Z',
  currency: 'VND',
  fragranceProductId: null,
  pricePerSpray: null,
};

beforeAll(installDomStubs);

afterEach(() => {
  // Hộp xác nhận (Modal.confirm) gắn ngoài cây React — cleanup() không gỡ được.
  Modal.destroyAll();
  cleanup();
  mockNavigate.mockReset();
  mockAssign.mockClear();
  mockProducts = [];
  mockShipments = [];
  mockEmptyIssues = [];
  mockBatches = [];
});

function renderModal(
  rental: SlotRental = baseRental,
  extra: { onClose?: () => void; initialProductId?: string } = {},
) {
  renderScreen(
    <SlotSetupModal
      open
      rental={rental}
      slotLabel="Máy Landmark 81 #1 · Slot #1"
      locationName="Vincom Landmark 81"
      onClose={extra.onClose ?? vi.fn()}
      initialProductId={extra.initialProductId}
    />,
  );
  return screen.findByRole('dialog');
}

/** Đường dẫn mà nút đã điều hướng tới, tách thành pathname + tham số để so cho dễ. */
function navigatedTo(): URL {
  return new URL(mockNavigate.mock.calls.at(-1)![0] as string, 'http://x');
}

describe('SlotSetupModal — cấu hình slot (FR-SLT-27, ADR-0023)', () => {
  it('chưa có sản phẩm: giải thích, nút Tạo sản phẩm dẫn sang trang Sản phẩm kèm đường quay lại', async () => {
    const dialog = await renderModal();
    expect(within(dialog).getByText(/chưa có sản phẩm nào/)).toBeTruthy();
    fireEvent.click(within(dialog).getAllByText('Tạo sản phẩm').at(-1)!);
    const url = navigatedTo();
    expect(url.pathname).toBe('/products');
    expect(url.searchParams.get('new')).toBe('1');
    expect(url.searchParams.get('returnTo')).toBe('/?configure=r-1');
  });

  it('nút Tạo sản phẩm luôn có trong khối sản phẩm, kể cả khi đã có sản phẩm', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    const dialog = await renderModal();
    fireEvent.click(within(dialog).getByText('Tạo sản phẩm'));
    expect(navigatedTo().pathname).toBe('/products');
  });

  it('giá đi theo sản phẩm: hiện giá của sản phẩm đã chọn, không có ô nhập giá', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale', { defaultPrice: '25000.0000' })];
    const dialog = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
    expect(within(dialog).getByText('Giá mỗi lượt xịt: 25.000 VND')).toBeTruthy();
    expect(within(dialog).queryByRole('spinbutton')).toBeNull();
    // Chưa đổi gì thì không có gì để lưu.
    expect(within(dialog).getByText('Lưu cấu hình').closest('button')!.disabled).toBe(true);
  });

  it('sản phẩm vừa tạo được chọn sẵn; Lưu gán sản phẩm, giữ modal mở và hiện bước tiếp theo', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale'), product('p-new', 'Aurore Soir')];
    const onClose = vi.fn();
    // Gán lần đầu sản phẩm chưa có hàng: không có hậu quả gì cần hỏi lại (ADR-0035).
    const dialog = await renderModal(baseRental, { onClose, initialProductId: 'p-new' });
    expect(within(dialog).getByText('Aurore Soir')).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Lưu cấu hình'));
    await waitFor(() =>
      expect(mockAssign).toHaveBeenCalledWith({ rentalId: 'r-1', fragranceProductId: 'p-new' }),
    );
    // Không đóng modal: bước tiếp theo (xin chai rỗng) hiện ngay cho sản phẩm vừa lưu; gửi hàng còn chờ.
    expect(
      await within(dialog).findByText('Làm sau khi đã nhận chai rỗng từ kho nền tảng.'),
    ).toBeTruthy();
    expect(within(dialog).getByText('Lưu cấu hình').closest('button')!.disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('chưa có phiếu chai rỗng: hiện bước Khai báo chai rỗng dẫn sang tab cấp chai rỗng', async () => {
    mockEmptyIssues = [];
    mockProducts = [product('p-1', 'Aurore Matinale')];
    const dialog = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
    fireEvent.click(
      within(dialog)
        .getAllByText('Khai báo chai rỗng')
        .find((el) => el.closest('button'))!,
    );
    const url = navigatedTo();
    expect(url.pathname).toBe('/shipments');
    expect(url.searchParams.get('tab')).toBe('empty-bottles');
  });

  it('chưa nhận chai rỗng: bước Gửi hàng chỉ chờ, chưa có nút khai báo (ADR-0065 mục 2)', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    for (const status of ['REQUESTED', 'ISSUED'] as const) {
      mockEmptyIssues = [{ id: 'e-1', status }];
      const dialog = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
      const note = within(dialog).getByText('Làm sau khi đã nhận chai rỗng từ kho nền tảng.');
      expect(note.closest('.ant-steps-item')?.className).toContain('ant-steps-item-wait');
      expect(within(dialog).queryByText('Khai báo gửi hàng')).toBeNull();
      cleanup();
    }
  });

  it('chưa khai báo gửi hàng: bước Gửi hàng có nút khai báo, chọn sẵn sản phẩm và quay lại slot', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    mockEmptyIssues = [{ id: 'e-1', status: 'RECEIVED' }];
    const dialog = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
    fireEvent.click(within(dialog).getByText('Khai báo gửi hàng'));
    const url = navigatedTo();
    expect(url.pathname).toBe('/shipments');
    expect(url.searchParams.get('declare')).toBe('1');
    expect(url.searchParams.get('product')).toBe('p-1');
    expect(url.searchParams.get('returnTo')).toBe('/?configure=r-1');
  });

  it('đã khai báo thì chờ kho; kho nhận rồi mà lô chưa có giấy tờ thì có nút nộp giấy tờ', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    mockShipments = [{ id: 'd-1', fragranceProductId: 'p-1', status: 'DECLARED' }];
    const first = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
    const declaredNote = within(first).getByText('Đã khai báo, chờ kho nhận hàng.');
    // Thương hiệu đã làm xong phần mình ở bước Gửi hàng: bước được đánh dấu xong, không còn đang làm.
    expect(declaredNote.closest('.ant-steps-item')?.className).toContain('ant-steps-item-finish');
    cleanup();

    mockShipments = [{ id: 'd-1', fragranceProductId: 'p-1', status: 'RECEIVED' }];
    mockBatches = [{ id: 'b-1', fragranceProductId: 'p-1', authenticityStatus: 'NOT_SUBMITTED' }];
    const dialog = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
    expect(within(dialog).getByText('Kho đã nhận hàng.')).toBeTruthy();
    fireEvent.click(within(dialog).getByText('Nộp giấy tờ'));
    const url = navigatedTo();
    expect(url.pathname).toBe('/shipments');
    expect(url.searchParams.get('tab')).toBe('batches');
  });

  it('giấy tờ đã duyệt thì chỉ còn chờ nhân viên lắp chai', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    mockShipments = [{ id: 'd-1', fragranceProductId: 'p-1', status: 'RECEIVED' }];
    mockBatches = [{ id: 'b-1', fragranceProductId: 'p-1', authenticityStatus: 'APPROVED' }];
    const dialog = await renderModal({ ...baseRental, fragranceProductId: 'p-1' });
    expect(within(dialog).getByText('Giấy tờ đã được duyệt.')).toBeTruthy();
    expect(within(dialog).getByText(/Nhân viên nền tảng lắp chai/)).toBeTruthy();
  });
});

/** Nút OK của hộp xác nhận — cùng chữ với nút Lưu ở chân pop-up, hộp xác nhận hiện sau nên nằm cuối. */
function confirmOk(): HTMLElement {
  return screen.getAllByText('Lưu cấu hình').at(-1)!.closest('button')!;
}

describe('SlotSetupModal — khóa và xác nhận đổi sản phẩm (FR-SLT-28, ADR-0035)', () => {
  const paidRental: SlotRental = {
    ...baseRental,
    paidAt: '2026-11-11T12:00:00Z',
    fragranceProductId: 'p-1',
  };

  it('slot đã lắp chai: chỉ xem sản phẩm, nêu lý do, không còn nút Lưu hay Tạo sản phẩm', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale'), product('p-2', 'Aurore Nocturne')];
    const dialog = await renderModal({
      ...paidRental,
      status: 'ACTIVE',
      stage: 'ACTIVE',
      productLockReason: 'INSTALLED',
    });
    expect(
      within(dialog).getByText('Slot đã lắp chai nên sản phẩm giữ nguyên tới hết hóa đơn.'),
    ).toBeTruthy();
    expect(within(dialog).queryByText('Lưu cấu hình')).toBeNull();
    expect(within(dialog).queryByText('Tạo sản phẩm')).toBeNull();
    expect(within(dialog).getByText('Đóng')).toBeTruthy();
    expect(dialog.querySelector('.ant-select-disabled')).not.toBeNull();
  });

  it('kho đã có hàng hoặc đang nạp: nêu đúng lý do khóa', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    const stock = await renderModal({ ...paidRental, productLockReason: 'STOCK_IN_WAREHOUSE' });
    expect(within(stock).getByText(/Kho đã có hàng của sản phẩm này/)).toBeTruthy();
    cleanup();

    const refill = await renderModal({ ...paidRental, productLockReason: 'REFILL_IN_PROGRESS' });
    expect(within(refill).getByText(/Kho đang nạp chai cho slot/)).toBeTruthy();
  });

  it('đổi sang sản phẩm chưa có hàng: xác nhận nêu kho chuẩn bị lại, hạn lắp chai và lô đang gửi', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale'), product('p-2', 'Aurore Nocturne')];
    mockShipments = [{ id: 'd-1', fragranceProductId: 'p-1', status: 'DECLARED' }];
    const dialog = await renderModal(paidRental, { initialProductId: 'p-2' });

    fireEvent.click(within(dialog).getByText('Lưu cấu hình'));

    // antd ghi tiêu đề hai lần: bản ẩn cho trình đọc màn hình và bản hiển thị.
    expect((await screen.findAllByText('Đổi sản phẩm của slot?')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Kho sẽ được báo để chuẩn bị lại hàng/)).toBeTruthy();
    // Thanh toán 11/11 + RENTAL_MAX_STOCKING_DAYS = 30 ngày.
    expect(screen.getByText(/Hạn lắp chai vẫn là 11\/12\/2026/)).toBeTruthy();
    expect(screen.getByText(/Lô Aurore Matinale bạn đang gửi về kho/)).toBeTruthy();
    expect(mockAssign).not.toHaveBeenCalled();

    fireEvent.click(confirmOk());
    await waitFor(() =>
      expect(mockAssign).toHaveBeenCalledWith({ rentalId: 'r-1', fragranceProductId: 'p-2' }),
    );
  });

  it('gán sản phẩm đã có hàng trong kho: báo trước sau khi lưu sẽ không đổi được', async () => {
    mockProducts = [product('p-1', 'Aurore Matinale')];
    mockBatches = [{ id: 'b-1', fragranceProductId: 'p-1', authenticityStatus: 'PENDING' }];
    const dialog = await renderModal(
      { ...baseRental, paidAt: '2026-11-11T12:00:00Z' },
      { initialProductId: 'p-1' },
    );

    fireEvent.click(within(dialog).getByText('Lưu cấu hình'));

    // antd ghi tiêu đề hai lần: bản ẩn cho trình đọc màn hình và bản hiển thị.
    expect((await screen.findAllByText('Gán sản phẩm cho slot?')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Kho đã nhận hàng Aurore Matinale/)).toBeTruthy();
    expect(screen.queryByText(/Kho sẽ được báo/)).toBeNull();
  });

  it('slot mới thanh toán: làm mới các bước cấu hình, không lấy phiếu chai rỗng/gửi hàng/lô cũ', async () => {
    mockProducts = [product('p-1', 'cocvang')];
    mockEmptyIssues = [{ id: 'ei-old', status: 'RECEIVED', createdAt: '2026-12-20T01:00:00Z' }];
    mockShipments = [
      {
        id: 'd-old',
        fragranceProductId: 'p-1',
        status: 'RECEIVED',
        createdAt: '2026-12-20T02:00:00Z',
      },
    ];
    mockBatches = [
      {
        id: 'b-old',
        fragranceProductId: 'p-1',
        authenticityStatus: 'APPROVED',
        receivedAt: '2026-12-20T03:00:00Z',
      },
    ];
    const dialog = await renderModal({
      ...baseRental,
      fragranceProductId: 'p-1',
      paidAt: '2026-12-21T08:00:00Z',
    });

    expect(within(dialog).getByRole('button', { name: 'Khai báo chai rỗng' })).toBeTruthy();
    expect(within(dialog).queryByText('Đã nhận chai rỗng từ kho nền tảng.')).toBeNull();
    expect(within(dialog).queryByText('Kho đã nhận hàng.')).toBeNull();
  });
});
