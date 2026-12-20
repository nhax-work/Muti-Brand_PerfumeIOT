import { useEffect, useState } from 'react';
import { Alert, Button, Card, Descriptions, Space, Spin, Switch, Tag, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { errorMessage } from '@/shared/api';
import { formatDateTime } from '@/shared/format';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { useI18n } from '@/shared/i18n';
import { useDeviceEvents, useMqttMonitor, type Machine } from '../api';
import { MachineWifiStatus } from './MachineWifiStatus';
import { MqttIncidentTable } from './MqttIncidentTable';

export function MqttMonitorCard({
  machineId,
  status,
}: {
  machineId: string;
  status: Machine['status'];
}) {
  const { t } = useI18n();
  const [live, setLive] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const query = useMqttMonitor(machineId, live);
  const eventsQuery = useDeviceEvents(machineId, 1, live);
  const data = query.data;
  const unknown = t('ui.mqttUnknown');
  const driver = data?.latestTelemetry?.fields;
  const telemetryAge = data?.latestTelemetry ? now - Date.parse(data.latestTelemetry.at) : Infinity;
  const telemetryFresh =
    !query.isError &&
    data?.broker.state === 'CONNECTED' &&
    data.heartbeat.state === 'ONLINE' &&
    telemetryAge >= 0 &&
    telemetryAge <= SPEC_CONSTRAINTS.MACHINE_OFFLINE_SEC * 1000;
  return (
    <Card
      title={t('ui.mqttTitle')}
      extra={
        <Space wrap>
          <Switch checked={live} onChange={setLive} aria-label={t('ui.mqttLive')} />
          <Typography.Text>{t('ui.mqttLive')}</Typography.Text>
          <Button
            aria-label={t('ui.refresh')}
            icon={<ReloadOutlined />}
            loading={query.isFetching}
            onClick={() => {
              void query.refetch();
              void eventsQuery.refetch();
            }}
          >
            {t('ui.refresh')}
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph type="secondary">{t('ui.mqttHint')}</Typography.Paragraph>
      {query.isError && <Alert type="error" showIcon message={errorMessage(query.error, t)} />}
      {eventsQuery.isError && (
        <Alert type="error" showIcon message={errorMessage(eventsQuery.error, t)} />
      )}
      {query.isLoading && <Spin />}
      {data && (
        <>
          {data.simulator && <Alert type="warning" showIcon message={t('ui.mqttSimulator')} />}
          <Descriptions
            column={{ xs: 1, sm: 2 }}
            size="small"
            bordered
            style={{ margin: '16px 0' }}
          >
            <Descriptions.Item label={t('ui.mqttMachine')} span={{ xs: 1, sm: 2 }}>
              <Typography.Text strong>{data.machineSerial}</Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttBroker')}>
              <Tag color={data.broker.state === 'CONNECTED' ? 'green' : 'red'}>
                {t(
                  data.broker.state === 'CONNECTED'
                    ? 'ui.mqttConnected'
                    : data.broker.state === 'DISABLED'
                      ? 'ui.mqttDisabled'
                      : 'ui.mqttDisconnected',
                )}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttDevice')}>
              <Tag
                color={
                  data.heartbeat.state === 'ONLINE'
                    ? 'green'
                    : data.heartbeat.state === 'UNSTABLE'
                      ? 'orange'
                      : 'default'
                }
              >
                {t(
                  data.heartbeat.state === 'ONLINE'
                    ? 'ui.mqttOnline'
                    : data.heartbeat.state === 'UNSTABLE'
                      ? 'ui.mqttUnstable'
                      : data.heartbeat.state === 'OFFLINE'
                        ? 'ui.mqttOffline'
                        : 'ui.mqttUnknown',
                )}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttConfig')}>
              <Tag color={data.configuration.state === 'SYNCED' ? 'green' : 'orange'}>
                {t(
                  data.configuration.state === 'SYNCED'
                    ? 'ui.mqttSynced'
                    : data.configuration.state === 'PENDING'
                      ? 'ui.mqttPending'
                      : data.configuration.state === 'AHEAD'
                        ? 'ui.mqttAhead'
                        : 'ui.mqttUnknown',
                )}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttDriver')}>
              <Tag
                color={
                  driver?.driver_healthy === true
                    ? 'green'
                    : driver?.driver_healthy === false
                      ? 'red'
                      : 'default'
                }
              >
                {driver?.driver_healthy === true
                  ? t('ui.mqttHealthy')
                  : driver?.driver_healthy === false
                    ? `${t('ui.mqttFault')}: ${String(driver.fault_code ?? 'ACTUATOR_FAULT')}`
                    : unknown}
              </Tag>
            </Descriptions.Item>
            {[1, 2].map((door) => {
              const open = driver?.[`door_${door}_open`];
              const valid =
                telemetryFresh &&
                driver?.sensor_present === true &&
                driver.inputs_valid !== false &&
                typeof open === 'boolean';
              return (
                <Descriptions.Item key={door} label={t('ui.doorNumber', { door })}>
                  <Tag color={valid ? (open ? 'red' : 'green') : 'default'}>
                    {t(
                      !valid
                        ? 'ui.doorStateUnknown'
                        : open
                          ? 'ui.doorStateOpen'
                          : 'ui.doorStateClosed',
                    )}
                  </Tag>
                </Descriptions.Item>
              );
            })}
            <Descriptions.Item label={t('ui.machineWifi')} span={{ xs: 1, sm: 2 }}>
              <MachineWifiStatus
                machineId={machineId}
                status={data.heartbeat.state === 'UNKNOWN' ? status : data.heartbeat.state}
              />
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttHeartbeatAt')}>
              {formatDateTime(data.heartbeat.lastReceivedAt)}
              {data.heartbeat.ageSec !== null && (
                <div>{t('ui.mqttAge', { seconds: data.heartbeat.ageSec })}</div>
              )}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.firmwareVersion')}>
              {data.heartbeat.firmwareVersion ?? unknown}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttUptime')}>
              {data.heartbeat.uptimeSec ?? unknown}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttVersions')}>
              {data.configuration.serverVersion} / {data.configuration.publishedVersion ?? '—'} /{' '}
              {data.configuration.reportedVersion ?? '—'}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttConfigSentAt')}>
              {formatDateTime(data.configuration.publishedAt)}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttReportedAt')}>
              {formatDateTime(data.configuration.reportedAt)}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttReconnects')}>
              {data.broker.reconnectCount}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.mqttBrokerError')}>
              {formatDateTime(data.broker.lastErrorAt)}
            </Descriptions.Item>
          </Descriptions>
          <Typography.Title level={5}>{t('ui.mqttBottlesTitle')}</Typography.Title>
          <Typography.Paragraph type="secondary">{t('ui.mqttBottlesHint')}</Typography.Paragraph>
          <Space wrap style={{ marginBottom: 16 }}>
            {[1, 2, 3, 4, 5].map((slot) => {
              const prefix = `slot_${slot}_bottle_`;
              const sampleAge = driver?.[`${prefix}age_ms`];
              const valid =
                telemetryFresh &&
                driver?.[`${prefix}valid`] === true &&
                typeof sampleAge === 'number' &&
                sampleAge >= 0 &&
                sampleAge <= 100;
              const state = valid ? driver?.[`${prefix}state`] : 'UNKNOWN';
              return (
                <Tag
                  key={slot}
                  color={state === 'PRESENT' ? 'green' : state === 'ABSENT' ? 'red' : 'default'}
                >
                  {t('ui.mqttBottleNumber', { slot })}:{' '}
                  {t(
                    state === 'PRESENT'
                      ? 'ui.mqttBottlePresent'
                      : state === 'ABSENT'
                        ? 'ui.mqttBottleAbsent'
                        : 'ui.mqttBottleUnknown',
                  )}
                </Tag>
              );
            })}
          </Space>
          <MqttIncidentTable
            machineSerial={data.machineSerial}
            events={eventsQuery.data?.items ?? []}
            loading={eventsQuery.isLoading}
          />
          <Typography.Paragraph type="secondary">
            {t('ui.mqttSnapshotAt', { at: formatDateTime(data.observedAt) })}
          </Typography.Paragraph>
        </>
      )}
    </Card>
  );
}
