import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import { installDomStubs } from '@/test-utils';
import OrdersPage from './OrdersPage';
import { useOrderTrace, useOrderTraceNetwork } from './api';
import type { TraceNetwork } from './order-trace-timeline';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  api: { GET: get },
}));
vi.mock('@/shared/auth', async (original) => ({
  ...(await original<typeof import('@/shared/auth')>()),
  useAuth: () => ({
    user: {
      brandId: null,
      roles: ['PLATFORM_SUPER_ADMIN'],
      permissions: ['order.view', 'audit.read'],
    },
  }),
}));
vi.mock('@/app/guards/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

let order: Record<string, unknown>;
let logs: Record<string, unknown>[];
let network: TraceNetwork;
let clients: QueryClient[] = [];
function mount(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
async function tick() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
}
beforeAll(installDomStubs);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  focusManager.setFocused(true);
  order = {
    id: 'o-1',
    brandId: 'b-1',
    slotRentalId: 'r-1',
    revenueOwner: 'BRAND',
    machineId: 'm-1',
    slotId: 's-1',
    productNameSnapshot: 'Demo perfume',
    amount: '35000',
    currency: 'VND',
    status: 'DISPENSE_REQUESTED',
    paymentReference: 'ORD-DEMO-LIVE',
    expiresAt: '2026-12-20T00:05:00Z',
    paidAt: '2026-12-20T00:00:00Z',
    createdAt: '2026-12-20T00:00:00Z',
    dispensedAt: null,
    needsManualReview: false,
    failureCode: null,
  };
  logs = [];
  network = { history: [], events: [] };
  get.mockImplementation(async (path: string) => {
    let data: unknown;
    if (path === '/orders') data = { items: [order], meta: { total: 1 } };
    else if (path === '/orders/manual-review')
      data = {
        items: order.needsManualReview ? [order] : [],
        meta: { total: order.needsManualReview ? 1 : 0 },
      };
    else if (path === '/orders/{id}') data = order;
    else if (path === '/orders/{id}/history') data = [];
    else if (path === '/orders/{id}/dispense-command')
      data = { commandToken: 'cmd-live', status: 'UNKNOWN', result: null };
    else if (path === '/audit-logs/order-trace/{orderId}')
      data = {
        order,
        statusHistory: [],
        slotRental: { invoiceNumber: 'HD-DEMO-LIVE' },
        payments: [],
        dispenseCommands: [],
        inventoryAdjustments: [],
        auditLogs: logs,
      };
    else if (path === '/machines/{id}/status-history')
      data = {
        items: network.history,
        meta: { page: 1, pageSize: 200, total: network.history.length },
      };
    else if (path === '/machines/{id}/device-events')
      data = {
        items: network.events,
        meta: { page: 1, pageSize: 200, total: network.events.length },
      };
    else throw new Error(`Unexpected GET ${path}`);
    return { data, response: new Response(null, { status: 200 }) };
  });
});
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients = [];
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  get.mockReset();
});

describe('Đơn hàng và truy vết tự cập nhật', () => {
  it('test_FR_ORD_19_live_warning — cảnh báo trong danh sách và chi tiết tự hiện rồi tự gỡ', async () => {
    mount(<OrdersPage />);
    await screen.findByText('ORD-DEMO-LIVE');
    fireEvent.click(screen.getAllByText('Chi tiết')[0]!);
    await screen.findByText('cmd-live');
    expect(screen.queryByText(/Đơn cần kiểm tra thủ công/)).toBeNull();
    order = { ...order, needsManualReview: true };
    await tick();
    await screen.findAllByText('Chưa đủ bằng chứng kết luận — cần kiểm tra');
    expect(document.querySelectorAll('.anticon-warning').length).toBeGreaterThan(0);
    order = { ...order, status: 'REFUNDED', needsManualReview: false };
    await tick();
    await waitFor(() =>
      expect(screen.queryByText('Chưa đủ bằng chứng kết luận — cần kiểm tra')).toBeNull(),
    );
    expect(document.querySelector('.anticon-warning')).toBeNull();
  });

  it('test_FR_AUD_11_live_trace — nhật ký mới hiện khi ngăn truy vết vẫn mở', async () => {
    mount(<OrdersPage />);
    await screen.findByText('ORD-DEMO-LIVE');
    fireEvent.click(screen.getAllByText('Chi tiết')[0]!);
    fireEvent.click((await screen.findByText('Truy vết')).closest('button')!);
    await screen.findByText('HD-DEMO-LIVE');
    order = { ...order, needsManualReview: true };
    logs = [
      {
        id: 'log-1',
        action: 'ord.payment.amount_mismatch',
        actorType: 'PAYMENT_PROVIDER',
        severity: 'HIGH',
        occurredAt: '2026-12-20T00:00:10Z',
      },
    ];
    await tick();
    await screen.findByText('ord.payment.amount_mismatch');
    expect(
      screen.getAllByText('Chưa đủ bằng chứng kết luận — cần kiểm tra').length,
    ).toBeGreaterThan(0);
  });

  it('MQTT mất mạng xuất hiện trong timeline đang mở kèm Last Will và giờ nhận chính xác', async () => {
    mount(<OrdersPage />);
    await screen.findByText('ORD-DEMO-LIVE');
    fireEvent.click(screen.getAllByText('Chi tiết')[0]!);
    fireEvent.click((await screen.findByText('Truy vết')).closest('button')!);
    await screen.findByText('Các mốc đơn hàng và kết nối MQTT');
    network = {
      history: [
        {
          id: 'mqtt-offline',
          source: 'SYSTEM',
          fromConnectionStatus: 'ONLINE',
          toConnectionStatus: 'OFFLINE',
          occurredAt: '2026-12-20T00:00:09.123Z',
        },
      ],
      events: [
        {
          id: 'event-offline',
          machineId: 'm-1',
          deviceEventId: 'will-event',
          eventType: 'CONNECTION_LOST',
          occurredAt: '2026-12-20T00:00:09.123Z',
          receivedAt: '2026-12-20T00:00:09.123Z',
          payload: {
            source: 'SERVER',
            evidence: 'BROKER_WILL',
            heartbeat_gap_sec: 9,
            last_heartbeat_at: '2026-12-20T00:00:00Z',
          },
        },
      ],
    };
    await tick();
    await screen.findByText('MQTT mất tín hiệu');
    expect(screen.getByText('Broker báo ngắt kết nối qua Last Will')).toBeTruthy();
    expect(
      document.querySelector('time[datetime="2026-12-20T00:00:09.123Z"]')?.textContent,
    ).toMatch(/:09\.123$/);
    expect(screen.getAllByText('MQTT mất tín hiệu')).toHaveLength(1);
  });

  it('dừng lấy truy vết khi đóng và khi tab bị ẩn; tiếp tục khi quay lại', async () => {
    function Trace({ id }: { id?: string }) {
      useOrderTrace(id);
      return null;
    }
    const view = mount(<Trace id="o-1" />);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    await tick();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    act(() => focusManager.setFocused(false));
    await tick();
    expect(get).toHaveBeenCalledTimes(2);
    act(() => focusManager.setFocused(true));
    await tick();
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(2));
    view.rerender(
      <QueryClientProvider client={clients[0]!}>
        <Trace />
      </QueryClientProvider>,
    );
    const calls = get.mock.calls.length;
    await tick();
    expect(get).toHaveBeenCalledTimes(calls);
  });

  it('đọc các trang lịch sử MQTT cũ thay vì chỉ lấy trang mới nhất', async () => {
    const original = get.getMockImplementation()!;
    get.mockImplementation(
      async (path: string, options: { params: { query: { page: number; from?: string } } }) => {
        if (path === '/machines/{id}/device-events') {
          const page = options.params.query.page;
          expect(options.params.query.from).toBe(order.createdAt);
          const items = Array.from({ length: page === 1 ? 200 : 1 }, (_, i) => ({
            id: `${page}-${i}`,
          }));
          return {
            data: { items, meta: { page, pageSize: 200, total: 201 } },
            response: new Response(null, { status: 200 }),
          };
        }
        return original(path, options);
      },
    );
    function Probe() {
      const trace = useOrderTrace('o-1');
      const mqtt = useOrderTraceNetwork(trace.data);
      return <span>{mqtt.data ? `loaded-${mqtt.data.events.length}` : 'loading'}</span>;
    }
    mount(<Probe />);
    await screen.findByText('loaded-201');
    expect(get.mock.calls.filter(([path]) => path === '/machines/{id}/device-events')).toHaveLength(
      2,
    );
  });

  it('lỗi tải MQTT vẫn giữ các mốc đơn hàng và báo rõ lịch sử kết nối chưa tải được', async () => {
    const original = get.getMockImplementation()!;
    get.mockImplementation(async (path: string, options: unknown) => {
      if (path.startsWith('/machines/')) throw new Error('network unavailable');
      return original(path, options);
    });
    mount(<OrdersPage />);
    await screen.findByText('ORD-DEMO-LIVE');
    fireEvent.click(screen.getAllByText('Chi tiết')[0]!);
    fireEvent.click((await screen.findByText('Truy vết')).closest('button')!);
    await screen.findByText('Chưa tải được lịch sử MQTT');
    expect(screen.getByText('Tạo đơn hàng')).toBeTruthy();
  });
  it('đơn FORFEITED cũ có mất MQTT được hiện là chưa xác định, nối lại không xóa bằng chứng', async () => {
    order = { ...order, status: 'FORFEITED', failureCode: 'PRESS_TIMEOUT' };
    const original = get.getMockImplementation()!;
    get.mockImplementation(async (path: string, options: unknown) => {
      if (path === '/orders/{id}/dispense-command')
        return {
          data: {
            id: 'c1',
            commandToken: 'cmd-live',
            status: 'REJECTED',
            acknowledgedAt: '2026-12-20T00:00:01Z',
            completedAt: '2026-12-20T00:00:20Z',
            result: null,
          },
          response: new Response(null, { status: 200 }),
        };
      return original(path, options);
    });
    network.history = [
      {
        id: 'loss',
        source: 'SYSTEM',
        toConnectionStatus: 'OFFLINE',
        occurredAt: '2026-12-20T00:00:05Z',
      },
    ];
    mount(<OrdersPage />);
    await screen.findByText('Kết quả chưa xác định — có gián đoạn MQTT');
    expect(screen.queryByText('Hết thời gian bấm nút, đã đối chiếu MQTT')).toBeNull();
    network.history.push({
      id: 'restored',
      source: 'HEARTBEAT',
      toConnectionStatus: 'ONLINE',
      occurredAt: '2026-12-20T00:00:19Z',
    });
    await tick();
    expect(screen.getByText('Kết quả chưa xác định — có gián đoạn MQTT')).toBeTruthy();
  });
});
