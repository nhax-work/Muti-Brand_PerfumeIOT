/**
 * Khách xác nhận "Tôi đã sẵn sàng" rồi nút mới sáng (FR-ORD-43, sửa FR-DSP-01; ADR-0062 mục 4): HTTP
 * thật → service → PostgreSQL thật, webhook mock có chữ ký. Gọi thẳng `DspService.armQueuedOrders` —
 * đúng việc `DspJobs.tick()` làm mỗi nhịp — để không cần broker.
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DspService } from '../../apps/api/src/modules/dsp/index.js';
import { SPEC_CONSTRAINTS } from '../../apps/api/src/shared/config/constraints.generated.js';
import { createTestApp } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { kioskFlow, useTestSigningKey } from './helpers/kiosk-flow.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

const READY_SEC = SPEC_CONSTRAINTS.READY_CONFIRM_MAX_SEC;
/** Biên cho đồng hồ CSDL (Docker) lệch đồng hồ tiến trình test. */
const CLOCK_SLACK_SEC = 2;

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let dsp: DspService;
let flow: ReturnType<typeof kioskFlow>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  useTestSigningKey();
  app = await createTestApp();
  dsp = app.get(DspService);
  flow = kioskFlow(app, client, fx);
}, 60_000);

afterEach(async () => {
  // Mỗi test để máy rảnh: lệnh hay đơn dở dang của test trước sẽ làm test sau "chờ lượt".
  await client.query(`DELETE FROM dispense_commands WHERE machine_id = $1`, [fx.machineId]);
  await client.query(
    `UPDATE orders SET status = 'FAILED'
      WHERE machine_id = $1 AND status IN ('CREATED', 'PENDING_PAYMENT', 'PAID', 'DISPENSE_REQUESTED')`,
    [fx.machineId],
  );
});

afterAll(async () => {
  await flow.cleanup();
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});

interface StatusBody {
  status: string;
  readyDeadline: string | null;
  pressDeadline: string | null;
}

async function kioskStatus(orderId: string): Promise<StatusBody> {
  const res = await app.inject({ method: 'GET', url: `/api/v1/kiosk/orders/${orderId}/status` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<StatusBody>();
}

async function readyRow(orderId: string) {
  const res = await client.query<{ paid_at: Date; ready_confirmed_at: Date | null }>(
    `SELECT paid_at, ready_confirmed_at FROM orders WHERE id = $1`,
    [orderId],
  );
  return res.rows[0]!;
}

/** Lùi `paid_at` như khi khách đã đứng trước màn hướng dẫn `seconds` giây. */
async function paidSecondsAgo(orderId: string, seconds: number): Promise<void> {
  await client.query(
    `UPDATE orders SET paid_at = now() - make_interval(secs => $2) WHERE id = $1`,
    [orderId, seconds],
  );
}

describe('ORD — khách xác nhận sẵn sàng trước khi nút sáng (ADR-0062 mục 4)', () => {
  it('test_FR_ORD_43_paid_order_waits_for_ready_tap', async () => {
    const order = await flow.createOrder(0);
    await flow.pay(order);

    // Trả tiền xong: đơn vẫn PAID, kiosk nhận mốc đếm ngược paidAt + READY_CONFIRM_MAX_SEC.
    const waiting = await kioskStatus(order.id);
    expect(waiting.status).toBe('PAID');
    const { paid_at: paidAt } = await readyRow(order.id);
    expect(new Date(waiting.readyDeadline!).getTime()).toBe(paidAt.getTime() + READY_SEC * 1000);

    // Khách chưa chạm thì vòng ghi lệnh bỏ qua đơn — nút chưa sáng.
    await dsp.armQueuedOrders();
    expect(await flow.commandsOf(order.id)).toHaveLength(0);
    expect((await flow.orderRow(order.id))?.status).toBe('PAID');

    // Khách chạm "Tôi đã sẵn sàng": ghi thời điểm, đơn vẫn PAID, hết đếm ngược.
    const confirmed = await flow.ready(order);
    expect(confirmed).toMatchObject({ status: 'PAID', readyDeadline: null });
    const row = await readyRow(order.id);
    expect(row.ready_confirmed_at).not.toBeNull();
    expect(row.ready_confirmed_at!.getTime()).toBeGreaterThanOrEqual(paidAt.getTime());

    // Nhịp điều phối kế tiếp mới tạo lệnh (FR-DSP-01).
    await dsp.armQueuedOrders();
    expect((await flow.commandOf(order.id)).command_type).toBe('CUSTOMER');
    expect((await flow.orderRow(order.id))?.status).toBe('DISPENSE_REQUESTED');
  });

  it('test_FR_ORD_43_arms_without_tap_after_ready_window', async () => {
    const order = await flow.createOrder(1);
    await flow.pay(order);

    // Chưa tới mốc: chưa tạo lệnh.
    await paidSecondsAgo(order.id, READY_SEC - CLOCK_SLACK_SEC);
    await dsp.armQueuedOrders();
    expect(await flow.commandsOf(order.id)).toHaveLength(0);

    // Quá mốc: kiosk thôi đếm ngược, kể cả khi máy còn bận và đơn chưa có lệnh.
    await paidSecondsAgo(order.id, READY_SEC + CLOCK_SLACK_SEC);
    expect(await kioskStatus(order.id)).toMatchObject({ status: 'PAID', readyDeadline: null });

    // Quá READY_CONFIRM_MAX_SEC mà khách không chạm: máy chủ tự đi tiếp, không ghi ready_confirmed_at.
    await paidSecondsAgo(order.id, READY_SEC + CLOCK_SLACK_SEC);
    await dsp.armQueuedOrders();
    expect(await flow.commandsOf(order.id)).toHaveLength(1);
    expect((await flow.orderRow(order.id))?.status).toBe('DISPENSE_REQUESTED');
    expect((await readyRow(order.id)).ready_confirmed_at).toBeNull();

    // Khách chạm muộn, sau khi lệnh đã có: 200, trả trạng thái hiện tại, không đổi gì.
    const late = await flow.ready(order);
    expect(late).toMatchObject({ status: 'DISPENSE_REQUESTED', readyDeadline: null });
    expect((await readyRow(order.id)).ready_confirmed_at).toBeNull();
    expect(await flow.commandsOf(order.id)).toHaveLength(1);
  });

  it('test_FR_ORD_43_ready_before_payment_and_repeat_change_nothing', async () => {
    const order = await flow.createOrder(2);

    // Chưa trả tiền: không ghi gì, đơn vẫn chờ thanh toán.
    expect(await flow.ready(order)).toMatchObject({
      status: 'PENDING_PAYMENT',
      readyDeadline: null,
    });
    expect((await readyRow(order.id)).ready_confirmed_at).toBeNull();

    // Trả tiền, chạm hai lần: giữ thời điểm của lần đầu.
    await flow.pay(order);
    await flow.ready(order);
    const first = (await readyRow(order.id)).ready_confirmed_at;
    expect(first).not.toBeNull();
    expect(await flow.ready(order)).toMatchObject({ status: 'PAID', readyDeadline: null });
    expect((await readyRow(order.id)).ready_confirmed_at).toEqual(first);
  });

  it('test_FR_ORD_43_ready_from_other_machine_not_found', async () => {
    const order = await flow.createOrder(3);
    await flow.pay(order);

    const wrongMachine = await app.inject({
      method: 'POST',
      url: `/api/v1/kiosk/orders/${order.id}/ready`,
      payload: { machineSerial: `SS-NOT-THIS-${randomUUID().slice(0, 8)}` },
    });
    expect(wrongMachine.statusCode).toBe(404);
    expect(wrongMachine.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect((await readyRow(order.id)).ready_confirmed_at).toBeNull();

    const missing = await app.inject({
      method: 'POST',
      url: `/api/v1/kiosk/orders/${randomUUID()}/ready`,
      payload: { machineSerial: fx.machineSerial },
    });
    expect(missing.statusCode).toBe(404);

    const noSerial = await app.inject({
      method: 'POST',
      url: `/api/v1/kiosk/orders/${order.id}/ready`,
      payload: {},
    });
    expect(noSerial.statusCode).toBe(400);
  });

  it('test_FR_ORD_43_ready_tap_cannot_precede_payment_in_db', async () => {
    // chk_order_ready_after_paid: CSDL tự chặn thời điểm sẵn sàng trước lúc trả tiền.
    const order = await flow.createOrder(4);
    await expect(
      client.query(`UPDATE orders SET ready_confirmed_at = now() WHERE id = $1`, [order.id]),
    ).rejects.toMatchObject({ constraint: 'chk_order_ready_after_paid' });
    await flow.pay(order);
    await expect(
      client.query(
        `UPDATE orders SET ready_confirmed_at = paid_at - interval '1 second' WHERE id = $1`,
        [order.id],
      ),
    ).rejects.toMatchObject({ constraint: 'chk_order_ready_after_paid' });
  });
});
