import { describe, expect, it } from 'vitest';
import { wifiTransition } from '../../apps/api/src/modules/iot/wifi-transition.js';

const primary = { connected: true, role: 'PRIMARY', ssid: 'Main' } as const;
const backup = { connected: true, role: 'BACKUP', ssid: 'Backup' } as const;

describe('Sự kiện đổi Wi-Fi chỉ ghi khi đường kết nối thay đổi', () => {
  it('test_FR_IOT_05_initial_primary_is_not_an_incident', () => {
    expect(wifiTransition(null, primary)).toBeNull();
  });
  it('test_FR_IOT_05_initial_backup_is_recorded', () => {
    expect(wifiTransition(null, backup)).toBe('WIFI_BACKUP_CONNECTED');
  });
  it('test_FR_IOT_05_primary_to_backup_is_recorded', () => {
    expect(wifiTransition(primary, backup)).toBe('WIFI_BACKUP_CONNECTED');
  });
  it('test_FR_IOT_05_backup_to_primary_is_recorded', () => {
    expect(wifiTransition(backup, primary)).toBe('WIFI_PRIMARY_RESTORED');
  });
  it('test_FR_IOT_05_repeated_telemetry_and_rssi_changes_are_silent', () => {
    expect(wifiTransition({ ...backup, rssi_dbm: -70 }, { ...backup, rssi_dbm: -45 })).toBeNull();
    expect(wifiTransition(primary, primary)).toBeNull();
  });
  it('test_FR_IOT_05_unknown_or_disconnected_wifi_does_not_claim_a_switch', () => {
    expect(wifiTransition(backup, { connected: false, role: 'UNKNOWN', ssid: null })).toBeNull();
    expect(wifiTransition(primary, { ...backup, role: 'UNKNOWN' })).toBeNull();
  });
  it('test_FR_IOT_05_reconnected_or_changed_backup_is_recorded', () => {
    expect(wifiTransition({ ...backup, connected: false }, backup)).toBe('WIFI_BACKUP_CONNECTED');
    expect(wifiTransition(backup, { ...backup, ssid: 'Other backup' })).toBe(
      'WIFI_BACKUP_CONNECTED',
    );
  });
});
