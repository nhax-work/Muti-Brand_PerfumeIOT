/**
 * ADR-0070 — nhân sự chỉ thấy máy mình phụ trách (FR-AUTH-12).
 *
 * - AC1: danh sách chỉ trả máy có `operations_staff_id` / `inventory_staff_id` là chính mình.
 * - AC2: mở hay thao tác máy khác trả 403 `FORBIDDEN_SCOPE` (`auth.machineOutOfScope`); bản ghi không có vẫn 404.
 * - AC3: kho chỉ thấy hàng của thương hiệu đang thuê slot trên máy mình phụ trách.
 * - AC4: đổi người phụ trách thì người cũ mất quyền xem, người mới thấy ngay.
 * - AC5: máy chưa có người phụ trách chỉ Super Admin được báo.
 */
import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hash } from 'argon2';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MntService } from '../../apps/api/src/modules/mnt/index.js';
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

const OPS_PERMISSIONS = ['machine.view', 'machine.operate', 'maintenance.handle'];
const INV_PERMISSIONS = ['inventory.manage', 'machine.view'];

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let mnt: MntService;
let ops: PlatformStaff;
let ops2: PlatformStaff;
let inv: PlatformStaff;
let inv2: PlatformStaff;
let asSuper: ReturnType<typeof asUser>;
let asOps: ReturnType<typeof asUser>;
let asOps2: ReturnType<typeof asUser>;
let asInv: ReturnType<typeof asUser>;
let asInv2: ReturnType<typeof asUser>;
/** Máy thứ hai cùng điểm đặt, không ai phụ trách. */
const otherMachine = randomUUID();
/** Thương hiệu C chưa có hóa đơn chiếm dụng nào (ADR-0070 mục 4, sửa 21/12/2026). */
const unownedBrand = randomUUID();
const unownedBrandAdmin = randomUUID();
const unownedProduct = randomUUID();
const otherSlot = randomUUID();
let asBrandC: ReturnType<typeof asUser>;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  ops = await seedPlatformStaff(client, fx, 'OPERATIONS_STAFF', OPS_PERMISSIONS);
  ops2 = await seedPlatformStaff(client, fx, 'OPERATIONS_STAFF', OPS_PERMISSIONS);
  inv = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', INV_PERMISSIONS);
  inv2 = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', INV_PERMISSIONS);
  await client.query(
    `INSERT INTO machines (id, location_id, serial_number, display_name, status, operating_mode,
                           simulator_enabled, periodic_maintenance_interval_days,
                           next_periodic_maintenance_at)
     VALUES ($1, $2, $3, $4, 'ONLINE', 'NORMAL', true, 30, now() + interval '400 days')`,
    [otherMachine, fx.locationId, `M2-${fx.runId}`, `Máy khác ${fx.runId}`],
  );
  await client.query(
    `INSERT INTO machine_slots (id, machine_id, slot_number, calibrated_dosage_ml,
                                low_stock_threshold_ml, estimated_remaining_ml,
                                estimated_remaining_sprays, status)
     VALUES ($1, $2, 1, 0.1200, 5.0000, 48.0000, 400, 'AVAILABLE')`,
    [otherSlot, otherMachine],
  );
  await client.query(`INSERT INTO brands (id, code, name, status) VALUES ($1, $2, $3, 'ACTIVE')`, [
    unownedBrand,
    `BC_${fx.runId}`,
    `Thương hiệu C ${fx.runId}`,
  ]);
  const brandCEmail = `brand.c.${fx.runId}@test.local`;
  const passwordHash = await hash(TEST_PASSWORD);
  await client.query(
    `INSERT INTO users (id, brand_id, email, password_hash, full_name, status)
     VALUES ($1, $2, $3, $4, 'Quan tri thuong hieu C', 'ACTIVE')`,
    [unownedBrandAdmin, unownedBrand, brandCEmail, passwordHash],
  );
  await client.query(
    `INSERT INTO user_roles (id, user_id, role_id, scope_type)
     SELECT $1, $2, ur.role_id, 'BRAND'
       FROM user_roles ur
       JOIN users u ON u.id = ur.user_id
      WHERE u.email = $3
      LIMIT 1`,
    [randomUUID(), unownedBrandAdmin, fx.brandAdminAEmail],
  );
  await client.query(
    `INSERT INTO fragrance_products (id, brand_id, sku, name, default_price, currency,
                                     full_bottle_retail_price, full_bottle_volume_ml, status)
     VALUES ($1, $2, $3, $4, '35000.0000', 'VND', '2400000.0000', 50.0000, 'ACTIVE')`,
    [unownedProduct, unownedBrand, `SKUC-${fx.runId}`, `Sản phẩm C ${fx.runId}`],
  );
  app = await createTestApp();
  mnt = app.get(MntService);
  const as = async (email: string) =>
    asUser(app, (await login(app, email, TEST_PASSWORD)).accessToken);
  asSuper = await as(fx.superAdminEmail);
  asOps = await as(ops.email);
  asOps2 = await as(ops2.email);
  asInv = await as(inv.email);
  asInv2 = await as(inv2.email);
  asBrandC = await as(brandCEmail);
}, 60_000);

afterAll(async () => {
  await app?.close();
  if (fx) {
    const tickets = `SELECT id FROM maintenance_tickets WHERE machine_id = $1`;
    await client.query(
      `DELETE FROM notifications
        WHERE reference_id IN (SELECT id::text FROM maintenance_tickets WHERE machine_id = $1)`,
      [otherMachine],
    );
    await client.query(`DELETE FROM maintenance_activities WHERE ticket_id IN (${tickets})`, [
      otherMachine,
    ]);
    await client.query(`DELETE FROM maintenance_tickets WHERE machine_id = $1`, [otherMachine]);
    await client.query(`DELETE FROM machine_status_histories WHERE machine_id = $1`, [
      otherMachine,
    ]);
    await client.query(`DELETE FROM notifications WHERE brand_id = $1`, [unownedBrand]);
    await client.query(`DELETE FROM slot_rentals WHERE brand_id = $1`, [unownedBrand]);
    await client.query(`DELETE FROM brand_shipment_declarations WHERE brand_id = $1`, [
      unownedBrand,
    ]);
    await client.query(`DELETE FROM empty_bottle_issues WHERE brand_id = $1`, [unownedBrand]);
    await client.query(`DELETE FROM fragrance_products WHERE id = $1`, [unownedProduct]);
    await client.query(`DELETE FROM refresh_sessions WHERE user_id = $1`, [unownedBrandAdmin]);
    await client.query(`DELETE FROM user_roles WHERE user_id = $1`, [unownedBrandAdmin]);
    await client.query(`DELETE FROM users WHERE id = $1`, [unownedBrandAdmin]);
    // `brands` được bỏ lại như `cleanupIsolationFixture`: `audit_logs` chỉ cho thêm mới (FR-AUD-09) nên giữ khóa ngoại.
    await client.query(`DELETE FROM machine_slots WHERE id = $1`, [otherSlot]);
    await client.query(`DELETE FROM machines WHERE id = $1`, [otherMachine]);
    await cleanupIsolationFixture(client, fx);
    for (const staff of [ops, ops2, inv, inv2]) await staff?.cleanup();
  }
  await client?.end();
});

beforeEach(async () => {
  await client.query(`UPDATE users SET status = 'ACTIVE' WHERE id = $1`, [inv.userId]);
  await client.query(`DELETE FROM slot_rentals WHERE brand_id = $1`, [unownedBrand]);
  await client.query(
    `UPDATE machines SET operations_staff_id = $2, inventory_staff_id = $3 WHERE id = $1`,
    [fx.machineId, ops.userId, inv.userId],
  );
  await client.query(
    `UPDATE machines SET operations_staff_id = NULL, inventory_staff_id = NULL WHERE id = $1`,
    [otherMachine],
  );
});

type Page = { items: { id: string }[] };
const machineIds = async (as: ReturnType<typeof asUser>) => {
  const res = await as('GET', '/machines?page=1&pageSize=100');
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Page>().items.map((m) => m.id);
};
const bottleIds = async (as: ReturnType<typeof asUser>) => {
  const res = await as('GET', '/bottles?page=1&pageSize=100');
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Page>().items.map((b) => b.id);
};

describe('Giới hạn nhân sự theo máy phụ trách (FR-AUTH-12, ADR-0070)', () => {
  it('test_FR_AUTH_12_list_only_owned_machines — danh sách máy chỉ có máy mình phụ trách', async () => {
    const own = await machineIds(asOps);
    expect(own).toContain(fx.machineId);
    expect(own).not.toContain(otherMachine);
    expect(await machineIds(asInv)).toContain(fx.machineId);
    // Chưa được giao máy nào thì danh sách rỗng, không lỗi.
    expect(await machineIds(asOps2)).toEqual([]);
    // Super Admin không bị giới hạn.
    expect(await machineIds(asSuper)).toEqual(expect.arrayContaining([fx.machineId, otherMachine]));
  });

  it('test_FR_AUTH_12_other_machine_forbidden — mở hay thao tác máy khác trả FORBIDDEN_SCOPE', async () => {
    expect((await asOps('GET', `/machines/${fx.machineId}`)).statusCode).toBe(200);
    const other = await asOps('GET', `/machines/${otherMachine}`);
    expect(other.statusCode).toBe(403);
    expect(other.json()).toMatchObject({
      code: 'FORBIDDEN_SCOPE',
      details: { messageKey: 'auth.machineOutOfScope' },
    });
    const create = await asOps('POST', '/maintenance-tickets', {
      payload: { machineId: otherMachine, category: 'PUMP', severity: 'HIGH', priority: 'HIGH' },
    });
    expect(create.statusCode).toBe(403);
    expect(create.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
    // Bản ghi không tồn tại vẫn 404 như trước, không lộ là "ngoài phạm vi".
    expect((await asOps('GET', `/machines/${randomUUID()}`)).statusCode).toBe(404);
    expect((await asSuper('GET', `/machines/${otherMachine}`)).statusCode).toBe(200);
  });

  it('test_FR_AUTH_12_reassign_moves_access — đổi người phụ trách thì người cũ mất quyền, người mới thấy ngay', async () => {
    await client.query(`UPDATE machines SET operations_staff_id = $1 WHERE id = $2`, [
      ops2.userId,
      fx.machineId,
    ]);
    expect((await asOps('GET', `/machines/${fx.machineId}`)).statusCode).toBe(403);
    expect((await asOps2('GET', `/machines/${fx.machineId}`)).statusCode).toBe(200);
    expect(await machineIds(asOps)).not.toContain(fx.machineId);
  });

  it('test_FR_AUTH_12_inventory_sees_only_stock_for_own_machines — kho chỉ thấy hàng của thương hiệu thuê slot trên máy mình', async () => {
    const own = await bottleIds(asInv);
    expect(own).toEqual(expect.arrayContaining([...fx.bottles]));
    // Nhân viên kho chưa có máy thì không thấy chai nào.
    expect(await bottleIds(asInv2)).toEqual([]);
    const bottle = await asInv2('GET', `/bottles/${fx.bottles[0]}/history`);
    expect(bottle.statusCode).toBe(403);
    expect(bottle.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });

    await client.query(`UPDATE machines SET inventory_staff_id = $1 WHERE id = $2`, [
      inv2.userId,
      fx.machineId,
    ]);
    expect(await bottleIds(asInv2)).toEqual(expect.arrayContaining([...fx.bottles]));
    expect(await bottleIds(asInv)).toEqual([]);
  });

  it('test_FR_AUTH_12_unowned_machine_notifies_only_super_admin — máy chưa có người phụ trách chỉ báo Super Admin', async () => {
    await client.query(
      `UPDATE machines SET next_periodic_maintenance_at = now() + interval '1 day' WHERE id = $1`,
      [otherMachine],
    );
    await mnt.runPeriodicMaintenance();
    const { rows } = await client.query<{ recipient_user_id: string }>(
      `SELECT n.recipient_user_id FROM notifications n
         JOIN maintenance_tickets t ON t.id::text = n.reference_id
        WHERE t.machine_id = $1 AND n.type = 'PERIODIC_MAINTENANCE_REMINDER'`,
      [otherMachine],
    );
    const recipients = rows.map((r) => r.recipient_user_id);
    expect(recipients).toContain(fx.superAdminId);
    for (const staff of [ops, ops2, inv, inv2]) expect(recipients).not.toContain(staff.userId);
    // Nhân viên vận hành cũng không thấy phiếu của máy đó.
    const list = await asOps('GET', '/maintenance-tickets?page=1&pageSize=100');
    expect(list.statusCode, list.body).toBe(200);
    expect(
      list.json<{ items: { machineId: string }[] }>().items.map((t) => t.machineId),
    ).not.toContain(otherMachine);
  });

  it('test_FR_AUTH_12_unowned_brand_empty_issue_visible_to_all_inventory — thương hiệu chưa có hóa đơn xin chai rỗng thì mọi kho đều thấy, được báo và thao tác được', async () => {
    const createRes = await asBrandC('POST', '/empty-bottle-issues', {
      payload: { quantity: 2, shippingAddress: '123 Lê Lợi, Q1' },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const issueId = createRes.json<{ id: string }>().id;

    for (const actor of [asInv, asInv2]) {
      const list = await actor('GET', '/empty-bottle-issues?page=1&pageSize=100');
      expect(list.statusCode, list.body).toBe(200);
      expect(list.json<Page>().items.map((i) => i.id)).toContain(issueId);
    }

    const prep = await asInv2('POST', `/empty-bottle-issues/${issueId}/prepare-box-seal`);
    expect(prep.statusCode, prep.body).toBe(200);

    const { rows } = await client.query<{ recipient_user_id: string }>(
      `SELECT recipient_user_id FROM notifications
        WHERE reference_id = $1 AND type = 'EMPTY_BOTTLE_REQUESTED'`,
      [issueId],
    );
    const recipients = rows.map((r) => r.recipient_user_id);
    expect(recipients).toEqual(expect.arrayContaining([inv.userId, inv2.userId]));
  });

  it('test_FR_AUTH_12_unowned_brand_shipment_visible_to_all_inventory — thương hiệu chưa có hóa đơn gửi hàng thì mọi kho đều thấy, được báo và từ chối được', async () => {
    const createRes = await asBrandC('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: unownedProduct,
        declaredQuantity: 2,
        declaredBottleVolumeMl: 200,
        expiryDate: '2030-06-30',
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const declId = createRes.json<{ id: string }>().id;

    for (const actor of [asInv, asInv2]) {
      const list = await actor('GET', '/shipment-declarations?page=1&pageSize=100');
      expect(list.statusCode, list.body).toBe(200);
      expect(list.json<Page>().items.map((d) => d.id)).toContain(declId);
    }

    const { rows } = await client.query<{ recipient_user_id: string }>(
      `SELECT recipient_user_id FROM notifications
        WHERE reference_id = $1 AND type = 'SHIPMENT_DECLARED'`,
      [declId],
    );
    const recipients = rows.map((r) => r.recipient_user_id);
    expect(recipients).toEqual(expect.arrayContaining([inv.userId, inv2.userId]));

    const rejectRes = await asInv2('POST', `/shipment-declarations/${declId}/reject`, {
      payload: { reason: 'Kiểm tra quyền xử lý hàng chưa có người phụ trách' },
    });
    expect(rejectRes.statusCode, rejectRes.body).toBe(200);
  });

  it('test_FR_AUTH_12_brand_on_unowned_machine_is_shared — thương hiệu chỉ thuê trên máy chưa có người phụ trách kho thì mọi kho đều thấy', async () => {
    await client.query(
      `INSERT INTO slot_rentals (id, slot_id, brand_id, fragrance_product_id, product_assigned_at,
                                 status, starts_at, ends_at, price_per_spray, currency,
                                 fixed_fee, revenue_share_percent, created_by)
       VALUES ($1, $2, $3, $4, now(), 'ACTIVE', now() - interval '1 day', now() + interval '90 days',
               '35000.0000', 'VND', 1000000.0000, 0, $5)`,
      [randomUUID(), otherSlot, unownedBrand, unownedProduct, fx.superAdminId],
    );
    const createRes = await asBrandC('POST', '/empty-bottle-issues', {
      payload: { quantity: 1, shippingAddress: '456 Hai Bà Trưng, Q3' },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const issueId = createRes.json<{ id: string }>().id;

    for (const actor of [asInv, asInv2]) {
      const list = await actor('GET', '/empty-bottle-issues?page=1&pageSize=100');
      expect(list.statusCode, list.body).toBe(200);
      expect(list.json<Page>().items.map((i) => i.id)).toContain(issueId);
    }
  });

  it('test_FR_AUTH_12_disabled_owner_makes_stock_shared — người phụ trách kho bị DISABLED thì hàng chuyển sang mọi kho ACTIVE', async () => {
    await client.query(`UPDATE users SET status = 'DISABLED' WHERE id = $1`, [inv.userId]);
    expect(await bottleIds(asInv2)).toEqual(expect.arrayContaining([...fx.bottles]));
  });

  it('test_FR_AUTH_12_owned_brand_stays_private — thương hiệu đã có người phụ trách kho thì kho khác bị chặn 403', async () => {
    const createRes = await asBrandC('POST', '/empty-bottle-issues', {
      payload: { quantity: 1, shippingAddress: '789 Nguyễn Trãi, Q5' },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const issueId = createRes.json<{ id: string }>().id;

    // Gán thương hiệu C vào máy của inv2 bằng cách đặt inv2 phụ trách otherMachine.
    await client.query(`UPDATE machines SET inventory_staff_id = $2 WHERE id = $1`, [
      otherMachine,
      inv2.userId,
    ]);
    await client.query(
      `INSERT INTO slot_rentals (id, slot_id, brand_id, fragrance_product_id, product_assigned_at,
                                 status, starts_at, ends_at, price_per_spray, currency,
                                 fixed_fee, revenue_share_percent, created_by)
       VALUES ($1, $2, $3, $4, now(), 'ACTIVE', now() - interval '1 day', now() + interval '90 days',
               '35000.0000', 'VND', 1000000.0000, 0, $5)`,
      [randomUUID(), otherSlot, unownedBrand, unownedProduct, fx.superAdminId],
    );

    const invList = await asInv('GET', '/empty-bottle-issues?page=1&pageSize=100');
    expect(invList.statusCode, invList.body).toBe(200);
    expect(invList.json<Page>().items.map((i) => i.id)).not.toContain(issueId);

    const invPrep = await asInv('POST', `/empty-bottle-issues/${issueId}/prepare-box-seal`);
    expect(invPrep.statusCode).toBe(403);
    expect(invPrep.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
  });

  it('test_FR_AUTH_12_operations_staff_gets_no_shared_stock — Operations Staff không có vai trò kho không thấy hàng chưa có người phụ trách', async () => {
    const createRes = await asBrandC('POST', '/empty-bottle-issues', {
      payload: { quantity: 1, shippingAddress: '101 Pasteur, Q1' },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const issueId = createRes.json<{ id: string }>().id;

    const opsList = await asOps('GET', '/empty-bottle-issues?page=1&pageSize=100');
    expect(opsList.statusCode, opsList.body).toBe(200);
    expect(opsList.json<Page>().items.map((i) => i.id)).not.toContain(issueId);
  });
});
