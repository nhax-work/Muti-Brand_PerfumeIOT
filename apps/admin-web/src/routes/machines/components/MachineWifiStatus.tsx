import { Space, Spin, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { type Machine, useMachineWifi } from '../api';

const WIFI_FRESH_MS = 120000;

/** A durable, time-stamped device report, never the network of the admin's browser. */
export function MachineWifiStatus({
  machineId,
  status,
}: {
  machineId: string;
  status: Machine['status'];
}) {
  const { t } = useI18n();
  const { data, isLoading, isError } = useMachineWifi(machineId);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);
  const reading = data?.items[0];
  const wifi = reading?.payload;
  if (isLoading) return <Spin size="small" />;
  if (!reading || !wifi || typeof wifi.connected !== 'boolean')
    return (
      <Typography.Text type="secondary">
        {t(isError ? 'ui.machineWifiUnavailable' : 'ui.machineWifiMissing')}
      </Typography.Text>
    );

  const measuredAt = Date.parse(reading.measuredAt);
  const stale =
    isError ||
    status !== 'ONLINE' ||
    !Number.isFinite(measuredAt) ||
    now - measuredAt > WIFI_FRESH_MS ||
    measuredAt - now > 30000;
  const connected = wifi.connected && typeof wifi.ssid === 'string' && wifi.ssid.length > 0;
  return (
    <Space direction="vertical" size={2}>
      <Space wrap size={6}>
        <Typography.Text style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {connected ? String(wifi.ssid) : t('ui.machineWifiDisconnected')}
        </Typography.Text>
        {connected && (wifi.role === 'PRIMARY' || wifi.role === 'BACKUP') && (
          <Tag color={stale ? 'default' : wifi.role === 'PRIMARY' ? 'blue' : 'orange'}>
            {t(wifi.role === 'PRIMARY' ? 'ui.machineWifiPrimary' : 'ui.machineWifiBackup')}
          </Tag>
        )}
        {connected && typeof wifi.rssi_dbm === 'number' && (
          <Typography.Text type="secondary">{wifi.rssi_dbm} dBm</Typography.Text>
        )}
      </Space>
      <Typography.Text type={stale ? 'warning' : 'secondary'} style={{ fontSize: 12 }}>
        {t(stale ? 'ui.machineWifiLastKnown' : 'ui.machineWifiReportedAt', {
          at: Number.isFinite(measuredAt) ? formatDateTime(reading.measuredAt) : '—',
        })}
      </Typography.Text>
    </Space>
  );
}
