import type { Telemetry } from './iot.messages.js';

/** Chỉ ghi đổi đường Wi-Fi; RSSI thay đổi và telemetry lặp không tạo thêm sự kiện. */
export function wifiTransition(
  previous: unknown,
  current: NonNullable<Telemetry['wifi']>,
): 'WIFI_BACKUP_CONNECTED' | 'WIFI_PRIMARY_RESTORED' | null {
  if (!current.connected || current.role === 'UNKNOWN') return null;
  const last =
    previous && typeof previous === 'object' ? (previous as Record<string, unknown>) : null;
  if (
    current.role === 'BACKUP' &&
    (last?.connected !== true || last.role !== 'BACKUP' || last.ssid !== current.ssid)
  )
    return 'WIFI_BACKUP_CONNECTED';
  if (current.role === 'PRIMARY' && last?.role === 'BACKUP') return 'WIFI_PRIMARY_RESTORED';
  return null;
}
