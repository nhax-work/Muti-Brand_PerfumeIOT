import type { Schema } from '@scentstation/contracts';
import type { MqttMonitor } from '../../adapters/mqtt/mqtt.monitor.js';

/** Dùng cùng bản tin đã lọc với web; không đưa log lệnh/phiên TEST vào danh mục công khai. */
export function buildKioskDiagnostics(
  trace: ReturnType<MqttMonitor['snapshot']>,
): Schema<'KioskMachineDiagnostics'> {
  const report = (message: typeof trace.latestTelemetry): Schema<'KioskDeviceReport'> | null =>
    message?.status === 'ACCEPTED'
      ? { receivedAt: message.at, fields: { ...message.fields } }
      : null;
  return {
    observedAt: trace.observedAt,
    brokerState: trace.broker.state,
    heartbeat: report(trace.latestHeartbeat),
    telemetry: report(trace.latestTelemetry),
  };
}
