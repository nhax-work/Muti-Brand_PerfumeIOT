/**
 * Tổng quan theo thương hiệu trên PostgreSQL thật (FR-RPT-16, ADR-0062 mục 6).
 *
 * Fixture: một máy, A thuê slot 1, 2 (ACTIVE) và slot 5 (LIQUIDATED), B thuê slot 3, 4. Mỗi slot 1-4 có
 * hai đơn BRAND (20 và 5 ngày trước); slot 5 có một đơn BRAND 40 ngày trước và một đơn PLATFORM sau
 * thanh lý. Đơn PLATFORM không được tính vào thương hiệu nào (FR-REV-06).
 */

import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  TEST_PASSWORD,
  type IsolationFixture,
} from './helpers/seed-isolation.js';

interface OverviewItem {
  brandId: string;
  brandName: string;
  rentedSlotCount: number;
  machines: { machineId: string; displayName: string }[];
  nextExpiry: { slotRentalId: string; invoiceNumber: string; endsAt: string } | null;
  overdueRentalCount: number;
  outstandingGraceFee: string;
  lowStockSlotCount: number;
  orderCount: number;
  revenue: string;
}

interface OverviewSlot {
  slotRentalId: string;
  invoiceNumber: string;
  stage: string;
  machineId: string;
  slotNumber: number;
  productName: string | null;
  paidAt: string | null;
  remainingMl: number | null;
  remainingSprays: number | null;
  lowStock: boolean;
  orderCount: number;
  revenue: string;
  outstandingGraceFee: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let asBrandA: ReturnType<typeof asUser>;
let asSuper: ReturnType<typeof asUser>;

beforeAll(async () => {
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  await raw.query(
    `UPDATE slot_rentals SET paid_at = starts_at, invoice_number = 'HD-RPT16-' || left(id::text, 8)
      WHERE id = ANY($1)`,
    [fx.rentals],
  );
  app = await createTestApp();
  asBrandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  asSuper = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
});

afterAll(async () => {
  await app?.close();
  if (fx) await cleanupIsolationFixture(raw, fx);
  await raw?.end();
});

function query(from?: Date): string {
  return from ? `?from=${encodeURIComponent(from.toISOString())}` : '';
}

async function overview(as: ReturnType<typeof asUser>, from?: Date): Promise<OverviewItem[]> {
  const res = await as('GET', `/reports/brand-overview${query(from)}`);
  expect(res.statusCode).toBe(200);
  return res.json<OverviewItem[]>();
}

async function slotsOf(brandId: string, from?: Date): Promise<OverviewSlot[]> {
  const res = await asSuper('GET', `/reports/brand-overview/${brandId}/slots${query(from)}`);
  expect(res.statusCode).toBe(200);
  return res.json<OverviewSlot[]>();
}

describe('Tổng quan theo thương hiệu (FR-RPT-16, ADR-0062 mục 6)', () => {
  it('test_FR_RPT_16_platform_sees_every_brand_without_liquidated_revenue', async () => {
    const items = await overview(asSuper);
    const a = items.find((i) => i.brandId === fx.brandA);
    const b = items.find((i) => i.brandId === fx.brandB);

    // Slot 5 đã thanh lý: không còn là slot đang thuê, đơn PLATFORM sau thanh lý không tính.
    expect(a).toMatchObject({
      rentedSlotCount: 2,
      machines: [{ machineId: fx.machineId, displayName: fx.machineDisplayName }],
      overdueRentalCount: 0,
      outstandingGraceFee: '0.0000',
      lowStockSlotCount: 0,
      orderCount: 5,
      revenue: '175000.0000',
    });
    expect([fx.rentals[0], fx.rentals[1]]).toContain(a!.nextExpiry!.slotRentalId);
    expect(a!.nextExpiry!.invoiceNumber).toMatch(/^HD-RPT16-/);
    expect(new Date(a!.nextExpiry!.endsAt).getTime()).toBe(fx.rentalEndsAt.getTime());
    expect(b).toMatchObject({ rentedSlotCount: 2, orderCount: 4, revenue: '140000.0000' });
  });

  it('test_FR_RPT_16_period_counts_orders_paid_inside_it', async () => {
    const items = await overview(asSuper, new Date(Date.now() - 10 * DAY_MS));
    // Chỉ còn đơn 5 ngày trước của slot 1, 2; đơn 40 ngày trước của slot 5 nằm ngoài kỳ.
    expect(items.find((i) => i.brandId === fx.brandA)).toMatchObject({
      rentedSlotCount: 2,
      orderCount: 2,
      revenue: '70000.0000',
    });
  });

  it('test_FR_RPT_16_brand_admin_sees_only_own_brand', async () => {
    const items = await overview(asBrandA);
    expect(items.map((i) => i.brandId)).toEqual([fx.brandA]);
    expect(JSON.stringify(items)).not.toContain(fx.brandB);
  });

  it('test_FR_RPT_16_slots_list_held_rentals_and_ended_ones_with_sales', async () => {
    const slots = await slotsOf(fx.brandA);
    expect(slots.map((s) => s.slotRentalId).sort()).toEqual(
      [fx.rentals[0], fx.rentals[1], fx.rentals[4]].sort(),
    );
    const first = slots.find((s) => s.slotRentalId === fx.rentals[0]);
    expect(first).toMatchObject({
      stage: 'ACTIVE',
      machineId: fx.machineId,
      slotNumber: 1,
      remainingMl: 48,
      remainingSprays: 400,
      lowStock: false,
      orderCount: 2,
      revenue: '70000.0000',
      outstandingGraceFee: '0.0000',
    });
    expect(first!.paidAt).not.toBeNull();
    // Hóa đơn đã thanh lý: chai trên slot thuộc nền tảng nên không hiện tồn; chỉ đơn BRAND được tính.
    expect(slots.find((s) => s.slotRentalId === fx.rentals[4])).toMatchObject({
      stage: 'LIQUIDATED',
      remainingMl: null,
      remainingSprays: null,
      lowStock: false,
      orderCount: 1,
      revenue: '35000.0000',
    });

    // Trong 10 ngày gần nhất hóa đơn đã thanh lý không có đơn BRAND nào nên không còn trong danh sách.
    const recent = await slotsOf(fx.brandA, new Date(Date.now() - 10 * DAY_MS));
    expect(recent.map((s) => s.slotRentalId).sort()).toEqual([fx.rentals[0], fx.rentals[1]].sort());
  });

  it('test_FR_RPT_16_slots_scope_and_validation', async () => {
    const other = await asBrandA('GET', `/reports/brand-overview/${fx.brandB}/slots`);
    expect(other.statusCode).toBe(403);
    expect(other.json<{ code: string }>().code).toBe('FORBIDDEN_SCOPE');

    const own = await asBrandA('GET', `/reports/brand-overview/${fx.brandA}/slots`);
    expect(own.statusCode).toBe(200);

    const missing = await asSuper('GET', `/reports/brand-overview/${randomUUID()}/slots`);
    expect(missing.statusCode).toBe(404);

    const badId = await asSuper('GET', '/reports/brand-overview/not-a-uuid/slots');
    expect(badId.statusCode).toBe(400);

    const now = new Date().toISOString();
    const badPeriod = await asSuper(
      'GET',
      `/reports/brand-overview?from=${encodeURIComponent(now)}&to=${encodeURIComponent(now)}`,
    );
    expect(badPeriod.statusCode).toBe(400);
  });

  // Chạy cuối: đổi trạng thái hóa đơn và tồn kho của fixture.
  it('test_FR_RPT_16_overdue_low_stock_and_outstanding_grace_fee', async () => {
    // Hóa đơn slot 2 sang ân hạn, có hai ngày phí: một ngày đã trừ một phần vào kỳ chi trả, một
    // ngày đã miễn. Slot 1 còn dưới ngưỡng sắp hết.
    await raw.query(
      `UPDATE slot_rentals SET status = 'GRACE', grace_ends_at = now() + interval '20 days'
        WHERE id = $1`,
      [fx.rentals[1]],
    );
    await raw.query(`UPDATE machine_slots SET estimated_remaining_ml = 3.0000 WHERE id = $1`, [
      fx.slots[0],
    ]);
    const fee = await raw.query<{ id: string }>(
      `INSERT INTO rental_grace_fees (slot_rental_id, brand_id, period_start, amount)
       VALUES ($1, $2, '2024-01-01T00:00:00Z', 20000) RETURNING id`,
      [fx.rentals[1], fx.brandA],
    );
    await raw.query(
      `INSERT INTO rental_grace_fees (slot_rental_id, brand_id, period_start, amount, waived_at,
                                      waived_reason)
       VALUES ($1, $2, '2024-01-02T00:00:00Z', 20000, now(), 'LIQUIDATED')`,
      [fx.rentals[1], fx.brandA],
    );
    const payout = await raw.query<{ id: string }>(
      `INSERT INTO brand_payouts (brand_id, period_month, status, order_count, amount,
                                  grace_fee_amount, confirmed_at)
       VALUES ($1, '2020-01-01', 'CONFIRMED', 1, 50000, 15000, now()) RETURNING id`,
      [fx.brandA],
    );
    await raw.query(
      `INSERT INTO brand_payout_grace_fees (payout_id, rental_grace_fee_id, brand_id, amount)
       VALUES ($1, $2, $3, 15000)`,
      [payout.rows[0]!.id, fee.rows[0]!.id, fx.brandA],
    );

    const a = (await overview(asSuper)).find((i) => i.brandId === fx.brandA);
    expect(a).toMatchObject({
      rentedSlotCount: 2,
      overdueRentalCount: 1,
      outstandingGraceFee: '5000.0000',
      lowStockSlotCount: 1,
    });
    // Hóa đơn đang ân hạn đã quá hạn, nên hóa đơn sắp hết hạn gần nhất là hóa đơn slot 1.
    expect(a!.nextExpiry!.slotRentalId).toBe(fx.rentals[0]);

    const slots = await slotsOf(fx.brandA);
    expect(slots.find((s) => s.slotRentalId === fx.rentals[0])).toMatchObject({
      remainingMl: 3,
      lowStock: true,
    });
    expect(slots.find((s) => s.slotRentalId === fx.rentals[1])).toMatchObject({
      stage: 'GRACE',
      outstandingGraceFee: '5000.0000',
    });
  });
});
