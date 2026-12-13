import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { notification } from 'antd';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { MachineSlot } from './api';
import { SlotConfigModal } from './components/SlotConfigModal';

const put = vi.fn();
const requestReauth = vi.fn().mockResolvedValue('token-1');

vi.mock('@/shared/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/auth')>()),
  useReauth: () => requestReauth,
}));
vi.mock('@/shared/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api')>()),
  api: { PUT: (...args: unknown[]) => put(...args) as unknown },
  unwrap: (value: unknown) => value,
}));

const slot = (n: number): MachineSlot => ({
  id: `s-${n}`,
  machineId: 'm-1',
  slotNumber: n,
  status: 'AVAILABLE',
  actuatorRunMs: 100,
  calibratedDosageMl: 0.12,
  lowStockThresholdMl: 5,
  estimatedRemainingMl: 48,
  estimatedRemainingSprays: 400,
  activeBottleId: null,
  currentRentalId: null,
});
const SLOTS = [slot(1), slot(2), slot(3)];

const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const DOSAGE = /Định lượng xịt/;
const PUMP = /Thời gian bơm mỗi lượt/;
const BOTTLE = 'Dung tích chai (ml)';
const WARNING = /Kiểm tra lại thời gian bơm và dấu thập phân/;
const TOTAL = 'Tổng số lượt xịt mỗi chai';
const save = () => fireEvent.click(screen.getByRole('button', { name: /Lưu thay đổi/ }));
const savedSlots = () =>
  put.mock.calls.map(
    ([, options]) => (options as { params: { path: { id: string } } }).params.path.id,
  );

const savedBody = () =>
  (put.mock.calls[0]?.[1] as { body: Record<string, unknown> } | undefined)?.body;

const openOne = (value: Partial<MachineSlot>) =>
  renderScreen(
    <SlotConfigModal
      slots={[{ ...slot(1), ...value }]}
      initialSlotIds={['s-1']}
      onClose={vi.fn()}
    />,
  );

const open = (initialSlotIds: string[], onClose = vi.fn()) => {
  renderScreen(<SlotConfigModal slots={SLOTS} initialSlotIds={initialSlotIds} onClose={onClose} />);
  return onClose;
};

describe('SlotConfigModal (FR-MCH-06)', () => {
  beforeAll(installDomStubs);
  beforeEach(() => {
    put.mockReset().mockResolvedValue({});
    requestReauth.mockClear();
  });
  afterEach(cleanup);

  it('test_FR_MCH_06_dosage_from_measured_sprays — 500 ml xịt 2933 lượt ra 0,1705 ml', async () => {
    const onClose = open(['s-1']);
    expect(field(BOTTLE).value).toBe('500.0');

    type(TOTAL, '2933');
    expect(field(DOSAGE).value).toBe('0.1705');

    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(put).toHaveBeenCalledExactlyOnceWith('/slots/{id}/config', {
      params: { path: { id: 's-1' }, header: { 'X-Reauth-Token': 'token-1' } },
      body: { calibratedDosageMl: 0.1705, actuatorRunMs: 100, lowStockThresholdMl: 5 },
    });
  });

  it('test_FR_MCH_06_reopen_keeps_measured_total — mở lại vẫn thấy 2933, không tụt còn 2932', () => {
    openOne({ calibratedDosageMl: 0.1705 });
    expect(field(TOTAL).value).toBe('2933');
  });

  it('test_FR_MCH_06_bottle_volume_keeps_last_entered — nhập số lượt trước rồi mới sửa dung tích', () => {
    open(['s-1']);
    type(TOTAL, '2933');
    type(BOTTLE, '250');
    expect(field(TOTAL).value).toBe('2933');
    expect(field(DOSAGE).value).toBe('0.0852');
  });

  it('test_FR_MCH_06_total_follows_dosage — đổi định lượng hoặc chọn gợi ý thì tổng số lượt đổi theo', () => {
    open(['s-1']);
    type(DOSAGE, '0.17');
    expect(field(TOTAL).value).toBe('2941');
    fireEvent.click(screen.getByText(/Đo thực tế/));
    expect(field(TOTAL).value).toBe('2933');
    expect(field(DOSAGE).value).toBe('0.1705');
    expect(field(PUMP).value).toBe('0.100');
  });

  it('test_FR_MCH_06_warns_wrong_decimal — gõ 0,017 thay vì 0,17 thì cảnh báo', async () => {
    open(['s-1']);
    expect(screen.queryByText(WARNING)).toBeNull();
    type(DOSAGE, '0.017');
    expect(await screen.findByText(WARNING)).toBeTruthy();
    type(DOSAGE, '0.17');
    await waitFor(() => expect(screen.queryByText(WARNING)).toBeNull());
  });

  it('test_FR_MCH_06_warns_dosage_not_matching_pump_time — 0,17 ml đo ở 0,1 giây không hợp với 0,5 giây', async () => {
    openOne({ actuatorRunMs: null, calibratedDosageMl: 0.1705 });
    expect(screen.queryByText(WARNING)).toBeNull();
    type(PUMP, '0.5');
    expect(await screen.findByText(WARNING)).toBeTruthy();
    type(PUMP, '0.1');
    await waitFor(() => expect(screen.queryByText(WARNING)).toBeNull());
  });

  it('test_FR_MCH_06_pump_time_null_means_board_default — NULL hiện ô trống và lưu NULL (ADR-0045)', async () => {
    openOne({ actuatorRunMs: null });
    expect(field(PUMP).value).toBe('');
    expect(field(PUMP).placeholder).toContain('0.1');
    save();
    await waitFor(() => expect(savedBody()).toMatchObject({ actuatorRunMs: null }));
  });

  it('test_FR_MCH_06_pump_time_reset_to_default — nút dùng mặc định xóa số đã đặt', async () => {
    openOne({ actuatorRunMs: 250 });
    expect(field(PUMP).value).toBe('0.250');
    fireEvent.click(screen.getByRole('button', { name: /Dùng mặc định trên bo/ }));
    save();
    await waitFor(() => expect(savedBody()).toMatchObject({ actuatorRunMs: null }));
  });

  it('test_FR_MCH_06_pump_time_cleared — xóa trực tiếp ô nhập cũng lưu NULL', async () => {
    openOne({ actuatorRunMs: 100 });
    type(PUMP, '');
    fireEvent.blur(field(PUMP));
    save();
    await waitFor(() => expect(savedBody()).toMatchObject({ actuatorRunMs: null }));
  });

  it('test_FR_MCH_06_pump_time_seconds_to_ms — 0,25 giây lưu thành 250 ms', async () => {
    openOne({ actuatorRunMs: 100 });
    expect(field(PUMP).value).toBe('0.100');
    type(PUMP, '0.25');
    save();
    await waitFor(() =>
      expect(savedBody()).toEqual({
        actuatorRunMs: 250,
        calibratedDosageMl: 0.12,
        lowStockThresholdMl: 5,
      }),
    );
  });

  it('test_FR_MCH_06_opens_with_own_slot_values — mở từ slot nào thì nạp số của slot đó', () => {
    renderScreen(
      <SlotConfigModal
        slots={[slot(1), { ...slot(2), actuatorRunMs: 600, calibratedDosageMl: 0.2 }]}
        initialSlotIds={['s-2']}
        onClose={vi.fn()}
      />,
    );
    expect(field(PUMP).value).toBe('0.600');
    expect(field(DOSAGE).value).toBe('0.2000');
  });

  it('test_FR_MCH_06_bulk_all_slots — chọn tất cả, nhập mật khẩu một lần', async () => {
    const onClose = open(['s-1']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn tất cả' }));
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedSlots()).toEqual(['s-1', 's-2', 's-3']);
    expect(requestReauth).toHaveBeenCalledTimes(1);
  });

  it('test_FR_MCH_06_bulk_selected_slots — chỉ lưu slot được chọn, không chọn slot nào thì chặn', async () => {
    const onClose = open(['s-1', 's-2', 's-3']);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Slot 2/ }));
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedSlots()).toEqual(['s-1', 's-3']);

    put.mockClear();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Slot 1/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Slot 3/ }));
    save();
    expect(await screen.findByText('Chọn ít nhất một slot.')).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
  });

  it('test_FR_MCH_06_bulk_partial_failure — slot lỗi được báo và còn chọn để lưu lại', async () => {
    put.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({});
    const onClose = open(['s-1', 's-2', 's-3']);
    save();
    await waitFor(() =>
      expect(notification.error).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Chưa lưu được slot 2',
          description: expect.stringContaining('Đã lưu slot 1, 3.') as unknown,
        }),
      ),
    );
    expect(onClose).not.toHaveBeenCalled();

    put.mockClear();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Lưu thay đổi/ }).className).not.toMatch(/loading/),
    );
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedSlots()).toEqual(['s-2']);
  });
});
