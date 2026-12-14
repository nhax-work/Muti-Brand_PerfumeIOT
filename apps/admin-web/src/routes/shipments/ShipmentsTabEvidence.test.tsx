import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { message } from 'antd';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { ShipmentsTab } from './ShipmentsTab';
import { ShipmentEvidenceGallery } from './ShipmentEvidence';
import type { ShipmentDeclaration, ShipmentEvidence } from './api';

const mock = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn(), receive: vi.fn() }));
const declaration: ShipmentDeclaration = {
  id: 'decl-1',
  brandId: 'brand-1',
  fragranceProductId: 'prod-1',
  productName: 'Rose',
  declaredQuantity: 10,
  declaredBottleVolumeMl: 50,
  status: 'DECLARED',
  createdAt: '2026-12-13T00:00:00Z',
  photos: [],
};
const evidence: ShipmentEvidence = {
  id: 'e-1',
  url: 'https://media.test/proof.webp',
  contentType: 'image/webp',
  mediaType: 'IMAGE',
  createdAt: '2026-12-13T00:00:00Z',
};
vi.mock('./api', () => ({
  useShipmentDeclarations: () => ({ data: { items: [declaration] }, isLoading: false }),
  useEmptyBottleIssues: () => ({ data: { items: [] }, isLoading: false }),
  useBrandProducts: () => ({ data: { items: [] } }),
  useCreateShipmentDeclaration: () => ({ mutateAsync: vi.fn() }),
  useReceiveShipment: () => ({ mutateAsync: mock.receive, isPending: false }),
  useRejectShipment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProductInStockBottles: () => ({ data: { items: [] }, isLoading: false }),
  useAddShipmentPhoto: () => ({ mutateAsync: vi.fn() }),
  useAddShipmentEvidence: () => ({ mutateAsync: mock.add, isPending: false }),
  useDeleteShipmentEvidence: () => ({ mutateAsync: mock.remove, isPending: false }),
}));
vi.mock('./ShipmentPhotos', () => ({
  PhotoPicker: () => null,
  ShipmentPhotoGallery: () => null,
  ShipmentPhotosModal: () => null,
}));
beforeAll(installDomStubs);
beforeEach(() => {
  mock.add.mockReset().mockResolvedValue({ ...declaration, discrepancyEvidence: [evidence] });
  mock.receive.mockReset().mockResolvedValue({ batch: null });
  vi.mocked(message.error).mockClear();
});
afterEach(cleanup);
async function openReceive() {
  renderScreen(<ShipmentsTab canDeclare={false} canReceive />);
  fireEvent.click(screen.getByText('Tiếp nhận & Đối soát'));
  return screen.findByRole('dialog');
}
describe('Ô bằng chứng đối soát', () => {
  it('chỉ hiện khi lệch số lượng, chặn xác nhận thiếu bằng chứng và cho tiếp nhận sau khi tải ảnh', async () => {
    const dialog = await openReceive();
    expect(within(dialog).queryByText('Bằng chứng chênh lệch')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Số lượng thực nhận'), {
      target: { value: '9' },
    });
    expect(await within(dialog).findByText('Bằng chứng chênh lệch')).toBeDefined();
    fireEvent.change(within(dialog).getByLabelText('Số hiệu lô'), { target: { value: 'LOT-1' } });
    fireEvent.change(within(dialog).getByLabelText('Ghi chú chênh lệch'), {
      target: { value: 'Thiếu một chai' },
    });
    fireEvent.click(within(dialog).getByText('Xác nhận tiếp nhận'));
    await waitFor(() =>
      expect(message.error).toHaveBeenCalledWith(
        expect.stringContaining('ít nhất một ảnh hoặc video'),
      ),
    );
    expect(mock.receive).not.toHaveBeenCalled();
    const file = new File(['png'], 'proof.png', { type: 'image/png' });
    fireEvent.change(dialog.querySelector('input[type=file]')!, { target: { files: [file] } });
    await waitFor(() => expect(within(dialog).getByAltText('Bằng chứng chênh lệch')).toBeDefined());
    fireEvent.click(within(dialog).getByText('Xác nhận tiếp nhận'));
    await waitFor(() =>
      expect(mock.receive).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'decl-1', receivedQuantity: 9, batchNumber: 'LOT-1' }),
      ),
    );
  });
  it('đổi số lượng về khớp thì ẩn ô bằng chứng', async () => {
    const dialog = await openReceive();
    const quantity = within(dialog).getByLabelText('Số lượng thực nhận');
    fireEvent.change(quantity, { target: { value: '0' } });
    expect(await within(dialog).findByText('Bằng chứng chênh lệch')).toBeDefined();
    fireEvent.change(quantity, { target: { value: '10' } });
    await waitFor(() => expect(within(dialog).queryByText('Bằng chứng chênh lệch')).toBeNull());
  });
  it('bản xem có video điều khiển được, không có nút xóa của kho', () => {
    renderScreen(
      <ShipmentEvidenceGallery
        evidence={[
          {
            ...evidence,
            mediaType: 'VIDEO',
            contentType: 'video/mp4',
            url: 'https://media.test/proof.mp4',
          },
        ]}
      />,
    );
    expect(document.querySelector('video')?.controls).toBe(true);
    expect(screen.queryByLabelText('Xóa bằng chứng')).toBeNull();
  });
});
