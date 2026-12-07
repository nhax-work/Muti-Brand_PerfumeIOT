import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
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
  originalBottles: [],
  platformBottles: [
    {
      id: 'pb-1',
      identifier: 'MA-01-LOT-01-P001',
      volumeMl: 194,
      status: 'IN_STOCK',
      sealCode: 'AB3K7-9XQ2M',
    },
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
const mockSealLabelsFor = vi.fn();

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  useDecantSessions: () => ({ data: { items: [SESSION] }, isLoading: false }),
  useInventoryBatches: () => ({ data: { items: [BATCH] }, isLoading: false }),
  useCreateDecantSession: () => ({ mutateAsync: mockCreate, isPending: false }),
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
  });

  it('test_FR_INV_40_create_requires_photo — không có ảnh chai gốc thì không gửi', async () => {
    mockCreate.mockClear();
    renderScreen(<DecantTab canManage />);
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

  it('test_FR_INV_40_reprint_seals — in lại tem hiện mã tem từng chai', async () => {
    renderScreen(<DecantTab canManage />);
    fireEvent.click(screen.getByText('In lại tem'));
    const labels = await screen.findByTestId('seal-labels');
    expect(mockSealLabelsFor).toHaveBeenLastCalledWith('dec-1');
    expect(within(labels).getByText('AB3K7-9XQ2M')).toBeTruthy();
    expect(within(labels).getByText('MA-01-LOT-01-P001')).toBeTruthy();
  });
});
