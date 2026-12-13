import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let staff: PlatformStaff;
let inventory: ReturnType<typeof asUser>;
beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  staff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  inventory = asUser(app, (await login(app, staff.email, TEST_PASSWORD)).accessToken);
  // Hợp đồng 0 hết hạn, không gia hạn; hợp đồng 1 hết hạn nhưng chưa quyết định.
  await client.query(
    `UPDATE slot_rentals SET ends_at = now() - interval '1 day',
    non_renewal_requested_at = CASE WHEN id = $1 THEN now() ELSE NULL END,
    non_renewal_requested_by = CASE WHEN id = $1 THEN created_by ELSE NULL END,
    return_method = CASE WHEN id = $1 THEN 'WAREHOUSE_PICKUP'::bottle_return_method ELSE NULL END,
    invoice_number = CASE WHEN id = $1 THEN $3 ELSE $4 END, paid_at = now()
    WHERE id IN ($1, $2)`,
    [fx.rentals[0], fx.rentals[1], `RETURN-${fx.runId}-1`, `RETURN-${fx.runId}-2`],
  );
  // Chai 0 thực tế ở kho; chai 1 vẫn lắp ở slot 2 nên không được chọn cho hợp đồng 0.
  await client.query(`UPDATE machine_slots SET active_bottle_id = NULL WHERE id = $1`, [
    fx.slots[0],
  ]);
  await client.query(`UPDATE bottles SET status = 'IN_STOCK' WHERE id = $1`, [fx.bottles[0]]);
}, 60_000);
afterAll(async () => {
  if (fx) await cleanupIsolationFixture(client, fx);
  await staff?.cleanup();
  await app?.close();
  await client?.end();
});

describe('Hợp đồng còn chai cho kho lập phiếu trả', () => {
  it('Inventory tra được mã hợp đồng và chai, không cần quyền quản lý hợp đồng', async () => {
    const response = await inventory('GET', `/bottle-returns/candidates?q=${fx.machineSerial}`);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.meta.total).toBe(2);
    const ready = body.items.find(
      (item: { slotRentalId: string }) => item.slotRentalId === fx.rentals[0],
    );
    expect(ready).toMatchObject({
      invoiceNumber: `RETURN-${fx.runId}-1`,
      machineSerial: fx.machineSerial,
      slotNumber: 1,
      canCreate: true,
      blockedReason: null,
      bottles: [{ id: fx.bottles[0], location: 'WAREHOUSE', currentEstimatedMl: 48 }],
    });
    expect(ready).not.toHaveProperty('totalAmount');
    expect(ready).not.toHaveProperty('contactInfo');
    const blocked = body.items.find(
      (item: { slotRentalId: string }) => item.slotRentalId === fx.rentals[1],
    );
    expect(blocked).toMatchObject({ canCreate: false, blockedReason: 'NON_RENEWAL_REQUIRED' });
    expect(blocked.bottles).toHaveLength(2); // Tồn chung và chai đang lắp đúng slot.
  });

  it('không cho Brand đọc danh sách phục vụ nội bộ và kiểm tra phân trang', async () => {
    const brand = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
    expect((await brand('GET', '/bottle-returns/candidates')).statusCode).toBe(403);
    expect((await inventory('GET', '/bottle-returns/candidates?pageSize=101')).statusCode).toBe(
      400,
    );
    const response = await inventory(
      'GET',
      `/bottle-returns/candidates?q=RETURN-${fx.runId}-1&pageSize=1`,
    );
    expect(response.json().items).toHaveLength(1);
    expect(response.json().items[0].slotRentalId).toBe(fx.rentals[0]);
    const emptyPage = await inventory(
      'GET',
      `/bottle-returns/candidates?q=${fx.machineSerial}&page=9&pageSize=1`,
    );
    expect(emptyPage.json()).toMatchObject({ items: [], meta: { total: 2 } });
  });

  it('từ chối chai đang lắp ở slot khác kể cả khi gửi ID trực tiếp', async () => {
    const response = await inventory('POST', '/bottle-returns', {
      payload: { slotRentalId: fx.rentals[0], bottles: [{ bottleId: fx.bottles[1] }] },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().details.messageKey).toBe('exp.bottleNotReturnable');
  });

  it('chai chuyển sở hữu không còn gợi ý; lập phiếu xong không gợi ý lại hoặc cho trả trùng', async () => {
    await client.query(`UPDATE bottles SET owner = 'PLATFORM' WHERE id = $1`, [fx.bottles[0]]);
    const response = await inventory('GET', `/bottle-returns/candidates?q=RETURN-${fx.runId}-1`);
    expect(response.json().items).toEqual([]);
    await client.query(`UPDATE bottles SET owner = 'BRAND' WHERE id = $1`, [fx.bottles[0]]);
    const created = await inventory('POST', '/bottle-returns', {
      payload: { slotRentalId: fx.rentals[0], bottles: [{ bottleId: fx.bottles[0] }] },
    });
    expect(created.statusCode).toBe(201);
    const closed = await inventory('GET', `/bottle-returns/candidates?q=RETURN-${fx.runId}-1`);
    expect(closed.json().items).toEqual([]);
    const duplicate = await inventory('POST', '/bottle-returns', {
      payload: { slotRentalId: fx.rentals[0], bottles: [{ bottleId: fx.bottles[0] }] },
    });
    expect(duplicate.statusCode).toBe(409);
  });
});
