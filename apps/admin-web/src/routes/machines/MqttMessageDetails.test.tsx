import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { MachineMqttMonitor } from './api';
import { MqttMessageDetails } from './components/MqttMessageDetails';

type Trace = MachineMqttMonitor['messages'][number];
const message = (fields: Trace['fields'], extra: Partial<Trace> = {}): Trace => ({
  id: '1',
  at: '2026-12-18T00:00:00Z',
  direction: 'IN',
  kind: 'telemetry',
  topic: 'scentstation/M001/telemetry',
  status: 'ACCEPTED',
  fields,
  ...extra,
});
beforeAll(installDomStubs);
afterEach(cleanup);
describe('Nội dung MQTT dễ đọc', () => {
  it('bản tóm tắt phân biệt hai cửa và không suy trạng thái riêng từ cửa tổng hợp', () => {
    const view = renderScreen(
      <MqttMessageDetails
        message={message({
          door_open: true,
          door_1_open: true,
          door_2_open: false,
          inputs_valid: true,
        })}
        compact
      />,
    );
    expect(screen.getByText('Cửa 1').closest('dt')?.nextElementSibling?.textContent).toBe(
      'Đang mở',
    );
    expect(screen.getByText('Cửa 2').closest('dt')?.nextElementSibling?.textContent).toBe(
      'Đã đóng',
    );
    expect(screen.queryByText('Cửa hộp')).toBeNull();
    view.rerender(<MqttMessageDetails message={message({ door_open: false })} compact />);
    expect(screen.getByText('Cửa 1').closest('dt')?.nextElementSibling?.textContent).toBe(
      'Chưa xác định',
    );
    expect(screen.getByText('Cửa 2').closest('dt')?.nextElementSibling?.textContent).toBe(
      'Chưa xác định',
    );
  });
  it('bản tóm tắt giữ trạng thái chính và bình, phần đầy đủ có thông số Wi-Fi và cụm tải', () => {
    const packet = message({
      power_status: 'AC',
      wifi_ssid: 'Demo',
      slot_1_bottle_state: 'PRESENT',
      slot_1_bottle_valid: true,
      slot_1_bottle_age_ms: 0,
      slot_1_actuator_status: 'IDLE',
    });
    const view = renderScreen(<MqttMessageDetails message={packet} compact />);
    expect(screen.getByText('Nguồn điện chính')).toBeTruthy();
    expect(screen.getByText('Có bình')).toBeTruthy();
    expect(screen.queryByText('Demo')).toBeNull();
    view.rerender(<MqttMessageDetails message={packet} />);
    expect(screen.getByText('Demo')).toBeTruthy();
    expect(screen.getByText('Cụm chấp hành 1')).toBeTruthy();
  });
  it('giữ nguyên tên Wi-Fi và firmware dù trùng với mã trạng thái', () => {
    renderScreen(
      <MqttMessageDetails
        message={message({
          wifi_ssid: 'NORMAL',
          firmware_version: 'toString',
          operating_mode: 'NORMAL',
        })}
      />,
    );
    expect(screen.getByText('NORMAL')).toBeTruthy();
    expect(screen.getByText('toString')).toBeTruthy();
    expect(screen.getByText('Vận hành bình thường')).toBeTruthy();
  });
  it('dịch thông số máy, trạng thái false, số 0 và đơn vị; không in JSON hay trường tùy ý', () => {
    const { container } = renderScreen(
      <MqttMessageDetails
        message={message({
          power_status: 'AC',
          wifi_connected: true,
          wifi_ssid: 'Demo',
          wifi_rssi_dbm: -48,
          door_1_open: false,
          door_2_open: true,
          inputs_valid: true,
          authorized: false,
          buzzer_on: false,
          driver_healthy: true,
          hard_timeout: false,
          pcf_expected: 65535,
          pcf_actual: 65535,
          i2c_detail: 0,
          password: 'must-not-render',
        })}
      />,
    );
    expect(screen.getByText('Nguồn điện chính')).toBeTruthy();
    expect(screen.getByText('Cường độ Wi-Fi')).toBeTruthy();
    expect(screen.getByText('-48 dBm')).toBeTruthy();
    expect(screen.getByText('Đã đóng')).toBeTruthy();
    expect(screen.getByText('Đang mở')).toBeTruthy();
    expect(screen.getByText('Đang tắt')).toBeTruthy();
    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.getAllByText('0xFFFF')).toHaveLength(2);
    expect(container.textContent).not.toMatch(/must-not-render|"power_status"|true|false/);
  });
  it('hiển thị đúng từng bình và cụm tải, mẫu không hợp lệ không báo có bình', () => {
    const { container } = renderScreen(
      <MqttMessageDetails
        message={message({
          slot_1_actuator_status: 'RUNNING',
          slot_1_bottle_state: 'PRESENT',
          slot_1_bottle_valid: true,
          slot_1_bottle_age_ms: 0,
          slot_2_actuator_status: 'IDLE',
          slot_2_bottle_state: 'ABSENT',
          slot_2_bottle_valid: true,
          slot_2_bottle_age_ms: 20,
          slot_3_bottle_state: 'PRESENT',
          slot_3_bottle_valid: false,
          slot_3_bottle_age_ms: 0,
          slot_4_bottle_state: 'PRESENT',
          slot_4_bottle_valid: true,
          slot_4_bottle_age_ms: 101,
          slot_5_estimated_remaining_ml: 0,
        })}
      />,
    );
    expect(screen.getByText('Có bình')).toBeTruthy();
    expect(screen.getByText('Không có bình')).toBeTruthy();
    expect(screen.getAllByText('Chưa xác định')).toHaveLength(2);
    expect(screen.getByText('Cụm chấp hành 1')).toBeTruthy();
    expect(screen.getByText('Đang chạy')).toBeTruthy();
    expect(screen.getByText('Đang nghỉ')).toBeTruthy();
    expect(screen.getByText('0 ml')).toBeTruthy();
    expect(container.textContent).not.toContain('slot_1_');
  });
  it('không coi cửa là đóng khi tín hiệu cửa không hợp lệ', () => {
    renderScreen(
      <MqttMessageDetails message={message({ inputs_valid: false, door_1_open: false })} />,
    );
    expect(screen.getAllByText('Chưa xác định')).toHaveLength(2);
    expect(screen.queryByText('Đã đóng')).toBeNull();
  });
  it('giải thích heartbeat, sự kiện và phản hồi lệnh bằng nhãn nghiệp vụ', () => {
    const view = renderScreen(
      <MqttMessageDetails
        message={message(
          {
            firmware_version: 'esp-test',
            uptime_sec: 0,
            operating_mode: 'NORMAL',
            configuration_version: 12,
          },
          { kind: 'heartbeat' },
        )}
      />,
    );
    expect(screen.getByText('Vận hành bình thường')).toBeTruthy();
    expect(screen.getByText('esp-test')).toBeTruthy();
    view.rerender(
      <MqttMessageDetails message={message({ event_type: 'BOOT' }, { kind: 'event' })} />,
    );
    expect(screen.getByText('Thiết bị khởi động')).toBeTruthy();
    view.rerender(
      <MqttMessageDetails
        message={message(
          { stage: 'RESULT', success: false, slot_number: 2, command_ref: 'abc123' },
          { kind: 'command/result' },
        )}
      />,
    );
    expect(screen.getByText('Thiết bị trả kết quả')).toBeTruthy();
    expect(screen.getByText('Thực hiện thành công')).toBeTruthy();
    expect(screen.getByText('Không')).toBeTruthy();
  });
  for (const status of ['REJECTED', 'FAILED'] as const)
    it(`${status} không trình bày dữ liệu như trạng thái đã xác nhận`, () => {
      renderScreen(
        <MqttMessageDetails message={message({ wifi_ssid: 'untrusted' }, { status })} />,
      );
      expect(screen.queryByText('untrusted')).toBeNull();
      expect(
        screen.getByText(
          status === 'REJECTED' ? /Bản tin bị từ chối/ : /Gửi hoặc xử lý bản tin thất bại/,
        ),
      ).toBeTruthy();
    });
  it('bản tin rỗng giải thích thiếu dữ liệu, không hiện ngoặc JSON rỗng', () => {
    const { container } = renderScreen(<MqttMessageDetails message={message({})} />);
    expect(screen.getByText('Bản tin không có thông số được ghi nhận.')).toBeTruthy();
    expect(container.textContent).not.toContain('{}');
  });
});
