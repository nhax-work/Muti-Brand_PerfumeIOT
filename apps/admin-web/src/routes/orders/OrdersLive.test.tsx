import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n';
import { installDomStubs } from '@/test-utils';
import OrdersPage from './OrdersPage';
import { useOrder, useOrderDispenseCommand, useOrderTrace, useOrderTraceNetwork } from './api';
import { OrderStatus, TraceDiagnosticAlert } from './OrderDiagnostic';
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
function mockCommand(command: Record<string, unknown>) {
  const original = get.getMockImplementation()!;
  get.mockImplementation(async (path: string, options: unknown) => {
    if (path === '/orders/{id}/dispense-command')
      return { data: command, response: new Response(null, { status: 200 }) };
    const result = await original(path, options);
    if (path === '/audit-logs/order-trace/{orderId}')
      return { ...result, data: { ...result.data, dispenseCommands: [command] } };
    return result;
  });
}
function DiagnosticProbe() {
  const trace = useOrderTrace('o-1');
  return trace.data ? (
    <>
      <OrderStatus order={trace.data.order} />
      <TraceDiagnosticAlert trace={trace.data} />
    </>
  ) : null;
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
  it('lỗi phân quyền không được diễn giải thành chưa có lệnh', async () => {
    const original = get.getMockImplementation()!;
    get.mockImplementation((path: string, options: unknown) =>
      path === '/orders/{id}/dispense-command'
        ? Promise.resolve({
            error: { code: 'FORBIDDEN_SCOPE', message: 'Ngoài phạm vi' },
            response: new Response(null, { status: 403 }),
          })
        : original(path, options),
    );
    function Probe() {
      const data = useOrderDispenseCommand('o-1');
      return (
        <span>
          {data.data === null ? 'no-command' : data.error ? 'request-error' : 'loading-command'}
        </span>
      );
    }
    mount(<Probe />);
    await screen.findByText('request-error');
    expect(screen.queryByText('no-command')).toBeNull();
  });
  it('QUEUE_TIMEOUT chưa có lệnh không nhấp nháy trong lúc chờ phản hồi 404 mỗi giây', async () => {
    order = { ...order, status: 'FAILED', failureCode: 'QUEUE_TIMEOUT', needsManualReview: true };
    network.history = [
      {
        id: 'loss',
        source: 'SYSTEM',
        toConnectionStatus: 'OFFLINE',
        occurredAt: '2026-12-20T00:00:10Z',
      },
    ];
    const missing = () => ({
      error: { code: 'NOT_FOUND', message: 'Đơn này chưa có lệnh xịt' },
      response: new Response(null, { status: 404 }),
    });
    const original = get.getMockImplementation()!;
    let delay = false;
    let fail = false;
    const release: (() => void)[] = [];
    get.mockImplementation((path: string, options: unknown) => {
      if (path !== '/orders/{id}/dispense-command') return original(path, options);
      if (fail) return Promise.reject(new Error('temporary refresh failure'));
      if (delay) return new Promise((resolve) => release.push(() => resolve(missing())));
      return Promise.resolve(missing());
    });
    mount(<DiagnosticProbe />);
    await waitFor(() =>
      expect(screen.getAllByText('Chưa có lệnh xịt được gửi tới ESP')).toHaveLength(2),
    );
    for (let poll = 0; poll < 3; poll++) {
      delay = true;
      try {
        await tick();
        await waitFor(() => expect(release.length).toBeGreaterThan(0));
        expect(screen.getAllByText('Chưa có lệnh xịt được gửi tới ESP')).toHaveLength(2);
        expect(screen.queryByText('Kết quả chưa xác định — có gián đoạn MQTT')).toBeNull();
      } finally {
        delay = false;
        await act(async () => release.splice(0).forEach((done) => done()));
      }
    }
    fail = true;
    await tick();
    await waitFor(() =>
      expect(clients[0]!.getQueryState(['orders', 'o-1', 'dispense-command'])?.error).toBeTruthy(),
    );
    expect(screen.getAllByText('Chưa có lệnh xịt được gửi tới ESP')).toHaveLength(2);
    expect(
      screen.getByTitle('Chưa làm mới được dữ liệu. Đang hiển thị bằng chứng đã nhận gần nhất.'),
    ).toBeTruthy();
  });
  it('đã nhận chưa có lệnh vẫn cập nhật lệnh và RESULT mới trong lần tải tiếp theo', async () => {
    const original = get.getMockImplementation()!;
    let command: Record<string, unknown> | null = null;
    get.mockImplementation((path: string, options: unknown) =>
      path === '/orders/{id}/dispense-command'
        ? Promise.resolve(
            command
              ? { data: command, response: new Response(null, { status: 200 }) }
              : {
                  error: { code: 'NOT_FOUND', message: 'Đơn này chưa có lệnh xịt' },
                  response: new Response(null, { status: 404 }),
                },
          )
        : original(path, options),
    );
    function Probe() {
      const data = useOrderDispenseCommand('o-1');
      return (
        <span>
          {data.data === null
            ? 'no-command'
            : data.data
              ? `${data.data.status}-${data.data.result?.success ?? 'no-result'}`
              : 'loading-command'}
        </span>
      );
    }
    mount(<Probe />);
    await screen.findByText('no-command');
    command = { id: 'c1', commandToken: 'cmd-live', status: 'ACKNOWLEDGED', result: null };
    await tick();
    await screen.findByText('ACKNOWLEDGED-no-result');
    command = {
      ...command,
      status: 'SUCCEEDED',
      result: { commandId: 'c1', success: true, receivedAt: '2026-12-20T00:00:22Z' },
    };
    await tick();
    await screen.findByText('SUCCEEDED-true');
  });
  it('lỗi tải lại MQTT không xóa bằng chứng mất mạng đã nhận và làm đổi nhãn qua lại', async () => {
    order = { ...order, needsManualReview: true };
    mockCommand({
      id: 'c1',
      commandToken: 'cmd-live',
      status: 'UNKNOWN',
      sentAt: '2026-12-20T00:00:01Z',
      result: null,
    });
    network.history = [
      {
        id: 'loss',
        source: 'SYSTEM',
        toConnectionStatus: 'OFFLINE',
        occurredAt: '2026-12-20T00:00:05Z',
      },
    ];
    const original = get.getMockImplementation()!;
    let fail = false;
    get.mockImplementation((path: string, options: unknown) => {
      if (fail && path.startsWith('/machines/'))
        return Promise.reject(new Error('temporary refresh failure'));
      return original(path, options);
    });
    mount(<DiagnosticProbe />);
    await waitFor(() =>
      expect(screen.getAllByText('Kết quả chưa xác định — có gián đoạn MQTT')).toHaveLength(2),
    );
    fail = true;
    await tick();
    await waitFor(() =>
      expect(
        clients[0]!
          .getQueryCache()
          .findAll({ predicate: (q) => q.queryKey[2] === 'trace-network' })
          .some((q) => q.state.error),
      ).toBe(true),
    );
    expect(screen.getAllByText('Kết quả chưa xác định — có gián đoạn MQTT')).toHaveLength(2);
    expect(screen.getAllByText('MQTT: có bằng chứng gián đoạn trong lúc xử lý lệnh.')).toHaveLength(
      2,
    );
    expect(screen.queryByText('Chưa đủ bằng chứng kết luận — cần kiểm tra')).toBeNull();
    fail = false;
    await tick();
    expect(screen.getAllByText('Kết quả chưa xác định — có gián đoạn MQTT')).toHaveLength(2);
    fail = true;
    mockCommand({
      id: 'c1',
      commandToken: 'cmd-live',
      status: 'SUCCEEDED',
      result: { commandId: 'c1', success: true, receivedAt: '2026-12-20T00:00:22Z' },
    });
    await tick();
    await waitFor(() =>
      expect(screen.getAllByText('ESP xác nhận xịt thành công qua MQTT')).toHaveLength(2),
    );
  });
  it('danh sách và truy vết dùng chung mốc kết thúc dù phản hồi lịch sử đang chậm hơn', async () => {
    order = { ...order, status: 'FORFEITED', failureCode: 'PRESS_TIMEOUT' };
    mockCommand({
      id: 'c1',
      commandToken: 'cmd-live',
      status: 'REJECTED',
      acknowledgedAt: '2026-12-20T00:00:01Z',
      completedAt: '2026-12-20T00:00:20Z',
      result: null,
    });
    network.history = [
      {
        id: 'online',
        source: 'HEARTBEAT',
        toConnectionStatus: 'ONLINE',
        occurredAt: '2026-12-19T23:59:59Z',
      },
    ];
    const original = get.getMockImplementation()!;
    get.mockImplementation(async (path: string, options: unknown) => {
      const result = await original(path, options);
      return path === '/audit-logs/order-trace/{orderId}'
        ? {
            ...result,
            data: {
              ...result.data,
              statusHistory: [
                {
                  id: 'end',
                  toStatus: 'FORFEITED',
                  actorType: 'DEVICE',
                  occurredAt: '2026-12-20T00:00:20Z',
                },
              ],
            },
          }
        : result;
    });
    function Trace() {
      const trace = useOrderTrace('o-1');
      return trace.data ? <TraceDiagnosticAlert trace={trace.data} /> : null;
    }
    function Probe() {
      const data = useOrder('o-1');
      const [showTrace, setShowTrace] = useState(false);
      return (
        <>
          {data.data && <OrderStatus order={data.data} />}
          <button onClick={() => setShowTrace(true)}>Open trace</button>
          {showTrace && <Trace />}
        </>
      );
    }
    mount(<Probe />);
    await waitFor(() =>
      expect(
        clients[0]!
          .getQueryCache()
          .findAll({ predicate: (q) => q.queryKey[2] === 'trace-network' })
          .some((q) => q.state.data),
      ).toBe(true),
    );
    fireEvent.click(screen.getByText('Open trace'));
    await waitFor(() =>
      expect(
        clients[0]!.getQueryState<{ statusHistory: unknown[] }>(['orders', 'o-1', 'trace'])?.data
          ?.statusHistory,
      ).toHaveLength(1),
    );
    await tick();
    await waitFor(() =>
      expect(screen.getAllByText('Hết thời gian bấm nút, đã đối chiếu MQTT')).toHaveLength(2),
    );
    await tick();
    expect(screen.getAllByText('Hết thời gian bấm nút, đã đối chiếu MQTT')).toHaveLength(2);
  });
  it('hết cửa sổ bấm đã đối chiếu xong không nhảy về chưa xác định khi lỗi làm mới MQTT', async () => {
    order = { ...order, status: 'FORFEITED', failureCode: 'PRESS_TIMEOUT' };
    mockCommand({
      id: 'c1',
      commandToken: 'cmd-live',
      status: 'REJECTED',
      acknowledgedAt: '2026-12-20T00:00:01Z',
      completedAt: '2026-12-20T00:00:20Z',
      result: null,
    });
    network.history = [
      {
        id: 'online',
        source: 'HEARTBEAT',
        toConnectionStatus: 'ONLINE',
        occurredAt: '2026-12-19T23:59:59Z',
      },
    ];
    const history = [
      { id: 'end', toStatus: 'FORFEITED', actorType: 'DEVICE', occurredAt: '2026-12-20T00:00:20Z' },
    ];
    const original = get.getMockImplementation()!;
    let fail = false;
    get.mockImplementation(async (path: string, options: unknown) => {
      if (fail && path.startsWith('/machines/')) throw new Error('temporary refresh failure');
      if (path === '/orders/{id}/history')
        return { data: history, response: new Response(null, { status: 200 }) };
      const result = await original(path, options);
      return path === '/audit-logs/order-trace/{orderId}'
        ? { ...result, data: { ...result.data, statusHistory: history } }
        : result;
    });
    mount(<DiagnosticProbe />);
    await waitFor(() =>
      expect(screen.getAllByText('Hết thời gian bấm nút, đã đối chiếu MQTT')).toHaveLength(2),
    );
    fail = true;
    await tick();
    await waitFor(() =>
      expect(
        clients[0]!
          .getQueryCache()
          .findAll({ predicate: (q) => q.queryKey[2] === 'trace-network' })
          .some((q) => q.state.error),
      ).toBe(true),
    );
    expect(screen.getAllByText('Hết thời gian bấm nút, đã đối chiếu MQTT')).toHaveLength(2);
    expect(screen.queryByText('Chưa đủ bằng chứng kết luận — cần kiểm tra')).toBeNull();
  });
  it('404 khi tải lại không được biến lệnh đã gửi thành chưa từng gửi', async () => {
    order = { ...order, needsManualReview: true };
    mockCommand({
      id: 'c1',
      commandToken: 'cmd-live',
      status: 'UNKNOWN',
      sentAt: '2026-12-20T00:00:01Z',
      result: null,
    });
    mount(<DiagnosticProbe />);
    await waitFor(() =>
      expect(screen.getAllByText('Chưa đủ bằng chứng kết luận — cần kiểm tra')).toHaveLength(2),
    );
    const original = get.getMockImplementation()!;
    get.mockImplementation((path: string, options: unknown) =>
      path === '/orders/{id}/dispense-command'
        ? Promise.resolve({
            error: { code: 'NOT_FOUND', message: 'temporary missing response' },
            response: new Response(null, { status: 404 }),
          })
        : original(path, options),
    );
    await tick();
    await waitFor(() =>
      expect(clients[0]!.getQueryState(['orders', 'o-1', 'dispense-command'])?.error).toBeTruthy(),
    );
    expect(screen.queryByText('Chưa có lệnh xịt được gửi tới ESP')).toBeNull();
    expect(screen.getAllByText('Chưa đủ bằng chứng kết luận — cần kiểm tra')).toHaveLength(2);
  });
  it('chuyển sang đơn kết thúc không làm lịch sử MQTT biến mất lúc chờ tải lại', async () => {
    network.history = [
      {
        id: 'loss',
        source: 'SYSTEM',
        toConnectionStatus: 'OFFLINE',
        occurredAt: '2026-12-20T00:00:03Z',
      },
    ];
    const original = get.getMockImplementation()!;
    let ended = false;
    const release: (() => void)[] = [];
    get.mockImplementation(async (path: string, options: unknown) => {
      if (ended && path.startsWith('/machines/'))
        return new Promise((resolve) => release.push(() => resolve(original(path, options))));
      const result = await original(path, options);
      if (ended && path === '/audit-logs/order-trace/{orderId}')
        return {
          ...result,
          data: {
            ...result.data,
            statusHistory: [
              {
                id: 'end',
                toStatus: 'DISPENSED',
                actorType: 'DEVICE',
                occurredAt: '2026-12-20T00:00:05Z',
              },
            ],
          },
        };
      return result;
    });
    function Probe() {
      const trace = useOrderTrace('o-1');
      const mqtt = useOrderTraceNetwork(trace.data);
      return <span>{mqtt.data ? `history-${mqtt.data.history.length}` : 'loading-mqtt'}</span>;
    }
    mount(<Probe />);
    await screen.findByText('history-1');
    ended = true;
    try {
      await tick();
      await waitFor(() =>
        expect(
          clients[0]!.getQueryState<{ statusHistory: unknown[] }>(['orders', 'o-1', 'trace'])?.data
            ?.statusHistory,
        ).toHaveLength(1),
      );
      expect(screen.queryByText('history-1')).toBeTruthy();
    } finally {
      ended = false;
      await act(async () => release.forEach((done) => done()));
    }
  });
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
