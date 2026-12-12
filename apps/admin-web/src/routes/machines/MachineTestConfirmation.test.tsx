import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { MachineTestConfirmation } from './components/MachineTestConfirmation';
vi.mock('./components/DeviceTestDrawer', () => ({
  DeviceTestDrawer: ({
    machineId,
    contextId,
    initialSlot,
    onClose,
  }: {
    machineId: string;
    contextId: string;
    initialSlot: number;
    onClose: () => void;
  }) => (
    <button onClick={onClose}>
      Thoát TEST {machineId} {contextId} slot {initialSlot}
    </button>
  ),
}));
beforeAll(installDomStubs);
afterEach(cleanup);
it('không mở checklist chỉ vì mở bảng TEST; phải tự xác nhận sau khi thoát', () => {
  const next = vi.fn();
  renderScreen(
    <MachineTestConfirmation
      machineId="m2"
      contextId="r2"
      contextKind="REFILL"
      initialSlot={2}
      onContinue={next}
      onCancel={vi.fn()}
    />,
  );
  const continueButton = screen.getByRole('button', {
    name: 'Đã test — Tiếp tục checklist',
  }) as HTMLButtonElement;
  expect(continueButton.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'TEST thiết bị' }));
  expect(continueButton.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Thoát TEST m2 r2 slot 2' }));
  expect(continueButton.disabled).toBe(true);
  expect(next).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(continueButton);
  expect(next).toHaveBeenCalledOnce();
});
it('cho xác nhận test trực tiếp tại máy khi không có quyền test từ web', () => {
  const next = vi.fn();
  renderScreen(
    <MachineTestConfirmation
      machineId="m1"
      contextId="t1"
      contextKind="MAINTENANCE"
      canTest={false}
      onContinue={next}
      onCancel={vi.fn()}
    />,
  );
  expect(screen.queryByRole('button', { name: 'TEST thiết bị' })).toBeNull();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Đã test — Tiếp tục checklist' }));
  expect(next).toHaveBeenCalledOnce();
});
