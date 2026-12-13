import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { BatchesTab } from './BatchesTab';
import type { InventoryBatch } from './api';

const mock = vi.hoisted(() => ({ submit: vi.fn() }));
const batch: InventoryBatch = {
  id: 'batch-1',
  brandId: 'brand-1',
  fragranceProductId: 'prod-1',
  batchNumber: 'LOT-CMRV34',
  receivedAt: '2026-12-13T00:00:00Z',
  quantityReceived: 4,
  receivedVolumeMl: 200,
  consumedVolumeMl: 0,
  decantedVolumeMl: 0,
  decantLossMl: 0,
  authenticityStatus: 'NOT_SUBMITTED',
  expiresAt: '2030-12-31T16:59:59.999Z',
};
let noExpiry = false;
vi.mock('./api', () => ({
  useInventoryBatches: () => ({
    data: { items: [{ ...batch, expiresAt: noExpiry ? null : batch.expiresAt }] },
  }),
  useAllBrands: () => ({ data: { items: [] } }),
  useBrandProducts: () => ({ data: { items: [] } }),
  useCreateInventoryBatch: () => ({ mutateAsync: vi.fn() }),
  useSubmitAuthenticity: () => ({ mutateAsync: mock.submit, isPending: false }),
  useApproveAuthenticity: () => ({ mutateAsync: vi.fn() }),
  useRejectAuthenticity: () => ({ mutateAsync: vi.fn() }),
}));
beforeAll(installDomStubs);
beforeEach(() => {
  mock.submit.mockReset().mockResolvedValue({});
  noExpiry = false;
});
afterEach(cleanup);
const url = 'https://translate.google.com/?sl=en&tl=vi&op=translate';
async function open() {
  renderScreen(<BatchesTab canSubmit canReview={false} />);
  fireEvent.click(screen.getByText('Nộp giấy tờ chính hãng'));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Đường dẫn chứng từ'), { target: { value: url } });
  return dialog;
}
describe('Nộp giấy tờ chính hãng', () => {
  it('lô đã có hạn vẫn gửi được nếu không nhập lại ngày, không gọi format trên undefined', async () => {
    const dialog = await open();
    const clear = dialog.querySelector('.ant-picker-clear')!;
    expect(clear).not.toBeNull();
    fireEvent.click(clear);
    await waitFor(() =>
      expect((within(dialog).getByLabelText('Hạn sử dụng của lô') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    fireEvent.click(dialog.querySelector('button.ant-btn-primary')!);
    await waitFor(() =>
      expect(mock.submit).toHaveBeenCalledWith({
        batchId: 'batch-1',
        documentUrl: url,
        documentType: 'PURCHASE_INVOICE',
      }),
    );
  });
  it('lô chưa có hạn vẫn bắt nhập ngày trước khi gửi', async () => {
    noExpiry = true;
    const dialog = await open();
    fireEvent.click(dialog.querySelector('button.ant-btn-primary')!);
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Hạn sử dụng của lô').getAttribute('aria-invalid')).toBe(
        'true',
      ),
    );
    expect(mock.submit).not.toHaveBeenCalled();
  });
});
