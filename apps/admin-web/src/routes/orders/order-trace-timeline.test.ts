import { describe, expect, it } from 'vitest';
import type { OrderTrace } from './api';
import { buildOrderTimeline, traceNetworkWindow, type TraceNetwork } from './order-trace-timeline';

const start = '2026-12-21T00:00:00Z';
function trace(): OrderTrace {
  return {
    order: {
      id: 'o1',
      brandId: 'b1',
      slotRentalId: 'r1',
      revenueOwner: 'BRAND',
      machineId: 'm1',
      slotId: 's1',
      amount: '1000',
      currency: 'VND',
      paymentReference: 'ORD-TRACE',
      expiresAt: '2026-12-21T00:05:00Z',
      createdAt: start,
      paidAt: '2026-12-21T00:00:01Z',
      readyConfirmedAt: '2026-12-21T00:00:02Z',
      status: 'DISPENSE_REQUESTED',
    },
    statusHistory: [
      {
        id: 'h1',
        toStatus: 'PAID',
        actorType: 'PAYMENT_PROVIDER',
        occurredAt: '2026-12-21T00:00:01.100Z',
      },
    ],
    payments: [
      {
        id: 'p1',
        provider: 'mock',
        amount: '1000',
        currency: 'VND',
        status: 'SUCCEEDED',
        paidAt: '2026-12-21T00:00:01Z',
      },
    ],
    dispenseCommands: [
      {
        id: 'c1',
        machineId: 'm1',
        slotId: 's1',
        commandType: 'CUSTOMER',
        commandToken: 'cmd1',
        expiresAt: '2026-12-21T00:00:17.100Z',
        status: 'ACKNOWLEDGED',
        createdAt: '2026-12-21T00:00:02.100Z',
        sentAt: '2026-12-21T00:00:02.200Z',
        acknowledgedAt: '2026-12-21T00:00:02.300Z',
        result: null,
      },
    ],
    auditLogs: [],
  };
}
describe('Timeline truy vết từ dữ liệu thực', () => {
  it('ghép đúng mốc thanh toán, sẵn sàng, gửi lệnh, ACK và MQTT theo thời gian', () => {
    const data = trace();
    const network: TraceNetwork = {
      history: [
        {
          id: 'loss',
          source: 'SYSTEM',
          toConnectionStatus: 'OFFLINE',
          occurredAt: '2026-12-21T00:00:03Z',
        },
      ],
      events: [],
    };
    const rows = buildOrderTimeline(data, network);
    expect(rows.map((r) => r.id)).toEqual([
      'created',
      'pay-p1',
      'order-h1',
      'ready',
      'cmd-c1',
      'sent-c1',
      'ack-c1',
      'mqtt-loss',
    ]);
    expect(rows.find((r) => r.id === 'ack-c1')?.at).toBe('2026-12-21T00:00:02.300Z');
  });
  it('giờ ESP lệch không làm kết quả xuất hiện trước lúc backend nhận', () => {
    const data = trace();
    data.dispenseCommands[0]!.result = {
      commandId: 'c1',
      success: true,
      executedAt: '2020-01-01T00:00:00Z',
      receivedAt: '2026-12-21T00:00:05Z',
    };
    const result = buildOrderTimeline(data).find((r) => r.id === 'result-c1');
    expect(result?.at).toBe('2026-12-21T00:00:05Z');
    expect(result?.deviceAt).toBe('2020-01-01T00:00:00Z');
  });
  it('chỉ lấy MQTT trong khoảng phục vụ, không lẫn mạng thay đổi sau khi đơn kết thúc', () => {
    const data = trace();
    data.statusHistory.push({
      id: 'end',
      toStatus: 'DISPENSED',
      actorType: 'DEVICE',
      occurredAt: '2026-12-21T00:00:05Z',
    });
    const network: TraceNetwork = {
      history: [
        {
          id: 'before',
          source: 'SYSTEM',
          toConnectionStatus: 'OFFLINE',
          occurredAt: '2026-12-20T23:59:00Z',
        },
        {
          id: 'during',
          source: 'HEARTBEAT',
          toConnectionStatus: 'ONLINE',
          occurredAt: '2026-12-21T00:00:04Z',
        },
        {
          id: 'later',
          source: 'SYSTEM',
          toConnectionStatus: 'OFFLINE',
          occurredAt: '2026-12-21T00:00:06Z',
        },
      ],
      events: [],
    };
    expect(
      buildOrderTimeline(data, network)
        .filter((r) => r.source === 'mqtt' && r.id.startsWith('mqtt'))
        .map((r) => r.id),
    ).toEqual(['mqtt-during']);
    expect(traceNetworkWindow(data).to).toBe('2026-12-21T00:00:05Z');
  });
  it('mốc thiếu được bỏ trống, không bịa ACK hoặc kết quả từ trạng thái hiện tại', () => {
    const data = trace();
    data.order.readyConfirmedAt = null;
    data.dispenseCommands[0]!.acknowledgedAt = null;
    data.dispenseCommands[0]!.status = 'UNKNOWN';
    const rows = buildOrderTimeline(data);
    expect(rows.some((r) => r.id === 'ack-c1' || r.id === 'ready' || r.id === 'result-c1')).toBe(
      false,
    );
  });
  it('giữ bằng chứng mất tín hiệu và mốc đổi Wi-Fi dù chưa có hàng lịch sử kết nối', () => {
    const events = [
      {
        id: 'lost',
        eventType: 'CONNECTION_LOST',
        at: '2026-12-21T00:00:03Z',
        payload: {
          evidence: 'HEARTBEAT_TIMEOUT',
          heartbeat_gap_sec: 20,
          threshold_sec: 20,
          last_heartbeat_at: start,
        },
      },
      {
        id: 'backup',
        eventType: 'WIFI_BACKUP_CONNECTED',
        at: '2026-12-21T00:00:04Z',
        payload: { ssid: 'Backup', evidence: 'WIFI_TELEMETRY' },
      },
      {
        id: 'primary',
        eventType: 'WIFI_PRIMARY_RESTORED',
        at: '2026-12-21T00:00:05Z',
        payload: { ssid: 'Primary', evidence: 'WIFI_TELEMETRY' },
      },
    ].map(({ at, ...event }) => ({
      ...event,
      machineId: 'm1',
      deviceEventId: event.id,
      receivedAt: at,
      occurredAt: at,
      payload: { ...event.payload, source: 'SERVER' },
    }));
    const rows = buildOrderTimeline(trace(), { history: [], events });
    expect(rows.find((r) => r.id === 'event-lost')).toMatchObject({
      label: 'ui.traceMqttOffline',
      gap: 20,
      threshold: 20,
      lastHeartbeatAt: start,
      evidence: 'HEARTBEAT_TIMEOUT',
    });
    expect(rows.find((r) => r.id === 'event-backup')).toMatchObject({
      label: 'ui.machineEventWifiBackup',
      ssid: 'Backup',
    });
    expect(rows.find((r) => r.id === 'event-primary')).toMatchObject({
      label: 'ui.machineEventWifiPrimary',
      ssid: 'Primary',
      color: 'green',
    });
  });
});
