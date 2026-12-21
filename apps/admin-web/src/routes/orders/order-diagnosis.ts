import type { MessageKey } from '@scentstation/i18n';
import type { Order, OrderTrace } from './api';
import type { TraceNetwork } from './order-trace-timeline';
import { traceNetworkWindow } from './order-trace-timeline';

export function needsOrderDiagnosis(order: Order) {
  if (order.status === 'REFUNDED' && !order.needsManualReview) return false;
  return Boolean(
    order.needsManualReview || order.failureCode || ['FAILED', 'FORFEITED'].includes(order.status),
  );
}

export interface OrderDiagnosis {
  title: MessageKey;
  network: MessageKey;
  confirmed: boolean;
}

/** Chỉ giải thích kết quả; không ghi đè trạng thái nghiệp vụ do backend lưu. */
export function diagnoseOrder(
  trace: Pick<OrderTrace, 'order' | 'statusHistory' | 'dispenseCommands'>,
  network?: TraceNetwork,
  unavailable = false,
  commandAbsent = false,
): OrderDiagnosis {
  const c = trace.dispenseCommands.at(-1);
  const from = Date.parse(
    c?.acknowledgedAt ?? c?.sentAt ?? c?.createdAt ?? trace.order.paidAt ?? trace.order.createdAt,
  );
  const end = Date.parse(
    c?.result?.receivedAt ?? c?.completedAt ?? traceNetworkWindow(trace).to ?? '',
  );
  const to = Number.isFinite(end) ? end : Infinity;
  const connections = (network?.history ?? [])
    .filter((h) => h.toConnectionStatus && Date.parse(h.occurredAt) <= to)
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
  const baseline = connections.filter((h) => Date.parse(h.occurredAt) <= from).at(-1);
  const interrupted =
    baseline?.toConnectionStatus === 'OFFLINE' ||
    baseline?.toConnectionStatus === 'UNSTABLE' ||
    connections.some(
      (h) => Date.parse(h.occurredAt) >= from && h.toConnectionStatus !== 'ONLINE',
    ) ||
    (network?.events ?? []).some(
      (e) =>
        Date.parse(e.receivedAt) >= from &&
        Date.parse(e.receivedAt) <= to &&
        [
          'CONNECTION_LOST',
          'CONNECTION_UNSTABLE',
          'WIFI_BACKUP_CONNECTED',
          'DEVICE_RESTARTED',
        ].includes(e.eventType),
    );
  const stable =
    !unavailable &&
    !!network &&
    !interrupted &&
    baseline?.toConnectionStatus === 'ONLINE' &&
    (!network.window ||
      (Date.parse(network.window.from) <= from &&
        (!Number.isFinite(to) ||
          (network.window.to !== undefined && Date.parse(network.window.to) >= to))));
  const mqtt: MessageKey =
    unavailable || !network
      ? 'ui.orderMqttUnverified'
      : interrupted
        ? 'ui.orderMqttInterrupted'
        : stable
          ? 'ui.orderMqttContinuous'
          : 'ui.orderMqttInsufficient';
  const answer = (title: MessageKey, confirmed = false): OrderDiagnosis => ({
    title,
    confirmed,
    network: mqtt,
  });
  // RESULT là bằng chứng trực tiếp qua MQTT, kể cả khi được gửi bù sau khi mạng trở lại.
  if (c?.result?.success) return answer('ui.orderResultConfirmed', true);
  // Những kết cục tài chính đã xác nhận không bị đổi vì máy mất mạng về sau.
  if (['REFUNDED', 'REFUND_PENDING', 'EXPIRED'].includes(trace.order.status))
    return answer('ui.orderBackendOutcome', true);
  if (
    trace.order.failureCode === 'PRESS_TIMEOUT' ||
    c?.result?.failureCode === 'PRESS_TIMEOUT' ||
    trace.order.status === 'FORFEITED'
  ) {
    return stable && c?.status === 'REJECTED' && !!c.acknowledgedAt && !!c.completedAt
      ? answer('ui.orderPressTimeoutConfirmed', true)
      : answer(interrupted ? 'ui.orderConnectionOutcomeUnknown' : 'ui.orderOutcomeUnverified');
  }
  if (c?.result) return answer('ui.orderDeviceFailureConfirmed', true);
  if (c?.status === 'REJECTED') return answer('ui.orderDeviceRejectConfirmed', true);
  if (commandAbsent || (c?.status === 'EXPIRED' && !c.sentAt))
    return answer('ui.orderCommandNotSent', true);
  if (interrupted) return answer('ui.orderConnectionOutcomeUnknown');
  return answer('ui.orderOutcomeUnverified');
}
