import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { SlotReconciliationCard } from './components/SlotReconciliationCard';

const base = {
  customerDispenseCount: 0,
  testDispenseCount: 0,
  customerDispensedMl: 0,
  testDispensedMl: 0,
};

const confirm = vi.fn();

vi.mock('./api', () => ({
  useConfirmSlotBottle: () => ({ mutate: confirm, isPending: false }),
  useSlotReconciliation: () => ({
    isLoading: false,
    data: [
      {
        ...base,
        slotId: 's-1',
        slotNumber: 1,
        systemHasBottle: true,
        bottle: {
          bottleId: 'b-1',
          identifier: 'BTL-001',
          productName: 'Aurore No.5',
          installedAt: '2026-12-01T00:00:00Z',
          initialVolumeMl: 50,
        },
        reportedPresence: 'ABSENT',
        reportedAt: '2026-12-19T03:00:00Z',
        result: 'MISMATCH',
        customerDispenseCount: 120,
        customerDispensedMl: 14.4,
        testDispenseCount: 3,
        testDispensedMl: 0.36,
        remainingMl: 35.24,
        bottleCheckRequiredAt: '2026-12-19T03:00:05Z',
      },
      {
        ...base,
        slotId: 's-2',
        slotNumber: 2,
        systemHasBottle: false,
        bottle: null,
        reportedPresence: 'UNKNOWN',
        reportedAt: null,
        result: 'UNKNOWN',
        remainingMl: null,
      },
    ],
  }),
}));

beforeAll(installDomStubs);
afterEach(cleanup);

describe('Đối chiếu bình (FR-IOT-16)', () => {
  it('test_FR_IOT_16_card_shows_system_record_beside_machine_report', () => {
    renderScreen(<SlotReconciliationCard machineId="m-1" />);
    expect(screen.getByText('Đối chiếu bình')).toBeTruthy();
    expect(screen.getByText('BTL-001')).toBeTruthy();
    expect(screen.getByText('Lệch')).toBeTruthy();
    expect(screen.getByText('Không có chai')).toBeTruthy();
    // Lượt khách và lượt thử tách riêng, kèm số ml ước tính.
    expect(screen.getByText('120 lượt · 14,4 ml')).toBeTruthy();
    expect(screen.getByText('3 lượt · 0,36 ml')).toBeTruthy();
    expect(screen.getByText('35,24 ml')).toBeTruthy();
    expect(screen.getAllByText('Chưa xác định').length).toBeGreaterThan(0);
  });

  it('test_FR_MCH_21_locked_slot_shows_badge_and_seal_code_unlock', async () => {
    renderScreen(<SlotReconciliationCard machineId="m-1" canOperate />);
    expect(screen.getByText('Đang khóa: bình bị rút')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nhập lại mã tem' }));
    fireEvent.change(await screen.findByLabelText('Mã tem'), { target: { value: 'ab3k7-9xq2m' } });
    // ADR-0066 mục 4: chưa có ảnh tem thì không gửi.
    fireEvent.click(screen.getAllByRole('button', { name: 'Nhập lại mã tem' }).at(-1)!);
    expect(await screen.findByText('Cần chụp ảnh tem trên chai')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();

    const photo = new File(['x'], 'tem.png', { type: 'image/png' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [photo] } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: 'Tem nguyên' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Nhập lại mã tem' }).at(-1)!);
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        { slotId: 's-1', sealCode: 'ab3k7-9xq2m', photo, note: 'Tem nguyên' },
        expect.anything(),
      ),
    );
  });

  it('test_FR_MCH_21_unlock_hidden_without_machine_operate', () => {
    renderScreen(<SlotReconciliationCard machineId="m-1" />);
    expect(screen.getByText('Đang khóa: bình bị rút')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nhập lại mã tem' })).toBeNull();
  });
});
