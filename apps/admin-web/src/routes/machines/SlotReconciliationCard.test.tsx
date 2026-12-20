import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { SlotReconciliationCard } from './components/SlotReconciliationCard';

const base = {
  customerDispenseCount: 0,
  testDispenseCount: 0,
  customerDispensedMl: 0,
  testDispensedMl: 0,
};

vi.mock('./api', () => ({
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
});
