import type { components } from '@scentstation/contracts';
import type { MessageKey } from '@scentstation/i18n';
import type { OrderTrace } from './api';

export type ConnectionHistory = components['schemas']['MachineStatusHistoryEntry'];
export type TraceDeviceEvent = components['schemas']['DeviceEvent'];
export interface TraceNetwork {
  history: ConnectionHistory[];
  events: TraceDeviceEvent[];
  /** Khoảng đã đọc thành công; không dùng dữ liệu trước khi đóng đơn để xác nhận cửa sổ bấm. */
  window?: { from: string; to?: string };
}
export interface TraceMilestone {
  id: string;
  at: string;
  label: MessageKey;
  source: 'backend' | 'provider' | 'kiosk' | 'mqtt';
  status?: string | null;
  reason?: string | null;
  token?: string;
  deviceAt?: string | null;
  evidence?: string;
  gap?: number;
  threshold?: number;
  lastHeartbeatAt?: string;
  ssid?: string;
  color: 'blue' | 'green' | 'red' | 'orange';
}

const TERMINAL = new Set(['DISPENSED', 'FAILED', 'FORFEITED', 'EXPIRED', 'REFUNDED']);
/** MQTT chỉ trong thời gian phục vụ đơn; hoàn tiền về sau không kéo dài cửa sổ kết nối. */
export function traceNetworkWindow(trace: Pick<OrderTrace, 'order' | 'statusHistory'>) {
  const ends = trace.statusHistory
    .filter((h) => TERMINAL.has(h.toStatus))
    .map((h) => h.occurredAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return { from: trace.order.createdAt, to: ends[0] };
}

export function buildOrderTimeline(trace: OrderTrace, network?: TraceNetwork): TraceMilestone[] {
  const rows: TraceMilestone[] = [];
  const add = (row: TraceMilestone) => {
    if (Number.isFinite(Date.parse(row.at))) rows.push(row);
  };
  add({
    id: 'created',
    at: trace.order.createdAt,
    label: 'ui.traceOrderCreated',
    source: 'backend',
    color: 'blue',
  });
  for (const h of trace.statusHistory) {
    if (h.toStatus === 'CREATED') continue;
    add({
      id: `order-${h.id}`,
      at: h.occurredAt,
      label: 'ui.traceOrderStatus',
      source: 'backend',
      status: h.toStatus,
      reason: h.reason,
      color: h.toStatus === 'FAILED' ? 'red' : h.toStatus === 'DISPENSED' ? 'green' : 'blue',
    });
  }
  for (const p of trace.payments)
    if (p.paidAt)
      add({
        id: `pay-${p.id}`,
        at: p.paidAt,
        label: 'ui.tracePaymentProvider',
        source: 'provider',
        color: 'green',
      });
  if (trace.order.readyConfirmedAt)
    add({
      id: 'ready',
      at: trace.order.readyConfirmedAt,
      label: 'ui.traceCustomerReady',
      source: 'kiosk',
      color: 'blue',
    });
  for (const c of trace.dispenseCommands) {
    const token = c.commandToken;
    add({
      id: `cmd-${c.id}`,
      at: c.createdAt,
      label: 'ui.traceCommandCreated',
      source: 'backend',
      token,
      color: 'blue',
    });
    if (c.sentAt)
      add({
        id: `sent-${c.id}`,
        at: c.sentAt,
        label: 'ui.traceCommandSent',
        source: 'mqtt',
        token,
        color: 'blue',
      });
    if (c.acknowledgedAt)
      add({
        id: `ack-${c.id}`,
        at: c.acknowledgedAt,
        label: 'ui.traceCommandAck',
        source: 'mqtt',
        token,
        color: 'green',
      });
    if (c.result)
      add({
        id: `result-${c.id}`,
        at: c.result.receivedAt,
        deviceAt: c.result.executedAt,
        label: c.result.success ? 'ui.traceResultSuccess' : 'ui.traceResultFailure',
        source: 'mqtt',
        token,
        reason: c.result.failureCode,
        color: c.result.success ? 'green' : 'red',
      });
    else if (c.completedAt)
      add({
        id: `closed-${c.id}`,
        at: c.completedAt,
        label: 'ui.traceCommandClosed',
        source: 'backend',
        token,
        status: c.status,
        reason: trace.order.failureCode,
        color: 'orange',
      });
  }
  for (const log of trace.auditLogs ?? []) {
    if (!['dsp.command.unknown', 'dsp.press_timeout.unconfirmed'].includes(log.action)) continue;
    add({
      id: `review-${log.id}`,
      at: log.occurredAt,
      label: 'ui.traceResultUnknown',
      source: 'backend',
      color: 'orange',
    });
  }
  for (const adjustment of trace.inventoryAdjustments ?? []) {
    add({
      id: `inventory-${adjustment.id}`,
      at: adjustment.createdAt,
      label: 'ui.orderTraceInventory',
      source: 'backend',
      reason: adjustment.reason,
      color: 'blue',
    });
  }
  const { from, to } = traceNetworkWindow(trace);
  const start = Date.parse(from),
    end = to ? Date.parse(to) : Infinity;
  const inWindow = (at: string) => Date.parse(at) >= start && Date.parse(at) <= end;
  const evidence = network?.events ?? [];
  for (const h of network?.history ?? []) {
    if (!h.toConnectionStatus || !inWindow(h.occurredAt)) continue;
    const type =
      h.toConnectionStatus === 'ONLINE'
        ? 'CONNECTION_RESTORED'
        : h.toConnectionStatus === 'UNSTABLE'
          ? 'CONNECTION_UNSTABLE'
          : 'CONNECTION_LOST';
    const e = evidence.find((e) => e.eventType === type && e.occurredAt === h.occurredAt);
    const p = e?.payload;
    add({
      id: `mqtt-${h.id}`,
      at: h.occurredAt,
      label:
        h.toConnectionStatus === 'ONLINE'
          ? 'ui.traceMqttOnline'
          : h.toConnectionStatus === 'UNSTABLE'
            ? 'ui.traceMqttUnstable'
            : 'ui.traceMqttOffline',
      source: 'mqtt',
      color:
        h.toConnectionStatus === 'ONLINE'
          ? 'green'
          : h.toConnectionStatus === 'UNSTABLE'
            ? 'orange'
            : 'red',
      evidence: typeof p?.evidence === 'string' ? p.evidence : h.source,
      lastHeartbeatAt: typeof p?.last_heartbeat_at === 'string' ? p.last_heartbeat_at : undefined,
      gap: typeof p?.heartbeat_gap_sec === 'number' ? p.heartbeat_gap_sec : undefined,
      threshold: typeof p?.threshold_sec === 'number' ? p.threshold_sec : undefined,
    });
  }
  const networkLabels: Record<string, MessageKey> = {
    CONNECTION_RESTORED: 'ui.traceMqttOnline',
    CONNECTION_UNSTABLE: 'ui.traceMqttUnstable',
    CONNECTION_LOST: 'ui.traceMqttOffline',
    WIFI_BACKUP_CONNECTED: 'ui.machineEventWifiBackup',
    WIFI_PRIMARY_RESTORED: 'ui.machineEventWifiPrimary',
    DEVICE_RESTARTED: 'ui.machineEventRestarted',
    RECONNECTED: 'ui.mqttEventReconnected',
  };
  for (const e of evidence) {
    const label = networkLabels[e.eventType];
    if (!label || !inWindow(e.receivedAt)) continue;
    if (
      e.eventType.startsWith('CONNECTION_') &&
      network?.history.some((h) => h.toConnectionStatus && h.occurredAt === e.occurredAt)
    )
      continue;
    add({
      id: `event-${e.id}`,
      at: e.receivedAt,
      deviceAt: e.payload?.source === 'SERVER' ? undefined : e.occurredAt,
      label,
      source: 'mqtt',
      color:
        e.eventType === 'CONNECTION_LOST'
          ? 'red'
          : ['CONNECTION_RESTORED', 'WIFI_PRIMARY_RESTORED', 'RECONNECTED'].includes(e.eventType)
            ? 'green'
            : 'orange',
      evidence: typeof e.payload?.evidence === 'string' ? e.payload.evidence : undefined,
      lastHeartbeatAt:
        typeof e.payload?.last_heartbeat_at === 'string' ? e.payload.last_heartbeat_at : undefined,
      gap:
        typeof e.payload?.heartbeat_gap_sec === 'number' ? e.payload.heartbeat_gap_sec : undefined,
      threshold: typeof e.payload?.threshold_sec === 'number' ? e.payload.threshold_sec : undefined,
      ssid: typeof e.payload?.ssid === 'string' ? e.payload.ssid : undefined,
    });
  }
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
