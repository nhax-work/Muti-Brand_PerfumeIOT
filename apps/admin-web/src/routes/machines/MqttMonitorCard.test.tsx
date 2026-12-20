import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import type { DeviceEvent, MachineMqttMonitor } from './api';
import { MqttMonitorCard } from './components/MqttMonitorCard';

const mocks = vi.hoisted(() => ({
  hook: vi.fn(),
  refresh: vi.fn(),
  wifi: vi.fn(),
  eventsHook: vi.fn(),
  eventsRefresh: vi.fn(),
}));
let data: MachineMqttMonitor;
let incidents: DeviceEvent[] = [];
let isError = false;
vi.mock('./api', () => ({
  useDeviceEvents: (...args: unknown[]) => {
    mocks.eventsHook(...args);
    return {
      data: { items: incidents, meta: { total: incidents.length } },
      isLoading: false,
      isError: false,
      refetch: mocks.eventsRefresh,
    };
  },
  useMachineWifi: (id: string) => mocks.wifi(id),
  useMqttMonitor: (...args: unknown[]) => {
    mocks.hook(...args);
    return {
      data,
      isLoading: false,
      isFetching: false,
      isError,
      error: new Error('fetch-failed'),
      refetch: mocks.refresh,
    };
  },
}));
beforeAll(installDomStubs);
beforeEach(() => {
  incidents = [];
  isError = false;
  mocks.wifi.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  data = {
    machineId: 'machine-1',
    machineSerial: 'M001',
    simulator: false,
    observedAt: '2026-12-11T00:00:00Z',
    windowStartedAt: null,
    broker: {
      state: 'DISABLED',
      lastConnectedAt: null,
      lastDisconnectedAt: null,
      lastErrorAt: null,
      reconnectCount: 0,
    },
    heartbeat: {
      state: 'UNKNOWN',
      lastReceivedAt: null,
      ageSec: null,
      firmwareVersion: null,
      uptimeSec: null,
    },
    configuration: {
      state: 'UNKNOWN',
      serverVersion: 12,
      publishedVersion: null,
      reportedVersion: null,
      publishedAt: null,
      reportedAt: null,
    },
    counters: { received: 0, sent: 0, rejected: 0, failed: 0 },
    latestTelemetry: null,
    messages: [],
  };
});
afterEach(() => {
  cleanup();
  mocks.hook.mockClear();
  mocks.refresh.mockClear();
  mocks.eventsRefresh.mockClear();
  mocks.eventsHook.mockClear();
});
describe('Thẻ giám sát MQTT theo máy', () => {
  it('test_FR_IOT_03_last_will_hides_fresh_telemetry_before_machine_header_refreshes', () => {
    data.broker.state = 'CONNECTED';
    data.heartbeat = { ...data.heartbeat, state: 'OFFLINE', ageSec: 1 };
    data.latestTelemetry = {
      id: 'before-will',
      at: new Date().toISOString(),
      direction: 'IN',
      kind: 'telemetry',
      topic: 'scentstation/M001/telemetry',
      status: 'ACCEPTED',
      fields: { slot_1_bottle_state: 'PRESENT', slot_1_bottle_valid: true },
    };
    mocks.wifi.mockReturnValue({
      data: {
        items: [
          { measuredAt: new Date().toISOString(), payload: { connected: true, ssid: 'Demo' } },
        ],
      },
      isError: false,
    });
    // Query chi tiết máy vẫn còn ONLINE trong lúc MQTT monitor đã nhận OFFLINE từ backend.
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Mất tín hiệu')).toBeTruthy();
    expect(screen.getByText('Bình 1: Chưa xác định')).toBeTruthy();
    expect(screen.queryByText('Bình 1: Có bình')).toBeNull();
    expect(screen.getByText(/Chưa xác nhận kết nối hiện tại/)).toBeTruthy();
    expect(screen.queryByText('ESP báo đúng phiên bản')).toBeNull();
  });
  it('hiện hai cửa ngay trong tổng quan và chỉ đổi đúng cửa có tín hiệu thay đổi', () => {
    data.broker.state = 'CONNECTED';
    data.heartbeat.state = 'ONLINE';
    data.latestTelemetry = {
      id: 'doors',
      at: new Date(Date.now() - 1000).toISOString(),
      direction: 'IN',
      kind: 'telemetry',
      topic: 'scentstation/M001/telemetry',
      status: 'ACCEPTED',
      fields: { sensor_present: true, inputs_valid: true, door_1_open: true, door_2_open: false },
    };
    const view = renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Cửa 1')).toBeTruthy();
    expect(screen.getByText('Cửa 2')).toBeTruthy();
    expect(screen.getByText('Đang mở')).toBeTruthy();
    expect(screen.getByText('Đã đóng')).toBeTruthy();
    data.latestTelemetry.fields.door_1_open = false;
    view.rerender(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getAllByText('Đã đóng')).toHaveLength(2);
    expect(screen.queryByText('Đang mở')).toBeNull();
    data.broker.state = 'DISCONNECTED';
    view.rerender(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getAllByText('Chưa rõ')).toHaveLength(2);
    expect(screen.queryByText('Đã đóng')).toBeNull();
  });
  it('test_FR_IOT_04_telemetry_details_remain_available_without_esp_uptime', () => {
    data.messages = [
      {
        id: 'details',
        at: data.observedAt,
        direction: 'IN',
        kind: 'telemetry',
        topic: 'scentstation/M001/telemetry',
        status: 'ACCEPTED',
        fields: {
          power_status: 'AC',
          wifi_ssid: 'Demo network',
          wifi_rssi_dbm: -48,
          uptime_sec: 1277,
          slot_1_actuator_status: 'IDLE',
        },
      },
    ];
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Chưa ghi nhận sự cố hoặc thay đổi kết nối.')).toBeTruthy();
    expect(screen.getByText('Nguồn điện chính')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Expand row' }));
    expect(screen.getByText('Demo network')).toBeTruthy();
    expect(screen.getByText('-48 dBm')).toBeTruthy();
    expect(screen.getByText('Cụm chấp hành 1')).toBeTruthy();
    expect(screen.queryByText('Thời gian ESP đã chạy (giây)')).toBeNull();
    expect(screen.queryByText('1.277')).toBeNull();
    expect(screen.queryByText(/"wifi_ssid"/)).toBeNull();
  });
  it('hiện từng bình và không hiển thị trạng thái cũ khi broker mất kết nối', () => {
    data.broker.state = 'CONNECTED';
    data.heartbeat.state = 'ONLINE';
    data.latestTelemetry = {
      id: 'bottles',
      at: new Date().toISOString(),
      direction: 'IN',
      kind: 'telemetry',
      topic: 'scentstation/M001/telemetry',
      status: 'ACCEPTED',
      fields: {
        slot_1_bottle_state: 'PRESENT',
        slot_1_bottle_valid: true,
        slot_1_bottle_age_ms: 0,
        slot_2_bottle_state: 'ABSENT',
        slot_2_bottle_valid: true,
        slot_2_bottle_age_ms: 0,
        slot_3_bottle_state: 'PRESENT',
        slot_3_bottle_valid: false,
        slot_3_bottle_age_ms: 0,
      },
    };
    const view = renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Bình 1: Có bình')).toBeTruthy();
    expect(screen.getByText('Bình 2: Không có bình')).toBeTruthy();
    expect(screen.getByText('Bình 3: Chưa xác định')).toBeTruthy();
    data.broker.state = 'DISCONNECTED';
    view.rerender(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Bình 1: Chưa xác định')).toBeTruthy();
  });
  it('telemetry quá ngưỡng mất kết nối không báo có bình dù heartbeat còn online', () => {
    data.broker.state = 'CONNECTED';
    data.heartbeat.state = 'ONLINE';
    data.latestTelemetry = {
      id: 'bottles',
      at: new Date(Date.now() - (SPEC_CONSTRAINTS.MACHINE_OFFLINE_SEC + 1) * 1000).toISOString(),
      direction: 'IN',
      kind: 'telemetry',
      topic: 'scentstation/M001/telemetry',
      status: 'ACCEPTED',
      fields: {
        slot_1_bottle_state: 'PRESENT',
        slot_1_bottle_valid: true,
        slot_1_bottle_age_ms: 0,
      },
    };
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Bình 1: Chưa xác định')).toBeTruthy();
  });
  it('chưa có dữ liệu hiển thị chưa xác nhận, không tự suy đoán ESP online', () => {
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(mocks.hook).toHaveBeenCalledWith('machine-1', true);
    expect(screen.getByText('Backend chưa bật MQTT')).toBeTruthy();
    expect(screen.getAllByText('Chưa xác nhận').length).toBeGreaterThan(0);
    expect(screen.getByText('Chưa ghi nhận sự cố hoặc thay đổi kết nối.')).toBeTruthy();
    expect(screen.queryByText('ESP báo đúng phiên bản')).toBeNull();
  });
  it('publish thành công còn chờ, bảng giữ chiều, topic và phiên bản cấu hình', () => {
    data.broker.state = 'CONNECTED';
    data.heartbeat.state = 'ONLINE';
    data.configuration = {
      ...data.configuration,
      state: 'PENDING',
      publishedVersion: 12,
      reportedVersion: 11,
    };
    data.messages = [
      {
        id: '1',
        at: data.observedAt,
        direction: 'OUT',
        kind: 'config',
        topic: 'scentstation/M001/config',
        status: 'SENT',
        fields: { configuration_version: 12 },
      },
    ];
    data.latestTelemetry = {
      id: '2',
      at: data.observedAt,
      direction: 'IN',
      kind: 'telemetry',
      topic: 'scentstation/M001/telemetry',
      status: 'ACCEPTED',
      fields: { driver_healthy: false, fault_code: 'READ_MISMATCH' },
    };
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Chờ ESP nhận cấu hình')).toBeTruthy();
    expect(screen.getByText('Backend → ESP')).toBeTruthy();
    expect(screen.getByText('scentstation/M001/config')).toBeTruthy();
    expect(screen.getByText('Cấu hình máy')).toBeTruthy();
    expect(screen.getByText('Phiên bản cấu hình')).toBeTruthy();
    expect(screen.getAllByText('M001').length).toBeGreaterThan(0);
    expect(screen.queryByText('{"configuration_version":12}')).toBeNull();
    expect(screen.getByText('Đã gửi tới broker')).toBeTruthy();
    expect(screen.getByText(/READ_MISMATCH/)).toBeTruthy();
    expect(screen.queryByText('ESP báo đúng phiên bản')).toBeNull();
  });
  it('hiện tên Wi-Fi ESP đang dùng, firmware cũ chưa báo thì ghi rõ là chưa có', () => {
    const view = renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Wi-Fi của ESP')).toBeTruthy();
    expect(screen.getByText('Chưa có thông tin Wi-Fi từ ESP')).toBeTruthy();
    mocks.wifi.mockReturnValue({
      data: {
        items: [
          {
            measuredAt: new Date().toISOString(),
            payload: { connected: true, ssid: 'Xi Muoi', role: 'PRIMARY', rssi_dbm: -48 },
          },
        ],
      },
      isError: false,
    });
    view.rerender(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(mocks.wifi).toHaveBeenLastCalledWith('machine-1');
    expect(screen.getByText('Xi Muoi')).toBeTruthy();
  });
  it('tạm dừng cập nhật và làm mới thủ công không gửi lệnh thiết bị', () => {
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    fireEvent.click(screen.getByRole('switch', { name: 'Tự cập nhật' }));
    expect(mocks.hook).toHaveBeenLastCalledWith('machine-1', false);
    expect(mocks.eventsHook).toHaveBeenLastCalledWith('machine-1', 1, false);
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(mocks.eventsRefresh).toHaveBeenCalledOnce();
  });
  it('test_FR_IOT_05_only_incidents_and_network_changes_are_shown', () => {
    incidents = [
      'CONNECTION_UNSTABLE',
      'CONNECTION_LOST',
      'WIFI_BACKUP_CONNECTED',
      'WIFI_PRIMARY_RESTORED',
      'CONNECTION_RESTORED',
      'BOOT',
      'MODE_CHANGED',
      'toString',
    ].map((eventType, index) => ({
      id: String(index),
      machineId: 'machine-1',
      deviceEventId: String(index),
      eventType,
      occurredAt: data.observedAt,
      receivedAt: data.observedAt,
      payload:
        eventType === 'WIFI_PRIMARY_RESTORED' ? { previous_ssid: 'Backup', ssid: 'Main' } : null,
    }));
    data.messages = [
      {
        id: 'routine',
        at: data.observedAt,
        direction: 'IN',
        kind: 'heartbeat',
        topic: 'scentstation/M001/heartbeat',
        status: 'ACCEPTED',
        fields: { uptime_sec: 1277 },
      },
    ];
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('Kết nối chập chờn')).toBeTruthy();
    expect(screen.getByText('Mất liên lạc')).toBeTruthy();
    expect(screen.getByText('Đã chuyển sang Wi-Fi dự phòng')).toBeTruthy();
    expect(screen.getByText('Đã kết nối lại Wi-Fi chính')).toBeTruthy();
    expect(screen.getByText('Kết nối trở lại')).toBeTruthy();
    expect(screen.getByText('Backup → Main')).toBeTruthy();
    expect(screen.queryByText('Thiết bị khởi động')).toBeNull();
    expect(screen.queryByText('Đổi chế độ hoạt động')).toBeNull();
    expect(screen.queryByText('scentstation/M001/heartbeat')).toBeNull();
    expect(screen.queryByText('1.277')).toBeNull();
  });
  it('test_FR_IOT_01_heartbeat_metadata_is_preserved_while_only_uptime_is_hidden', () => {
    data.heartbeat.uptimeSec = 1277;
    data.messages = [
      {
        id: 'heartbeat-with-details',
        at: data.observedAt,
        direction: 'IN',
        kind: 'heartbeat',
        topic: 'scentstation/M001/heartbeat',
        status: 'ACCEPTED',
        fields: {
          firmware_version: 'firmware-full-details',
          configuration_version: 42,
          operating_mode: 'NORMAL',
          uptime_sec: 1277,
        },
      },
    ];
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getByText('scentstation/M001/heartbeat')).toBeTruthy();
    expect(screen.getByText('firmware-full-details')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Expand row' }));
    expect(screen.getAllByText('Vận hành bình thường').length).toBeGreaterThan(0);
    expect(screen.queryByText('Thời gian ESP đã chạy (giây)')).toBeNull();
    expect(screen.queryByText('1.277')).toBeNull();
  });
  it('hiện lỗi tải và cảnh báo mô phỏng cùng thời điểm dữ liệu cũ', () => {
    data.simulator = true;
    isError = true;
    renderScreen(<MqttMonitorCard machineId="machine-1" status="ONLINE" />);
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText('Máy đang dùng bộ mô phỏng, không phải tín hiệu bo thật.'),
    ).toBeTruthy();
    expect(screen.getByText(/Dữ liệu lúc/)).toBeTruthy();
  });
});
