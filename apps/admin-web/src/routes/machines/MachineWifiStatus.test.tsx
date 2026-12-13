import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { MachineWifiStatus } from './components/MachineWifiStatus';

const query = vi.fn();
vi.mock('./api', () => ({ useMachineWifi: (id: string) => query(id) }));
const NOW = '2026-12-13T03:00:00Z';
function report(ssid = 'Xi Muoi', role = 'PRIMARY', measuredAt = NOW) {
  return {
    items: [
      {
        readingType: 'WIFI_STATUS',
        measuredAt,
        payload: { connected: true, ssid, role, rssi_dbm: -48, channel: 6 },
      },
    ],
  };
}
beforeAll(installDomStubs);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  query.mockReturnValue({ data: report(), isLoading: false, isError: false });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  query.mockClear();
});

describe('Wi-Fi được ESP báo lên', () => {
  it('hiện SSID, vai trò chính, RSSI và thời điểm báo của đúng máy', () => {
    renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(query).toHaveBeenCalledWith('m-1');
    expect(screen.getByText('Xi Muoi')).toBeTruthy();
    expect(screen.getByText('Chính')).toBeTruthy();
    expect(screen.getByText('-48 dBm')).toBeTruthy();
    expect(screen.getByText(/ESP báo lúc:/)).toBeTruthy();
  });
  it('cập nhật sang mạng dự phòng khi nhận báo cáo mới', () => {
    const view = renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    query.mockReturnValue({ data: report('Hotspot 4G', 'BACKUP'), isError: false });
    view.rerender(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(screen.getByText('Hotspot 4G')).toBeTruthy();
    expect(screen.getByText('Dự phòng')).toBeTruthy();
    expect(screen.queryByText('Xi Muoi')).toBeNull();
  });
  it('máy offline vẫn hiện SSID gần nhất nhưng không khẳng định đang kết nối', () => {
    renderScreen(<MachineWifiStatus machineId="m-1" status="OFFLINE" />);
    expect(screen.getByText('Xi Muoi')).toBeTruthy();
    expect(screen.getByText(/Thông tin gần nhất:/)).toBeTruthy();
    expect(screen.getByText(/Chưa xác nhận kết nối hiện tại/)).toBeTruthy();
    expect(screen.queryByText(/ESP báo lúc:/)).toBeNull();
  });
  it('tự đánh dấu báo cáo cũ dù máy vẫn báo ONLINE và query không thay đổi', () => {
    renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    act(() => vi.advanceTimersByTime(130000));
    expect(screen.getByText(/Thông tin gần nhất:/)).toBeTruthy();
  });
  it('firmware cũ chưa gửi Wi-Fi thì hiển thị chưa có dữ liệu', () => {
    query.mockReturnValue({ data: { items: [] }, isError: false });
    renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(screen.getByText('Chưa có thông tin Wi-Fi từ ESP')).toBeTruthy();
    expect(screen.queryByText('Chưa kết nối Wi-Fi')).toBeNull();
  });
  it('báo mất Wi-Fi không được giữ nhãn chính hoặc SSID cũ như đang kết nối', () => {
    query.mockReturnValue({
      data: {
        items: [{ measuredAt: NOW, payload: { connected: false, ssid: null, role: 'UNKNOWN' } }],
      },
    });
    renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(screen.getByText('Chưa kết nối Wi-Fi')).toBeTruthy();
    expect(screen.queryByText('Chính')).toBeNull();
  });
  it('lỗi tải không có dữ liệu phân biệt với ESP chưa hỗ trợ', () => {
    query.mockReturnValue({ isError: true });
    renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(screen.getByText('Chưa tải được thông tin Wi-Fi')).toBeTruthy();
  });
  it('lỗi tải có cache thì coi dữ liệu là gần nhất, không báo hiện tại', () => {
    query.mockReturnValue({ data: report(), isError: true });
    renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(screen.getByText(/Thông tin gần nhất:/)).toBeTruthy();
  });
  it('SSID được hiển thị dưới dạng văn bản, không được diễn giải thành HTML', () => {
    const ssid = '<img src=x onerror=alert(1)>';
    query.mockReturnValue({ data: report(ssid), isError: false });
    const view = renderScreen(<MachineWifiStatus machineId="m-1" status="ONLINE" />);
    expect(screen.getByText(ssid)).toBeTruthy();
    expect(view.container.querySelector('img')).toBeNull();
  });
});
