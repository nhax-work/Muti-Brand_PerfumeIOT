import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import ManualClaimPage from './ManualClaimPage';

const mockPost = vi.fn();

vi.mock('@/shared/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api')>();
  return { ...actual, api: { POST: (...args: unknown[]) => mockPost(...args) } };
});

beforeAll(installDomStubs);

afterEach(() => {
  cleanup();
  mockPost.mockReset();
});

const renderForm = () => renderScreen(<ManualClaimPage />, '/claim/manual?m=M001');

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function pick(label: string, option: string) {
  fireEvent.mouseDown(screen.getByLabelText(label));
  fireEvent.click(await screen.findByText(option));
}

/** `YYYY-MM-DDTHH:mm` giờ địa phương, cách hiện tại `hours` giờ. */
function localInput(hours: number): string {
  const at = new Date(Date.now() + hours * 3_600_000);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

async function fillAll(incident: string, paidAt: string) {
  await pick('Sự cố gặp phải', incident);
  fill('Thời điểm thanh toán', paidAt);
  fill('Số tiền đã chuyển', '42000');
  fill('Nội dung chuyển khoản', ' ORD20261014ABC123 ');
  fill('Email nhận thông báo', 'khach@example.com');
  await pick('Ngân hàng nhận tiền', 'MB Bank');
  fill('Số tài khoản', '0123456789');
  fill('Tên chủ tài khoản', 'nguyen van a');
  fireEvent.click(screen.getByRole('checkbox'));
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu' }));

describe('Form khiếu nại không cần mã (FR-ORD-41)', () => {
  it('test_FR_ORD_41_manual_form_submits_declaration', async () => {
    mockPost.mockResolvedValue({
      data: {
        id: 'abcdef12-0000-4000-8000-000000000000',
        code: 'KN-7F3K9-2QDXA',
        status: 'OPEN',
        amount: '42000.0000',
        currency: 'VND',
        createdAt: '2026-10-14T03:00:00Z',
      },
      response: new Response(null, { status: 201 }),
    });
    renderForm();
    const paidAt = localInput(-2);
    await fillAll('Máy mất điện hoặc tắt màn hình', paidAt);
    submit();

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    // Mã máy lấy sẵn từ tem QR; ô bỏ trống thì không gửi lên.
    expect(mockPost).toHaveBeenCalledWith('/public/manual-refund-claims', {
      body: {
        machineSerial: 'M001',
        incident: 'POWER_LOSS',
        paidAt: new Date(paidAt).toISOString(),
        amount: '42000',
        transferContent: 'ORD20261014ABC123',
        contact: 'khach@example.com',
        locale: 'vi',
        refundAccount: {
          bankBin: '970422',
          accountNumber: '0123456789',
          accountName: 'NGUYEN VAN A',
        },
        consent: true,
      },
    });
    expect(await screen.findByText('KN-7F3K9-2QDXA')).toBeTruthy();
    // Chưa đối chiếu nên biên nhận không hứa số tiền hoàn.
    expect(screen.queryByText(/42\.000/)).toBeNull();
  });

  it('test_FR_ORD_41_other_incident_requires_description_and_past_payment', async () => {
    renderForm();
    await fillAll('Sự cố khác', localInput(26));
    submit();
    expect(await screen.findByText('Vui lòng nhập thông tin này')).toBeTruthy();
    expect(screen.getByText('Thời điểm thanh toán không được ở tương lai')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
