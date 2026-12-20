import type { MachineConnectionStatus, Schema } from '@scentstation/contracts';
import type { MqttMonitor } from '../../adapters/mqtt/mqtt.monitor.js';

export function buildMqttMonitor(
  machine: {
    id: string;
    serial_number: string;
    status: MachineConnectionStatus;
    last_seen_at: Date | null;
    firmware_version: string | null;
    configuration_version: number;
    simulator_enabled: boolean;
  },
  trace: ReturnType<MqttMonitor['snapshot']>,
  unstableSec: number,
  offlineSec: number,
): Schema<'MachineMqttMonitor'> {
  const now = Date.parse(trace.observedAt);
  const age = machine.last_seen_at
    ? Math.max(0, Math.floor((now - machine.last_seen_at.getTime()) / 1000))
    : null;
  // Last Will đã hạ trạng thái trong DB dù heartbeat vẫn mới; GET không được nâng nó trở lại.
  const state =
    age === null
      ? 'UNKNOWN'
      : machine.status === 'OFFLINE' || age >= offlineSec
        ? 'OFFLINE'
        : machine.status === 'UNSTABLE' || age >= unstableSec
          ? 'UNSTABLE'
          : 'ONLINE';
  const number = (value: unknown) => (typeof value === 'number' ? value : null);
  const reportedVersion = number(trace.latestHeartbeat?.fields.configuration_version);
  // A previous heartbeat or a successful publish does not prove the ESP received the current config.
  const freshReport =
    trace.latestHeartbeat !== null &&
    now - Date.parse(trace.latestHeartbeat.at) < unstableSec * 1000;
  const syncState =
    reportedVersion === null ||
    state !== 'ONLINE' ||
    !freshReport ||
    trace.broker.state !== 'CONNECTED'
      ? 'UNKNOWN'
      : reportedVersion === machine.configuration_version
        ? 'SYNCED'
        : reportedVersion > machine.configuration_version
          ? 'AHEAD'
          : 'PENDING';
  return {
    machineId: machine.id,
    machineSerial: machine.serial_number,
    simulator: machine.simulator_enabled,
    observedAt: trace.observedAt,
    windowStartedAt: trace.windowStartedAt,
    broker: trace.broker,
    heartbeat: {
      state,
      lastReceivedAt: machine.last_seen_at?.toISOString() ?? null,
      ageSec: age,
      firmwareVersion: machine.firmware_version,
      uptimeSec: number(trace.latestHeartbeat?.fields.uptime_sec),
    },
    configuration: {
      state: syncState,
      serverVersion: machine.configuration_version,
      reportedVersion,
      publishedVersion: number(trace.latestConfig?.fields.configuration_version),
      publishedAt: trace.latestConfig?.at ?? null,
      reportedAt: trace.latestHeartbeat?.at ?? null,
    },
    counters: trace.counters,
    latestTelemetry: trace.latestTelemetry,
    messages: trace.messages,
  };
}
