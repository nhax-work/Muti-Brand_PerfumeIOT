import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { BottleEventsCard } from './BottleEventsCard';

const event = (extra: Record<string, unknown>) => ({
  id: 'e-1',
  machineId: 'm-1',
  slotId: 's-1',
  slotNumber: 1,
  bottleId: 'b-1',
  bottleIdentifier: 'BTL-001',
  slotRentalId: 'r-1',
  occurredAt: '2026-12-20T03:00:00Z',
  responsibleUserId: null,
  responsibleName: null,
  refillSessionId: null,
  maintenanceTicketId: null,
  ticketNumber: null,
  note: null,
  selfConfirmed: null,
  sealPhotoUrl: null,
  footageRequestId: null,
  footageRequestStatus: null,
  ...extra,
});

vi.mock('./api', () => ({
  useBottleEvents: () => ({
    isLoading: false,
    data: {
      meta: { page: 1, pageSize: 10, total: 3 },
      items: [
        event({
          id: 'e-1',
          kind: 'REMOVED',
          attribution: 'UNATTRIBUTED',
          footageRequestId: 'f-1',
          footageRequestStatus: 'OPEN',
        }),
        event({
          id: 'e-2',
          kind: 'REMOVED',
          attribution: 'MAINTENANCE_TICKET',
          responsibleUserId: 'u-ops',
          responsibleName: 'Trần Vận Hành',
          ticketNumber: 'MNT-20261220-0001',
        }),
        event({
          id: 'e-3',
          kind: 'UNLOCKED',
          attribution: 'USER',
          responsibleUserId: 'u-ops',
          responsibleName: 'Trần Vận Hành',
          selfConfirmed: true,
          note: 'Tem nguyên',
          sealPhotoUrl: '/bottle-event-photos/e-3?sig=x',
        }),
      ],
    },
  }),
}));

beforeAll(installDomStubs);
afterEach(cleanup);

describe('Nhật ký chai (FR-MCH-23)', () => {
  it('test_FR_MCH_23_log_shows_who_flags_and_photo', () => {
    renderScreen(
      <BottleEventsCard
        source={{ kind: 'machine', id: 'm-1' }}
        canOperate
        isBrand={false}
        currentUserId="u-1"
      />,
    );
    expect(screen.getByText('Không rõ người')).toBeTruthy();
    expect(screen.getByText('Trong phiếu bảo trì MNT-20261220-0001')).toBeTruthy();
    expect(screen.getByText('Tự xác nhận')).toBeTruthy();
    expect(screen.getByText('Tem nguyên')).toBeTruthy();
    expect(screen.getByAltText('Ảnh tem')).toBeTruthy();
    expect(screen.getByText('Đang chờ')).toBeTruthy();
  });

  it('test_FR_MCH_23_rental_view_has_no_slot_column', () => {
    renderScreen(
      <BottleEventsCard
        source={{ kind: 'rental', id: 'r-1' }}
        canOperate={false}
        isBrand
        currentUserId="u-brand"
      />,
    );
    expect(screen.queryByRole('columnheader', { name: 'Slot' })).toBeNull();
    expect(screen.getAllByText('Rút bình').length).toBe(2);
  });
});
