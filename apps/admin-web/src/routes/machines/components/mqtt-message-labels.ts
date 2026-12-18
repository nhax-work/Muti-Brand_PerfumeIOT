import type { MessageKey } from '@scentstation/i18n';
import type { MachineMqttMonitor } from '../api';

export const MQTT_KIND_LABELS = {
  heartbeat: 'ui.mqttKindHeartbeat',
  status: 'ui.mqttKindStatus',
  telemetry: 'ui.mqttKindTelemetry',
  event: 'ui.mqttKindEvent',
  config: 'ui.mqttKindConfig',
  command: 'ui.mqttKindCommand',
  'command/result': 'ui.mqttKindResult',
  'test/command': 'ui.mqttKindTestCommand',
  'test/result': 'ui.mqttKindTestResult',
} as const satisfies Record<MachineMqttMonitor['messages'][number]['kind'], MessageKey>;
