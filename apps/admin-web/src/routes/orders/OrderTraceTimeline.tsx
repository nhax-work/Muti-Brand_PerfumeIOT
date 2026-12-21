import { Alert, Space, Spin, Tag, Timeline, Typography } from 'antd';
import { errorMessage } from '@/shared/api';
import { codeLabel } from '@/shared/codes';
import { formatNumber, formatPreciseDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { ORDER_STATUS_LABEL } from '@/shared/order-status';
import { type OrderTrace, type OrderStatus, useOrderTraceNetwork } from './api';
import { buildOrderTimeline } from './order-trace-timeline';

export function OrderTraceTimeline({ trace }: { trace: OrderTrace }) {
  const { t } = useI18n();
  const network = useOrderTraceNetwork(trace);
  const milestones = buildOrderTimeline(trace, network.data);
  const sources = {
    backend: 'ui.traceSourceBackend',
    provider: 'ui.traceSourceProvider',
    kiosk: 'ui.traceSourceKiosk',
    mqtt: 'ui.traceSourceMqtt',
  } as const;
  const evidenceLabels = {
    BROKER_WILL: 'ui.traceEvidenceWill',
    HEARTBEAT_TIMEOUT: 'ui.traceEvidenceTimeout',
    HEARTBEAT: 'ui.traceEvidenceHeartbeat',
    WIFI_TELEMETRY: 'ui.traceEvidenceWifi',
    SYSTEM: 'ui.traceEvidenceSystem',
  } as const;
  return (
    <div>
      <Typography.Title level={5}>{t('ui.traceTimelineTitle')}</Typography.Title>
      <Typography.Paragraph type="secondary">{t('ui.traceTimelineHint')}</Typography.Paragraph>
      {network.isLoading && <Spin size="small" />}
      {network.error && (
        <Alert
          type="warning"
          showIcon
          title={t(network.data ? 'ui.orderRefreshFailed' : 'ui.traceMqttLoadFailed')}
          description={errorMessage(network.error, t)}
        />
      )}
      {network.data &&
        !milestones.some(
          (m) =>
            m.label === 'ui.traceMqttOnline' ||
            m.label === 'ui.traceMqttOffline' ||
            m.label === 'ui.traceMqttUnstable',
        ) && (
          <Typography.Paragraph type="secondary">{t('ui.traceMqttNoHistory')}</Typography.Paragraph>
        )}
      <Timeline
        items={milestones.map((m, i) => ({
          key: m.id,
          color: m.color,
          content: (
            <Space orientation="vertical" size={2}>
              <Space wrap size={4}>
                <Typography.Text strong>{t(m.label)}</Typography.Text>
                <Tag>{t(sources[m.source])}</Tag>
                {m.status && (
                  <Tag>
                    {m.label === 'ui.traceOrderStatus'
                      ? t(ORDER_STATUS_LABEL[m.status as OrderStatus])
                      : codeLabel(t, 'commandStatus', m.status)}
                  </Tag>
                )}
              </Space>
              <Typography.Text>
                <time dateTime={m.at} title={m.at}>
                  {formatPreciseDateTime(m.at)}
                </time>
              </Typography.Text>
              <Typography.Text type="secondary">
                {t('ui.traceElapsed', {
                  seconds: formatNumber(
                    (Date.parse(m.at) - Date.parse(trace.order.createdAt)) / 1000,
                    3,
                  ),
                })}
                {i > 0 &&
                  ` · ${t('ui.traceDelta', { seconds: formatNumber((Date.parse(m.at) - Date.parse(milestones[i - 1]!.at)) / 1000, 3) })}`}
              </Typography.Text>
              {m.deviceAt && (
                <Typography.Text type="secondary">
                  {t('ui.traceDeviceTime', { at: formatPreciseDateTime(m.deviceAt) })}
                </Typography.Text>
              )}
              {m.evidence && (
                <Typography.Text>
                  {t(
                    evidenceLabels[m.evidence as keyof typeof evidenceLabels] ??
                      'ui.traceEvidenceSystem',
                  )}
                </Typography.Text>
              )}
              {m.lastHeartbeatAt && (
                <Typography.Text type="secondary">
                  {t('ui.traceLastHeartbeat', { at: formatPreciseDateTime(m.lastHeartbeatAt) })}
                </Typography.Text>
              )}
              {m.gap !== undefined && (
                <Typography.Text>{t('ui.machineEventGap', { seconds: m.gap })}</Typography.Text>
              )}
              {m.threshold !== undefined && (
                <Typography.Text>
                  {t('ui.traceThreshold', { seconds: m.threshold })}
                </Typography.Text>
              )}
              {m.ssid && <Typography.Text>{m.ssid}</Typography.Text>}
              {m.reason && (
                <Typography.Text>
                  {m.label === 'ui.traceOrderStatus' || m.label === 'ui.traceCommandClosed'
                    ? t('ui.orderRecordedCode', { code: m.reason })
                    : codeLabel(t, 'orderCode', m.reason)}
                </Typography.Text>
              )}
              {m.token && (
                <Typography.Text type="secondary" copyable style={{ fontSize: 12 }}>
                  {m.token}
                </Typography.Text>
              )}
            </Space>
          ),
        }))}
      />
    </div>
  );
}
