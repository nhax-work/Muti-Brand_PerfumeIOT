import type { MessageKey } from '@scentstation/i18n';
import { Space, Table, Tag, Typography } from 'antd';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import type { DeviceEvent } from '../api';

const INCIDENT_LABELS: Readonly<Record<string, MessageKey>> = {
  CONNECTION_UNSTABLE: 'ui.machineEventUnstable',
  CONNECTION_LOST: 'ui.machineEventLost',
  CONNECTION_RESTORED: 'ui.machineEventRestored',
  WIFI_BACKUP_CONNECTED: 'ui.machineEventWifiBackup',
  WIFI_PRIMARY_RESTORED: 'ui.machineEventWifiPrimary',
  RECONNECTED: 'ui.mqttEventReconnected',
  DEVICE_RESTARTED: 'ui.machineEventRestarted',
  SHUTDOWN: 'ui.mqttEventShutdown',
  SENSOR_ERROR: 'ui.mqttEventSensorError',
  DISPENSE_ERROR: 'ui.mqttEventDispenseError',
};

export function MqttIncidentTable({
  events,
  machineSerial,
  loading,
}: {
  events: DeviceEvent[];
  machineSerial: string;
  loading: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <Typography.Title level={5}>{t('ui.mqttIncidentsTitle')}</Typography.Title>
      <Table<DeviceEvent>
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={events.filter((event) => Object.hasOwn(INCIDENT_LABELS, event.eventType))}
        pagination={{ pageSize: 10, showSizeChanger: false }}
        locale={{ emptyText: t('ui.mqttIncidentsEmpty') }}
        columns={[
          { title: t('ui.mqttMachine'), key: 'machine', render: () => machineSerial },
          {
            title: t('ui.telemetryAt'),
            dataIndex: 'occurredAt',
            render: (at: string) => formatDateTime(at),
          },
          {
            title: t('ui.mqttEventType'),
            key: 'event',
            render: (_, event) => (
              <Tag
                color={
                  ['CONNECTION_LOST', 'SHUTDOWN', 'SENSOR_ERROR', 'DISPENSE_ERROR'].includes(
                    event.eventType,
                  )
                    ? 'red'
                    : ['CONNECTION_UNSTABLE', 'WIFI_BACKUP_CONNECTED'].includes(event.eventType)
                      ? 'orange'
                      : 'green'
                }
              >
                {t(INCIDENT_LABELS[event.eventType]!)}
              </Tag>
            ),
          },
          {
            title: t('ui.telemetryPayload'),
            key: 'details',
            render: (_, event) => (
              <Space orientation="vertical" size={0}>
                {typeof event.payload?.ssid === 'string' && (
                  <Typography.Text>
                    {typeof event.payload.previous_ssid === 'string' &&
                      `${event.payload.previous_ssid} → `}
                    {event.payload.ssid}
                  </Typography.Text>
                )}
                {typeof event.payload?.heartbeat_gap_sec === 'number' && (
                  <Typography.Text>
                    {t('ui.machineEventGap', { seconds: event.payload.heartbeat_gap_sec })}
                  </Typography.Text>
                )}
              </Space>
            ),
          },
        ]}
      />
    </>
  );
}
