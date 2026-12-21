import { describe, expect, it } from 'vitest';
import type { OrderTrace } from './api';
import { diagnoseOrder, needsOrderDiagnosis } from './order-diagnosis';
import type { TraceNetwork } from './order-trace-timeline';

function trace(): Pick<OrderTrace, 'order' | 'statusHistory' | 'dispenseCommands'> {
  return {
    order: {
      id: 'o',
      machineId: 'm',
      slotId: 's',
      brandId: 'b',
      slotRentalId: 'r',
      revenueOwner: 'BRAND',
      amount: '1000',
      currency: 'VND',
      paymentReference: 'REF',
      createdAt: '2026-12-21T00:00:00Z',
      expiresAt: '2026-12-21T00:05:00Z',
      paidAt: '2026-12-21T00:00:01Z',
      status: 'FORFEITED',
      failureCode: 'PRESS_TIMEOUT',
    },
    statusHistory: [
      { id: 'end', toStatus: 'FORFEITED', actorType: 'DEVICE', occurredAt: '2026-12-21T00:00:20Z' },
    ],
    dispenseCommands: [
      {
        id: 'c',
        commandToken: 'cmd',
        machineId: 'm',
        slotId: 's',
        commandType: 'CUSTOMER',
        status: 'REJECTED',
        createdAt: '2026-12-21T00:00:02Z',
        sentAt: '2026-12-21T00:00:02.100Z',
        acknowledgedAt: '2026-12-21T00:00:03Z',
        completedAt: '2026-12-21T00:00:20Z',
        expiresAt: '2026-12-21T00:00:17Z',
        result: null,
      },
    ],
  };
}
function online(): TraceNetwork {
  return {
    history: [
      {
        id: 'online',
        source: 'HEARTBEAT',
        toConnectionStatus: 'ONLINE',
        occurredAt: '2026-12-20T23:59:50Z',
      },
    ],
    events: [],
  };
}
describe('Kết luận trên web phải đối chiếu MQTT', () => {
  it('không lấy lịch sử đọc trước mốc đóng đơn để khẳng định hết cửa sổ bấm', () => {
    const network = online();
    network.window = { from: '2026-12-21T00:00:00Z' };
    expect(diagnoseOrder(trace(), network).confirmed).toBe(false);
    network.window.to = '2026-12-21T00:00:19Z';
    expect(diagnoseOrder(trace(), network).confirmed).toBe(false);
    network.window.to = '2026-12-21T00:00:20Z';
    expect(diagnoseOrder(trace(), network).confirmed).toBe(true);
  });
  it('không kết luận bỏ lượt khi thiếu dữ liệu MQTT hoặc tải lịch sử thất bại', () => {
    expect(diagnoseOrder(trace()).confirmed).toBe(false);
    expect(diagnoseOrder(trace(), { history: [], events: [] }).network).toBe(
      'ui.orderMqttInsufficient',
    );
    expect(diagnoseOrder(trace(), online(), true)).toMatchObject({
      confirmed: false,
      network: 'ui.orderMqttUnverified',
    });
  });
  it('chỉ xác nhận hết cửa sổ bấm khi có ACK, REJECT và lịch sử kết nối đủ', () => {
    expect(diagnoseOrder(trace(), online())).toMatchObject({
      confirmed: true,
      title: 'ui.orderPressTimeoutConfirmed',
    });
    const data = trace();
    data.dispenseCommands[0]!.acknowledgedAt = null;
    expect(diagnoseOrder(data, online()).confirmed).toBe(false);
  });
  it('nối lại MQTT không xóa bằng chứng gián đoạn trước PRESS_TIMEOUT gửi bù', () => {
    const network = online();
    network.history.push(
      {
        id: 'loss',
        source: 'SYSTEM',
        toConnectionStatus: 'OFFLINE',
        occurredAt: '2026-12-21T00:00:05Z',
      },
      {
        id: 'back',
        source: 'HEARTBEAT',
        toConnectionStatus: 'ONLINE',
        occurredAt: '2026-12-21T00:00:19Z',
      },
    );
    expect(diagnoseOrder(trace(), network)).toMatchObject({
      confirmed: false,
      title: 'ui.orderConnectionOutcomeUnknown',
      network: 'ui.orderMqttInterrupted',
    });
  });
  it('mất mạng về sau không làm sai kết luận của một cửa sổ đã kết thúc', () => {
    const network = online();
    network.history.push({
      id: 'later',
      source: 'SYSTEM',
      toConnectionStatus: 'OFFLINE',
      occurredAt: '2026-12-21T00:00:21Z',
    });
    expect(diagnoseOrder(trace(), network).confirmed).toBe(true);
  });
  it.each([true, false])(
    'RESULT thật là bằng chứng MQTT kể cả khi gửi bù: success=%s',
    (success) => {
      const data = trace();
      data.order.status = 'DISPENSE_REQUESTED';
      data.order.failureCode = null;
      data.dispenseCommands[0]!.result = {
        commandId: 'c',
        success,
        failureCode: success ? null : 'ACTUATOR_FAULT',
        executedAt: '2020-01-01T00:00:00Z',
        receivedAt: '2026-12-21T00:00:22Z',
      };
      const network = online();
      network.history.push({
        id: 'loss',
        source: 'SYSTEM',
        toConnectionStatus: 'OFFLINE',
        occurredAt: '2026-12-21T00:00:05Z',
      });
      expect(diagnoseOrder(data, network)).toMatchObject({
        confirmed: true,
        title: success ? 'ui.orderResultConfirmed' : 'ui.orderDeviceFailureConfirmed',
        network: 'ui.orderMqttInterrupted',
      });
    },
  );
  it('lệnh chưa gửi không bị diễn giải là hỏng phần cứng', () => {
    const data = trace();
    data.order.status = 'FAILED';
    data.order.failureCode = 'QUEUE_TIMEOUT';
    data.dispenseCommands = [];
    expect(diagnoseOrder(data, online(), false, true)).toMatchObject({
      title: 'ui.orderCommandNotSent',
      confirmed: true,
    });
  });
  it('đơn đã hoàn tiền không bị hiện lại cảnh báo cũ chỉ vì còn mã PRESS_TIMEOUT', () => {
    const data = trace();
    data.order.status = 'REFUNDED';
    data.order.needsManualReview = false;
    expect(needsOrderDiagnosis(data.order)).toBe(false);
    expect(diagnoseOrder(data, online()).title).toBe('ui.orderBackendOutcome');
  });
});
