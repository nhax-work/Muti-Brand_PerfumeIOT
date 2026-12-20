import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { Machine } from './api';
import { MachineStaffCard } from './components/MachineStaffCard';

const save = vi.fn();

vi.mock('./api', () => ({
  useSetMachineStaff: () => ({ mutate: save, isPending: false }),
}));
vi.mock('@/shared/lookups', () => ({
  usePlatformStaffOptions: (role: string) => ({
    loading: false,
    options:
      role === 'OPERATIONS_STAFF'
        ? [
            { value: 'ops-1', label: 'Trần Vận Hành', disabled: false },
            { value: 'ops-2', label: 'Lê Chưa Thẻ', disabled: true },
          ]
        : [{ value: 'inv-1', label: 'Phạm Kho', disabled: false }],
  }),
}));

const machine = {
  id: 'm-1',
  operationsStaffId: null,
  inventoryStaffId: 'inv-1',
  operationsStaffName: null,
  inventoryStaffName: 'Phạm Kho',
} as unknown as Machine;

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  save.mockReset();
});

describe('Người phụ trách máy (FR-MCH-22)', () => {
  it('test_FR_MCH_22_staff_read_only_for_non_super_admin', () => {
    renderScreen(<MachineStaffCard machine={machine} canEdit={false} />);
    expect(screen.getByText('Phạm Kho')).toBeTruthy();
    expect(screen.getByText('Chưa có người phụ trách')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull();
  });

  it('test_FR_MCH_22_super_admin_picks_staff_without_identity_disabled', async () => {
    renderScreen(<MachineStaffCard machine={machine} canEdit />);
    fireEvent.mouseDown(screen.getByLabelText('Nhân viên vận hành'));
    const noCard = await screen.findByText('Lê Chưa Thẻ — chưa có CCCD');
    expect(noCard.closest('.ant-select-item-option-disabled')).toBeTruthy();
    fireEvent.click(screen.getByText('Trần Vận Hành'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        { id: 'm-1', operationsStaffId: 'ops-1', inventoryStaffId: 'inv-1' },
        expect.anything(),
      ),
    );
  });
});
