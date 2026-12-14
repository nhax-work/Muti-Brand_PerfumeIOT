import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clickRowAction, installDomStubs, renderScreen } from '@/test-utils';
import { DecantTab } from './DecantTab';
import type { DecantSealLabel, DecantSession, InventoryBatch } from './api';

const BATCH: InventoryBatch = {
  id: 'batch-1',
  brandId: 'brand-1',
  fragranceProductId: 'prod-1',
  productName: 'Aurore Matinale',
  batchNumber: 'LOT-01',
  receivedAt: '2026-10-21T10:00:00Z',
  quantityReceived: 4,
  receivedVolumeMl: 400,
  consumedVolumeMl: 0,
  decantedVolumeMl: 198,
  decantLossMl: 2,
  authenticityStatus: 'APPROVED',
};

const SESSION: DecantSession = {
  id: 'dec-1',
  brandId: 'brand-1',
  brandName: 'Maison Aurore',
  batchId: 'batch-1',
  batchNumber: 'LOT-01',
  fragranceProductId: 'prod-1',
  productName: 'Aurore Matinale',
  originalCount: 2,
  volumeInMl: 200,
  volumeOutMl: 194,
  lossMl: 6,
  lossPercent: 3,
  notes: 'Đổ tràn khi rót',
  photos: [{ url: 'https://cdn.test/decants/a.webp' }],
  performedBy: 'u-inv',
  performedByName: 'Trần Kho',
  createdAt: '2026-11-02T08:00:00Z',
  originalBottles: [
    { id: 'ob-1', identifier: 'LOT-01-001', volumeMl: 100, status: 'DECANTED', sealCode: null },
    { id: 'ob-2', identifier: 'LOT-01-002', volumeMl: 100, status: 'DECANTED', sealCode: null },
  ],
  platformBottles: [
    {
      id: 'pb-1',
      identifier: 'MA-01-LOT-01-P001',
      volumeMl: 194,
      status: 'IN_STOCK',
      sealCode: 'AB3K7-9XQ2M',
    },
  ],
  cancelledAt: null,
  cancelledBy: null,
  cancelledByName: null,
  cancelReason: null,
  cancelledBottles: [],
};

/** Phiếu đã hủy (ADR-0041): không còn chai, chỉ còn danh sách chai đã đổi. */
const CANCELLED: DecantSession = {
  ...SESSION,
  id: 'dec-0',
  batchNumber: 'LOT-00',
  volumeInMl: 500,
  volumeOutMl: 500,
  lossMl: 0,
  lossPercent: 0,
  notes: null,
  performedByName: 'Lê Kho',
  originalBottles: [],
  platformBottles: [],
  cancelledAt: '2026-11-01T08:00:00Z',
  cancelledBy: 'u-inv',
  cancelledByName: 'Trần Kho',
  cancelReason: 'Nhập 5 chai nhưng đổ vào 1 chai',
  cancelledBottles: [
    { identifier: 'LOT-00-001', kind: 'ORIGINAL', volumeMl: 100 },
    { identifier: 'MA-01-LOT-00-P001', kind: 'PLATFORM', volumeMl: 100 },
  ],
};

const LABELS: DecantSealLabel[] = [
  {
    bottleId: 'pb-1',
    identifier: 'MA-01-LOT-01-P001',
    sealCode: 'AB3K7-9XQ2M',
    brandName: 'Maison Aurore',
    productName: 'Aurore Matinale',
    volumeMl: 194,
    expiresAt: '2027-10-01T00:00:00Z',
  },
];

const mockCreate = vi.fn().mockResolvedValue({ id: 'dec-new' });
const mockCancel = vi.fn().mockResolvedValue({ id: 'dec-1' });
const mockSealLabelsFor = vi.fn();

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  useDecantSessions: () => ({ data: { items: [SESSION, CANCELLED] }, isLoading: false }),
  useInventoryBatches: () => ({ data: { items: [BATCH] }, isLoading: false }),
  useCreateDecantSession: () => ({ mutateAsync: mockCreate, isPending: false }),
  useCancelDecantSession: () => ({ mutateAsync: mockCancel, isPending: false }),
  useSealLabels: (id: string | null) => {
    mockSealLabelsFor(id);
    return { data: id ? LABELS : undefined, isLoading: false };
  },
}));

beforeAll(installDomStubs);
afterEach(cleanup);

describe('DecantTab (FR-INV-40, ADR-0038 mục 5)', () => {
  it('test_FR_INV_40_lists_sessions — phiếu chiết hiện ml vào/ra, hao hụt và chai nền tảng', () => {
    renderScreen(<DecantTab canManage />);
    expect(screen.getByText('LOT-01')).toBeTruthy();
    expect(screen.getByText('Vào 200 ml → ra 194 ml')).toBeTruthy();
    expect(screen.getByText('Hao hụt 6 ml (3%)')).toBeTruthy();
    expect(screen.getByText('MA-01-LOT-01-P001 · 194 ml')).toBeTruthy();
    expect(screen.getByText('Trần Kho')).toBeTruthy();
  });

  it('test_FR_INV_40_brand_view_read_only — thương hiệu chỉ xem, không tạo phiếu, không in tem', () => {
    renderScreen(<DecantTab canManage={false} />);
    expect(screen.queryByText('Tạo phiếu chiết')).toBeNull();
    expect(screen.queryByText('In lại tem')).toBeNull();
    expect(screen.queryByText('Hủy phiếu')).toBeNull();
  });

  it('test_FR_INV_40_cancel_session — hủy phiếu: nêu chai về kho, chai bị xóa, bắt lý do rồi gửi', async () => {
    mockCancel.mockClear();
    renderScreen(<DecantTab canManage />);
    // Phiếu đã hủy không còn thao tác nào, nên chỉ phiếu còn hiệu lực có nút ⋮.
    expect(screen.getAllByRole('button', { name: 'Thao tác khác' })).toHaveLength(1);
    await clickRowAction('Trần Kho', /Hủy phiếu/);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/LOT-01-001, LOT-01-002/)).toBeTruthy();
    expect(within(dialog).getByText(/MA-01-LOT-01-P001/)).toBeTruthy();

    const ok = within(dialog)
      .getAllByRole('button')
      .find((b) => b.textContent === 'Hủy phiếu')!;
    fireEvent.click(ok);
    await waitFor(() => expect(within(dialog).getByText('Bắt buộc nhập')).toBeTruthy());
    expect(mockCancel).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Lý do hủy'), {
      target: { value: '  Nhập sai số chai  ' },
    });
    fireEvent.click(ok);
    await waitFor(() =>
      expect(mockCancel).toHaveBeenCalledWith({ id: 'dec-1', reason: 'Nhập sai số chai' }),
    );
  });

  it('test_FR_INV_40_cancelled_session_view — phiếu đã hủy hiện nhãn, lý do, mã chai cũ gạch ngang', () => {
    renderScreen(<DecantTab canManage />);
    expect(screen.getByText('Đã hủy')).toBeTruthy();
    expect(screen.getByTestId('decant-cancelled-info').textContent).toContain(
      'Trần Kho: Nhập 5 chai nhưng đổ vào 1 chai',
    );
    expect(screen.getByText('MA-01-LOT-00-P001 · 100 ml').closest('del')).toBeTruthy();
    expect(screen.getAllByText('In lại tem')).toHaveLength(1);
  });

  it('test_FR_INV_40_create_requires_photo — không có ảnh chai gốc thì không gửi', async () => {
    mockCreate.mockClear();
    renderScreen(<DecantTab canManage canCreate />);
    fireEvent.click(screen.getByText('Tạo phiếu chiết'));
    const dialog = await screen.findByRole('dialog');
    const ok = within(dialog)
      .getAllByText('Tạo phiếu chiết')
      .find((el) => el.closest('button'))!;
    fireEvent.click(ok);
    await waitFor(() =>
      expect(
        within(dialog).getByText('Bắt buộc chụp ảnh chai gốc còn niêm phong trước khi mở'),
      ).toBeTruthy(),
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('test_FR_INV_40_create_estimate — chọn lô và số chai gốc thì hiện ml đổ vào, ra và hao hụt', async () => {
    renderScreen(<DecantTab canManage canCreate />);
    fireEvent.click(screen.getByText('Tạo phiếu chiết'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getAllByRole('combobox')[0]!);
    fireEvent.click(
      await screen.findByText('LOT-01 · Aurore Matinale', {
        selector: '.ant-select-item-option-content',
      }),
    );
    fireEvent.change(within(dialog).getByLabelText('Số chai gốc đem đổ'), {
      target: { value: '4' },
    });
    expect((await screen.findByTestId('decant-original-estimate')).textContent).toBe(
      'Khoảng 400 ml nước hoa (4 chai × 100 ml).',
    );
    fireEvent.change(within(dialog).getByLabelText('Chai 1'), { target: { value: '396' } });
    expect((await screen.findByTestId('decant-summary')).textContent).toBe(
      'Chai gốc khoảng 400 ml → chai nền tảng 396 ml, hao hụt khoảng 4 ml.',
    );
  });

  it('test_FR_INV_40_reprint_seals — in lại tem hiện mã tem từng chai', async () => {
    renderScreen(<DecantTab canManage />);
    fireEvent.click(screen.getByText('In lại tem'));
    const labels = await screen.findByTestId('seal-labels');
    expect(mockSealLabelsFor).toHaveBeenLastCalledWith('dec-1');
    expect(within(labels).getByText('AB3K7-9XQ2M')).toBeTruthy();
    expect(within(labels).getByText('MA-01-LOT-01-P001')).toBeTruthy();
  });
});
