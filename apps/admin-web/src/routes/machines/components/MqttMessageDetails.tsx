import type { MessageKey } from '@scentstation/i18n';
import { Typography } from 'antd';
import { formatDateTime, formatMl, formatNumber } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import type { MachineMqttMonitor } from '../api';

type Trace = MachineMqttMonitor['messages'][number];
type Value = Trace['fields'][string] | undefined;
type Format =
  | 'text'
  | 'enum'
  | 'date'
  | 'hex'
  | 'dbm'
  | 'ms'
  | 'ml'
  | 'yes'
  | 'on'
  | 'door'
  | 'health'
  | 'running';

const VALUE_LABELS: Readonly<Record<string, MessageKey>> = {
  AC: 'ui.mqttPowerAc',
  BATTERY: 'ui.mqttPowerBattery',
  LOW_BATTERY: 'ui.mqttPowerLow',
  NORMAL: 'ui.mqttNormal',
  MAINTENANCE: 'ui.mqttMaintenance',
  DISABLED: 'ui.mqttModeDisabled',
  TEST: 'ui.mqttModeTest',
  PRIMARY: 'ui.machineWifiPrimary',
  BACKUP: 'ui.machineWifiBackup',
  UNKNOWN: 'ui.mqttBottleUnknown',
  IDLE: 'ui.mqttIdle',
  RUNNING: 'ui.mqttRunning',
  FAULT: 'ui.mqttFault',
  ACK: 'ui.mqttStageAck',
  REJECT: 'ui.mqttStageReject',
  RESULT: 'ui.mqttStageResult',
  DISPENSE: 'ui.mqttDispense',
  DIAGNOSTIC: 'ui.mqttDiagnostic',
  BOOT: 'ui.mqttEventBoot',
  SHUTDOWN: 'ui.mqttEventShutdown',
  RECONNECTED: 'ui.mqttEventReconnected',
  MODE_CHANGED: 'ui.mqttEventModeChanged',
  SENSOR_ERROR: 'ui.mqttEventSensorError',
  DISPENSE_ERROR: 'ui.mqttEventDispenseError',
  DOOR_OPENED: 'ui.mqttEventDoorOpened',
  DOOR_CLOSED: 'ui.mqttEventDoorClosed',
  ENTER: 'ui.testStart',
  EXIT: 'ui.testExit',
  STOP: 'ui.testStop',
  LIGHT: 'ui.testLight',
  REPEAT: 'ui.testRepeat',
  PRIME: 'ui.testPrime',
  CONTINUOUS: 'ui.testContinuous',
  NONE: 'ui.mqttNoFault',
};

const FIELDS: readonly (readonly [string, MessageKey, Format?])[] = [
  ['device_at', 'ui.mqttDeviceAt', 'date'],
  ['firmware_version', 'ui.firmwareVersion'],
  ['configuration_version', 'ui.mqttConfigVersion'],
  ['operating_mode', 'ui.operatingMode', 'enum'],
  ['uptime_sec', 'ui.mqttUptime'],
  ['power_status', 'ui.mqttPower', 'enum'],
  ['sensor_present', 'ui.mqttDoorSensors', 'yes'],
  ['inputs_valid', 'ui.mqttDoorInputs', 'yes'],
  ['authorized', 'ui.mqttDoorAuthorized', 'yes'],
  ['buzzer_on', 'ui.mqttBuzzer', 'on'],
  ['wifi_connected', 'ui.mqttWifiConnected', 'yes'],
  ['wifi_ssid', 'ui.mqttWifiSsid'],
  ['wifi_role', 'ui.mqttWifiRole', 'enum'],
  ['wifi_rssi_dbm', 'ui.mqttWifiRssi', 'dbm'],
  ['wifi_channel', 'ui.mqttWifiChannel'],
  ['driver_healthy', 'ui.mqttDriverStatus', 'health'],
  ['fault_code', 'ui.mqttFaultCode', 'enum'],
  ['hard_timeout', 'ui.mqttHardTimeout', 'yes'],
  ['pcf_expected', 'ui.mqttPcfExpected', 'hex'],
  ['pcf_actual', 'ui.mqttPcfActual', 'hex'],
  ['i2c_detail', 'ui.mqttI2cDetail'],
  ['event_type', 'ui.mqttEventType', 'enum'],
  ['slot_number', 'ui.mqttCommandSlot'],
  ['command_type', 'ui.mqttCommandType', 'enum'],
  ['stage', 'ui.mqttCommandStage', 'enum'],
  ['success', 'ui.mqttCommandSuccess', 'yes'],
  ['failure_code', 'ui.mqttFailureCode'],
  ['result_code', 'ui.mqttResultCode'],
  ['command_ref', 'ui.mqttCommandRef'],
  ['action', 'ui.mqttTestAction', 'enum'],
  ['accepted', 'ui.mqttTestAccepted', 'yes'],
  ['test_mode', 'ui.mqttTestMode', 'on'],
  ['pump_running', 'ui.mqttPumpRunning', 'running'],
  ['continuous_running', 'ui.mqttContinuousRunning', 'yes'],
  ['repeat_completed', 'ui.mqttRepeatCompleted'],
];

/** Chỉ trình bày các trường được định nghĩa; không in payload hoặc khóa tùy ý lên giao diện. */
export function MqttMessageDetails({
  message,
  compact = false,
}: {
  message: Trace;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const f = message.fields;
  const unknown = t('ui.mqttBottleUnknown');
  function display(value: Value, format: Format = 'text'): string {
    if (value === null || value === undefined) return unknown;
    if (['yes', 'on', 'door', 'health', 'running'].includes(format)) {
      if (typeof value !== 'boolean') return unknown;
      const labels = {
        yes: ['ui.mqttNo', 'ui.mqttYes'],
        on: ['ui.mqttOff', 'ui.mqttOn'],
        door: ['ui.doorStateClosed', 'ui.doorStateOpen'],
        health: ['ui.mqttFault', 'ui.mqttHealthy'],
        running: ['ui.mqttIdle', 'ui.mqttRunning'],
      } as const;
      return t(labels[format as keyof typeof labels][Number(value)]!);
    }
    if (format === 'date') return typeof value === 'string' ? formatDateTime(value) : unknown;
    if (format !== 'text' && format !== 'enum') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return unknown;
      if (format === 'hex') return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
      if (format === 'ml') return formatMl(value);
      return `${formatNumber(value)} ${format === 'dbm' ? 'dBm' : 'ms'}`;
    }
    if (typeof value === 'number') return formatNumber(value);
    if (typeof value === 'boolean') return t(value ? 'ui.mqttYes' : 'ui.mqttNo');
    const label =
      format === 'enum' && Object.hasOwn(VALUE_LABELS, value) ? VALUE_LABELS[value] : undefined;
    return label ? t(label) : value;
  }
  if (message.status === 'REJECTED' || message.status === 'FAILED')
    return (
      <Typography.Text type="secondary">
        {t(message.status === 'REJECTED' ? 'ui.mqttRejectedFields' : 'ui.mqttFailedFields')}
      </Typography.Text>
    );

  const rows = FIELDS.filter(([field]) => Object.hasOwn(f, field)).map(
    ([field, label, format]) => ({
      id: field,
      label: t(label),
      value: display(f[field], format),
    }),
  );
  const hasDoorData = [
    'door_open',
    'door_1_open',
    'door_2_open',
    'sensor_present',
    'inputs_valid',
  ].some((field) => Object.hasOwn(f, field));
  for (const door of [1, 2]) {
    const field = `door_${door}_open`;
    if ((message.kind === 'telemetry' && hasDoorData) || Object.hasOwn(f, field))
      rows.push({
        id: field,
        label: t('ui.doorNumber', { door }),
        value:
          f.inputs_valid === false || f.sensor_present === false
            ? unknown
            : display(f[field], 'door'),
      });
  }
  const hasActuators = [1, 2, 3, 4, 5].some((slot) =>
    Object.hasOwn(f, `slot_${slot}_actuator_status`),
  );
  for (const slot of [1, 2, 3, 4, 5]) {
    const p = `slot_${slot}_`;
    if (Object.hasOwn(f, `${p}bottle_state`)) {
      const age = f[`${p}bottle_age_ms`];
      const valid =
        f[`${p}bottle_valid`] === true && typeof age === 'number' && age >= 0 && age <= 100;
      const state = valid ? f[`${p}bottle_state`] : 'UNKNOWN';
      rows.push({
        id: `${p}bottle`,
        label: t('ui.mqttBottleNumber', { slot }),
        value: t(
          state === 'PRESENT'
            ? 'ui.mqttBottlePresent'
            : state === 'ABSENT'
              ? 'ui.mqttBottleAbsent'
              : 'ui.mqttBottleUnknown',
        ),
      });
    }
    for (const [suffix, label, format] of [
      ['actuator_status', 'ui.mqttActuator', 'enum'],
      ['estimated_remaining_ml', 'ui.mqttEstimatedMl', 'ml'],
      ['bottle_valid', 'ui.mqttSampleValid', 'yes'],
      ['bottle_age_ms', 'ui.mqttSampleAge', 'ms'],
    ] as const) {
      if (Object.hasOwn(f, `${p}${suffix}`))
        rows.push({
          id: `${p}${suffix}`,
          label: t(label, { slot }),
          value: display(f[`${p}${suffix}`], format),
        });
    }
  }
  if (!rows.length)
    return <Typography.Text type="secondary">{t('ui.mqttNoMessageFields')}</Typography.Text>;
  const isDiagnostic = (id: string) =>
    ['pcf_expected', 'pcf_actual', 'i2c_detail', 'hard_timeout'].includes(id) ||
    /_bottle_(valid|age_ms)$/.test(id);
  const renderRows = (items: typeof rows) => (
    <dl
      style={{
        margin: 0,
        display: 'grid',
        gridTemplateColumns: 'minmax(130px, 1fr) minmax(100px, 1.2fr)',
        gap: '4px 12px',
      }}
    >
      {items.map((row) => (
        <div key={row.id} style={{ display: 'contents' }}>
          <dt>
            <Typography.Text type="secondary">{row.label}</Typography.Text>
          </dt>
          <dd style={{ margin: 0, fontWeight: 500 }}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
  const diagnosticRows = rows.filter((row) => isDiagnostic(row.id));
  const summaryFields = new Set([
    'firmware_version',
    'configuration_version',
    'operating_mode',
    'uptime_sec',
    'power_status',
    'door_1_open',
    'door_2_open',
    'driver_healthy',
    'fault_code',
    'event_type',
    'slot_number',
    'command_type',
    'stage',
    'success',
    'action',
    'accepted',
    'failure_code',
    'result_code',
  ]);
  const summaryRows = rows.filter(
    (row) => summaryFields.has(row.id) || /^slot_\d_bottle$/.test(row.id),
  );
  const visibleRows = compact
    ? summaryRows.length
      ? summaryRows
      : rows.slice(0, 2)
    : rows.filter((row) => !isDiagnostic(row.id));
  return (
    <div style={{ minWidth: 320, maxWidth: 780, overflowWrap: 'anywhere' }}>
      {renderRows(visibleRows)}
      {!compact && diagnosticRows.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: 'pointer', marginBottom: 6 }}>
            {t('ui.mqttSignalDetails')}
          </summary>
          {renderRows(diagnosticRows)}
        </details>
      )}
      {!compact && hasActuators && (
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '8px 0 0' }}>
          {t('ui.mqttActuatorHint')}
        </Typography.Paragraph>
      )}
    </div>
  );
}
