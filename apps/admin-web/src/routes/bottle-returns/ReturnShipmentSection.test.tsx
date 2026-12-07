import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { BottleReturn } from './api';
import { ReturnShipmentSection } from './ReturnShipmentSection';

let roles: string[] = [];
vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useAuth: () => ({ user: { id: 'u', roles } }),
}));

const BOTTLE = {
  id: 'bt-1',
  brandId: 'b-1',
  owner: 'BRAND',
  kind: 'PLATFORM',
  batchId: 'batch-1',
  identifier: 'BTL-001',
  status: 'RETURNED_TO_BRAND',
  initialVolumeMl: 100,
  currentEstimatedMl: 45,
} as const;

function makeReturn(overrides: Partial<BottleReturn> = {}): BottleReturn {
  return {
    id: 'ret-1',
    slotRentalId: 'rental-1',
    brandId: 'b-1',
    returnMethod: 'SHIP_TO_BRAND',
    shippingAddress: '12 Nguyễn Huệ',
    readyAt: '2026-11-01T00:00:00Z',
    pickupDeadline: '2026-11-15T00:00:00Z',
    handedOverAt: null,
    recipientName: null,
    trackingNumber: null,
    forfeitedAt: null,
    packingPhotoUrls: [],
    awaitingReceipt: false,
    receivedAt: null,
    autoReceived: false,
    damageReportUntil: null,
    hasPendingDamageReport: false,
    bottles: [BOTTLE],
    createdAt: '2026-11-01T00:00:00Z',
    ...overrides,
  };
}

const received = (until: Date) =>
  makeReturn({
    handedOverAt: '2026-11-02T00:00:00Z',
    packingPhotoUrls: ['https://cdn.test/a.webp'],
    receivedAt: '2026-11-05T00:00:00Z',
    damageReportUntil: until.toISOString(),
  });
const tomorrow = () => new Date(Date.now() + 24 * 3600 * 1000);

const PENDING = {
  id: 'rp-1',
  bottleReturnId: 'ret-1',
  bottleId: 'bt-1',
  bottleIdentifier: 'BTL-001',
  productName: 'Aurore No.5',
  brandId: 'b-1',
  description: 'Vỡ nắp',
  evidenceUrl: 'https://drive.google.com/file',
  status: 'PENDING',
  decidedByName: null,
  decidedAt: null,
  decisionNote: null,
  compensationAmount: null,
  compensationStatus: null,
  noCompensationReason: null,
  createdAt: '2026-11-05T01:00:00Z',
};
let reports: unknown[] = [];

const mockUpload = vi.fn().mockResolvedValue({});
const mockReceive = vi.fn().mockResolvedValue({});
const mockCreate = vi.fn().mockResolvedValue({});
const mockDecide = vi.fn().mockResolvedValue({});
vi.mock('./shipment-api', () => ({
  useAddPackingPhoto: () => ({ mutateAsync: mockUpload, isPending: false }),
  useReceiveReturn: () => ({ mutateAsync: mockReceive, isPending: false }),
  useDamageReports: () => ({ data: { items: reports }, isSuccess: true, error: null }),
  useCreateDamageReport: () => ({ mutateAsync: mockCreate, isPending: false }),
  useDecideDamageReport: () => ({ mutateAsync: mockDecide, isPending: false }),
}));

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  roles = [];
  reports = [];
});

describe('ReturnShipmentSection (FR-EXP-29 ÷ 31)', () => {
  it('kho tải ảnh đóng gói; phiếu nhận tại kho không có phần này', async () => {
    roles = ['INVENTORY_STAFF'];
    const { container } = renderScreen(<ReturnShipmentSection bottleReturn={makeReturn()} />);
    expect(screen.getByText(/Cần ít nhất một ảnh/)).toBeTruthy();
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockUpload.mock.calls[0]![0]).toMatchObject({ id: 'ret-1' });
    cleanup();

    renderScreen(
      <ReturnShipmentSection bottleReturn={makeReturn({ returnMethod: 'WAREHOUSE_PICKUP' })} />,
    );
    expect(screen.queryByText('Ảnh đóng gói')).toBeNull();
  });

  it('thương hiệu xác nhận đã nhận hàng; kho chỉ xem', async () => {
    const inTransit = makeReturn({
      handedOverAt: '2026-11-02T00:00:00Z',
      packingPhotoUrls: ['https://cdn.test/a.webp'],
      awaitingReceipt: true,
    });
    roles = ['INVENTORY_STAFF'];
    renderScreen(<ReturnShipmentSection bottleReturn={inTransit} />);
    expect(screen.getByText(/sau 7 ngày kể từ lúc bàn giao/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xác nhận đã nhận hàng' })).toBeNull();
    cleanup();

    roles = ['BRAND_ADMIN'];
    renderScreen(<ReturnShipmentSection bottleReturn={inTransit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã nhận hàng' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(mockReceive).toHaveBeenCalledWith('ret-1'));
  });

  it('thương hiệu báo hỏng trong hạn; chỉ nhận link https; hết hạn thì không còn form', async () => {
    roles = ['BRAND_ADMIN'];
    renderScreen(<ReturnShipmentSection bottleReturn={received(tomorrow())} />);
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByTitle('BTL-001'));
    fireEvent.change(screen.getByLabelText('Tình trạng chai'), { target: { value: 'Vỡ nắp' } });
    const link = screen.getByLabelText('Link bằng chứng');
    fireEvent.change(link, { target: { value: 'http://example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    expect(await screen.findByText(/phải bắt đầu bằng https/)).toBeTruthy();
    expect(mockCreate).not.toHaveBeenCalled();

    fireEvent.change(link, { target: { value: 'https://example.com/video' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith({
        returnId: 'ret-1',
        body: {
          bottleId: 'bt-1',
          description: 'Vỡ nắp',
          evidenceUrl: 'https://example.com/video',
        },
      }),
    );
    cleanup();

    renderScreen(
      <ReturnShipmentSection bottleReturn={received(new Date('2026-11-07T00:00:00Z'))} />,
    );
    expect(screen.getByText(/Đã hết hạn báo hỏng/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gửi báo cáo' })).toBeNull();
  });

  it('Super Admin mở link an toàn, duyệt được ngay, từ chối phải có lý do', async () => {
    roles = ['PLATFORM_SUPER_ADMIN'];
    reports = [PENDING];
    renderScreen(<ReturnShipmentSection bottleReturn={received(tomorrow())} />);
    const link = screen.getByRole('link', { name: 'Link bằng chứng' });
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('(drive.google.com)')).toBeTruthy();

    const reject = screen.getByRole('button', { name: 'Từ chối' }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
    await waitFor(() =>
      expect(mockDecide).toHaveBeenCalledWith({ id: 'rp-1', approve: true, note: '' }),
    );
    fireEvent.change(screen.getByPlaceholderText(/Ghi chú/), {
      target: { value: 'Chai nguyên vẹn' },
    });
    fireEvent.click(reject);
    await waitFor(() =>
      expect(mockDecide).toHaveBeenCalledWith({
        id: 'rp-1',
        approve: false,
        note: 'Chai nguyên vẹn',
      }),
    );
  });

  it('đã duyệt mà không được đền thì hiện lý do', () => {
    roles = ['BRAND_ADMIN'];
    reports = [
      {
        ...PENDING,
        status: 'APPROVED',
        decidedAt: '2026-11-06T00:00:00Z',
        noCompensationReason: 'COVERAGE_USED_UP',
      },
    ];
    renderScreen(<ReturnShipmentSection bottleReturn={received(tomorrow())} />);
    expect(
      screen.getByText('Không có khoản bồi thường: đã hết hạn mức bồi thường của hóa đơn'),
    ).toBeTruthy();
  });
});
