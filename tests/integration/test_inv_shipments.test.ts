/**
 * INV trên PostgreSQL thật: khai báo gửi hàng, tiếp nhận, lô tự tạo (FR-INV-22 ÷ 28) và giấy tờ chính
 * hãng của lô (FR-INV-33, 34) — theo openapi.yaml và ADR-0017.
 *
 * Đi qua HTTP thật (AccessGuard → phạm vi thương hiệu → service → CSDL), vì phần lớn lỗi cần chứng
 * minh nằm ở phân quyền, cô lập dữ liệu và transaction — mock queries thì không thấy được.
 */

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { imageEvidence, uploadShipmentEvidence } from './helpers/shipment-evidence.js';
import {
  cleanupIsolationFixture,
  seedIsolationFixture,
  seedPlatformStaff,
  TEST_PASSWORD,
  type IsolationFixture,
  type PlatformStaff,
} from './helpers/seed-isolation.js';

/** Dung tích chai của sản phẩm trong file này. */
const BOTTLE_ML = 500;
/** Hạn in trên chai thương hiệu khai, và thời điểm hết hạn tương ứng của lô (ADR-0048). */
const EXPIRY_DATE = '2030-06-30';
const EXPIRES_AT = '2030-06-30T16:59:59.999Z';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let inventoryStaff: PlatformStaff;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;
let superAdmin: ReturnType<typeof asUser>;
let staff: ReturnType<typeof asUser>;
let staffToken: string;

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', [
    'inventory.manage',
    'inventory.adjust',
  ]);
  app = await createTestApp();
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
  superAdmin = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  staffToken = (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken;
  staff = asUser(app, staffToken);
  // ADR-0038 mục 4: dung tích chai khai báo lấy theo sản phẩm — sản phẩm của fixture là chai 50 ml,
  // file này dùng chai 500 ml để khai vài chai vẫn đủ SHIPMENT_MIN_TOTAL_VOLUME_ML.
  await client.query(
    `UPDATE fragrance_products SET full_bottle_volume_ml = $2 WHERE id = ANY($1::uuid[])`,
    [fx.products, BOTTLE_ML],
  );
}, 60_000);

afterAll(async () => {
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await app.close();
  await client.end();
});

interface Declaration {
  id: string;
  brandId: string;
  status: string;
  declaredBottleVolumeMl: number;
  receivedQuantity: number | null;
  receivedBottleVolumeMl: number | null;
  discrepancyNotes: string | null;
  receivedBy: string | null;
  receivedAt: string | null;
  resultingBatchId: string | null;
  productName: string;
  expiryDate: string | null;
}

interface Batch {
  id: string;
  brandId: string;
  fragranceProductId: string;
  sourceDeclarationId: string | null;
  quantityReceived: number;
  declaredVolumeMl: number | null;
  receivedVolumeMl: number;
  consumedVolumeMl: number;
  authenticityStatus: string;
  authenticityRejectionReason: string | null;
  authenticityVerifiedAt: string | null;
  expiresAt: string | null;
}

/** Brand A khai báo sản phẩm thứ `product` của fixture (0, 1: của A). */
async function declare(quantity = 10, product = 0): Promise<Declaration> {
  const res = await brandA('POST', '/shipment-declarations', {
    payload: {
      fragranceProductId: fx.products[product],
      declaredQuantity: quantity,
      declaredBottleVolumeMl: BOTTLE_ML,
      expectedShipDate: '2029-11-01',
      expiryDate: EXPIRY_DATE,
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Declaration>();
}

async function sealsOf(id: string, count: number): Promise<string[]> {
  const { rows } = await client.query<{ seal_codes: string[] | null }>(
    'SELECT seal_codes FROM brand_shipment_declarations WHERE id = $1',
    [id],
  );
  return (rows[0]?.seal_codes ?? []).slice(0, count);
}

let batchSeq = 0;
async function receive(
  id: string,
  receivedQuantity: number,
  discrepancyNotes?: string,
  receivedBottleVolumeMl: number | null = BOTTLE_ML,
) {
  const { rows } = await client.query<{ declared_quantity: number; seal_codes: string[] | null }>(
    'SELECT declared_quantity, seal_codes FROM brand_shipment_declarations WHERE id = $1',
    [id],
  );
  if (discrepancyNotes && rows[0]?.declared_quantity !== receivedQuantity) {
    const uploaded = await uploadShipmentEvidence(app, staffToken, id, await imageEvidence());
    expect(uploaded.statusCode, uploaded.body).toBe(200);
  }
  const sealCodes = (rows[0]?.seal_codes ?? []).slice(0, receivedQuantity);
  batchSeq += 1;
  return staff('POST', `/shipment-declarations/${id}/receive`, {
    payload: {
      receivedQuantity,
      batchNumber: `LOT-${fx.runId}-R${batchSeq}`,
      ...(receivedQuantity > 0 && sealCodes.length > 0 ? { receivedSealCodes: sealCodes } : {}),
      ...(receivedBottleVolumeMl !== null ? { receivedBottleVolumeMl } : {}),
      ...(discrepancyNotes ? { discrepancyNotes } : {}),
    },
  });
}

async function receivedBatch(): Promise<Batch> {
  const declaration = await declare(6);
  const res = await receive(declaration.id, 6);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ batch: Batch }>().batch;
}

describe('Khai báo gửi hàng (FR-INV-22, 23, 27, 28)', () => {
  it('cho phép khai báo tổng dung tích dưới 500 ml và chặn dung tích chai vượt quá 500 ml (ADR-0061)', async () => {
    const smallLot = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[0],
        declaredQuantity: 1,
        declaredBottleVolumeMl: 200,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(smallLot.statusCode, smallLot.body).toBe(201);
    expect(smallLot.json()).toMatchObject({ declaredQuantity: 1, declaredBottleVolumeMl: 200 });

    const overMax = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[0],
        declaredQuantity: 1,
        declaredBottleVolumeMl: 501,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(overMax.statusCode, overMax.body).toBe(400);
    expect(overMax.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('cho phép khai báo dung tích chai nền tảng bất kỳ trong (0, 500] ml (ADR-0061)', async () => {
    const declaration = await declare(3);
    expect(declaration.declaredBottleVolumeMl).toBe(BOTTLE_ML);

    const other = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[0],
        declaredQuantity: 3,
        declaredBottleVolumeMl: 250,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(other.statusCode, other.body).toBe(201);
    expect(other.json()).toMatchObject({ declaredQuantity: 3, declaredBottleVolumeMl: 250 });
  });

  it('khai báo được ngay cả khi sản phẩm chưa có fullBottleVolumeMl miễn có declaredBottleVolumeMl (ADR-0061)', async () => {
    await client.query(`UPDATE fragrance_products SET full_bottle_volume_ml = NULL WHERE id = $1`, [
      fx.products[1],
    ]);
    try {
      const res = await brandA('POST', '/shipment-declarations', {
        payload: {
          fragranceProductId: fx.products[1],
          declaredQuantity: 3,
          declaredBottleVolumeMl: 300,
          expiryDate: EXPIRY_DATE,
        },
      });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json()).toMatchObject({ declaredQuantity: 3, declaredBottleVolumeMl: 300 });
    } finally {
      await client.query(`UPDATE fragrance_products SET full_bottle_volume_ml = $2 WHERE id = $1`, [
        fx.products[1],
        BOTTLE_ML,
      ]);
    }
  });

  it('test_FR_INV_22_expiry_declared_by_brand — hạn bắt buộc, sau hôm nay, sau ngày gửi, có thật trên lịch', async () => {
    const declareWith = (extra: { expiryDate?: string; expectedShipDate?: string }) =>
      brandA('POST', '/shipment-declarations', {
        payload: {
          fragranceProductId: fx.products[0],
          declaredQuantity: 3,
          declaredBottleVolumeMl: BOTTLE_ML,
          ...extra,
        },
      });
    const ok = await declareWith({ expiryDate: EXPIRY_DATE });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ expiryDate: EXPIRY_DATE });

    for (const extra of [
      {},
      { expiryDate: '2020-01-01' },
      { expiryDate: '2030-02-31' },
      { expiryDate: EXPIRY_DATE, expectedShipDate: EXPIRY_DATE },
    ]) {
      const res = await declareWith(extra);
      expect(res.statusCode, JSON.stringify(extra)).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('test_FR_INV_22_declare_shipment — Brand Admin khai báo, bản ghi DECLARED gắn đúng thương hiệu', async () => {
    const declaration = await declare(12);
    expect(declaration).toMatchObject({
      brandId: fx.brandA,
      status: 'DECLARED',
      receivedQuantity: null,
      resultingBatchId: null,
    });
    const audit = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = 'inv.shipment.declared' AND target_id = $1`,
      [declaration.id],
    );
    expect(audit.rowCount).toBe(1);
  });

  it('test_FR_INV_22_reject_other_brand_product — sản phẩm của thương hiệu khác trả PRODUCT_NOT_OWNED', async () => {
    const res = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[2],
        declaredQuantity: 5,
        declaredBottleVolumeMl: 500,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'PRODUCT_NOT_OWNED' });
  });

  it('test_FR_INV_22_reject_non_positive_quantity — số lượng 0 bị từ chối, CSDL cũng chặn', async () => {
    const res = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[0],
        declaredQuantity: 0,
        declaredBottleVolumeMl: 500,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      client.query(
        `INSERT INTO brand_shipment_declarations (brand_id, fragrance_product_id, declared_quantity,
                                                  declared_bottle_volume_ml, declared_by)
         SELECT $1, $2, 0, 50, id FROM users WHERE email = $3`,
        [fx.brandA, fx.products[0], fx.brandAdminAEmail],
      ),
    ).rejects.toThrow(/chk_declared_quantity_positive/);
  });

  it('test_FR_INV_22_product_brand_fk — CSDL chặn khai báo sản phẩm khác thương hiệu (ADR-0017)', async () => {
    await expect(
      client.query(
        `INSERT INTO brand_shipment_declarations (brand_id, fragrance_product_id, declared_quantity,
                                                  declared_bottle_volume_ml, declared_by)
         SELECT $1, $2, 3, 50, id FROM users WHERE email = $3`,
        [fx.brandA, fx.products[2], fx.brandAdminAEmail],
      ),
    ).rejects.toThrow(/fk_shipment_product_same_brand/);
  });

  it('tài khoản nền tảng không khai báo thay thương hiệu', async () => {
    const res = await superAdmin('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[0],
        declaredQuantity: 1,
        declaredBottleVolumeMl: 500,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
  });

  it('test_FR_INV_23_declaration_status_set — trạng thái ngoài tập bị CSDL từ chối', async () => {
    const declaration = await declare(2);
    await expect(
      client.query(`UPDATE brand_shipment_declarations SET status = 'LOST' WHERE id = $1`, [
        declaration.id,
      ]),
    ).rejects.toThrow(/shipment_declaration_status/);
  });

  it('test_FR_INV_27_list_own_shipments — Brand A thấy khai báo của mình, Brand B không thấy của A', async () => {
    const declaration = await declare(3);
    const mine = (await brandA('GET', '/shipment-declarations?pageSize=200')).json<{
      items: Declaration[];
    }>().items;
    expect(mine.some((d) => d.id === declaration.id)).toBe(true);
    expect(mine.every((d) => d.brandId === fx.brandA)).toBe(true);

    const other = (await brandB('GET', '/shipment-declarations?pageSize=200')).json<{
      items: Declaration[];
    }>().items;
    expect(other.some((d) => d.brandId === fx.brandA)).toBe(false);
  });

  it('test_FR_INV_28_notify_new_shipment — Inventory Staff nhận thông báo khi có khai báo mới', async () => {
    const declaration = await declare(4);
    const res = await client.query(
      `SELECT channel, status FROM notifications
        WHERE recipient_user_id = $1 AND type = 'SHIPMENT_DECLARED' AND reference_id = $2`,
      [inventoryStaff.userId, declaration.id],
    );
    expect(res.rows).toEqual([{ channel: 'IN_APP', status: 'SENT' }]);
  });
});

describe('Tiếp nhận và đối chiếu (FR-INV-24, 25, 26)', () => {
  it('test_FR_INV_24_reconcile_shipment — nhận đủ thì RECEIVED, ghi người và thời điểm nhận', async () => {
    const declaration = await declare(8);
    const res = await receive(declaration.id, 8);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ declaration: Declaration }>().declaration).toMatchObject({
      status: 'RECEIVED',
      receivedQuantity: 8,
      receivedBy: inventoryStaff.userId,
      discrepancyNotes: null,
    });
    expect(res.json<{ declaration: Declaration }>().declaration.receivedAt).not.toBeNull();

    const again = await receive(declaration.id, 8);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'SHIPMENT_ALREADY_PROCESSED' });
  });

  it('test_FR_INV_24_forbid_non_inventory_staff — Brand Admin không tiếp nhận được', async () => {
    const declaration = await declare(2);
    const res = await brandA('POST', `/shipment-declarations/${declaration.id}/receive`, {
      payload: { receivedQuantity: 2, batchNumber: `LOT-${fx.runId}-X` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
  });

  it('test_FR_INV_24_concurrent_receive — hai lần tiếp nhận cùng lúc chỉ tạo đúng một lô', async () => {
    const declaration = await declare(5);
    const results = await Promise.all([receive(declaration.id, 5), receive(declaration.id, 5)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const batches = await client.query(
      `SELECT id FROM inventory_batches WHERE source_declaration_id = $1`,
      [declaration.id],
    );
    expect(batches.rowCount).toBe(1);
  });

  it('test_FR_INV_25_shipment_discrepancy — lệch số mà thiếu ghi chú bị từ chối, trạng thái giữ nguyên', async () => {
    const declaration = await declare(10);
    const missing = await receive(declaration.id, 9);
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    const row = await client.query(`SELECT status FROM brand_shipment_declarations WHERE id = $1`, [
      declaration.id,
    ]);
    expect(row.rows[0]).toEqual({ status: 'DECLARED' });

    const res = await receive(declaration.id, 9, 'Vỡ 1 chai khi vận chuyển');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ declaration: Declaration; batch: Batch }>()).toMatchObject({
      declaration: { status: 'DISCREPANCY', discrepancyNotes: 'Vỡ 1 chai khi vận chuyển' },
      batch: { quantityReceived: 9 },
    });

    // Brand Admin của thương hiệu khai báo được báo lệch số lượng kèm ghi chú của kho.
    const notices = await client.query<{ email: string; content: string }>(
      `SELECT u.email, n.content FROM notifications n JOIN users u ON u.id = n.recipient_user_id
        WHERE n.type = 'SHIPMENT_DISCREPANCY' AND n.reference_id = $1`,
      [declaration.id],
    );
    expect(notices.rows.map((r) => r.email)).toEqual([fx.brandAdminAEmail]);
    expect(notices.rows[0]!.content).toContain('Vỡ 1 chai khi vận chuyển');
  });

  it('test_FR_INV_25_receive_zero_creates_no_batch — nhận 0 chai: DISCREPANCY, batch null, không tạo lô', async () => {
    const declaration = await declare(4);
    const res = await receive(declaration.id, 0, 'Không nhận được kiện hàng');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ declaration: { status: 'DISCREPANCY' }, batch: null });
    const batches = await client.query(
      `SELECT 1 FROM inventory_batches WHERE source_declaration_id = $1`,
      [declaration.id],
    );
    expect(batches.rowCount).toBe(0);
  });

  it('test_FR_INV_26_auto_create_batch_on_receive — lô lấy thương hiệu, sản phẩm từ khai báo và trỏ ngược về nó', async () => {
    const declaration = await declare(7, 1);
    const res = await receive(declaration.id, 7);
    const { batch, declaration: after } = res.json<{ batch: Batch; declaration: Declaration }>();
    expect(batch).toMatchObject({
      brandId: fx.brandA,
      fragranceProductId: fx.products[1],
      sourceDeclarationId: declaration.id,
      quantityReceived: 7,
      authenticityStatus: 'NOT_SUBMITTED',
    });
    expect(after.resultingBatchId).toBe(batch.id);
  });

  it('test_FR_INV_26_expiry_from_declaration — lô và chai mang hạn thương hiệu khai, kho gửi hạn khác bị bỏ qua', async () => {
    const declaration = await declare(3);
    batchSeq += 1;
    const res = await staff('POST', `/shipment-declarations/${declaration.id}/receive`, {
      payload: {
        receivedQuantity: 3,
        receivedBottleVolumeMl: BOTTLE_ML,
        receivedSealCodes: await sealsOf(declaration.id, 3),
        batchNumber: `LOT-${fx.runId}-R${batchSeq}`,
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const { batch } = res.json<{ batch: Batch }>();
    expect(batch.expiresAt).toBe(EXPIRES_AT);
    const bottles = await client.query<{ expires_at: Date }>(
      `SELECT expires_at FROM bottles WHERE batch_id = $1`,
      [batch.id],
    );
    expect(bottles.rows.map((b) => b.expires_at.toISOString())).toEqual([
      EXPIRES_AT,
      EXPIRES_AT,
      EXPIRES_AT,
    ]);
  });

  it('test_FR_INV_26_duplicate_batch_number_rolls_back — trùng số lô thì cả lần tiếp nhận bị hủy', async () => {
    const first = await declare(3);
    batchSeq += 1;
    const batchNumber = `LOT-${fx.runId}-DUP`;
    const ok = await staff('POST', `/shipment-declarations/${first.id}/receive`, {
      payload: {
        receivedQuantity: 3,
        receivedBottleVolumeMl: BOTTLE_ML,
        receivedSealCodes: await sealsOf(first.id, 3),
        batchNumber,
      },
    });
    expect(ok.statusCode, ok.body).toBe(200);

    const second = await declare(3);
    const dup = await staff('POST', `/shipment-declarations/${second.id}/receive`, {
      payload: {
        receivedQuantity: 3,
        receivedBottleVolumeMl: BOTTLE_ML,
        receivedSealCodes: await sealsOf(second.id, 3),
        batchNumber,
      },
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    const row = await client.query(`SELECT status FROM brand_shipment_declarations WHERE id = $1`, [
      second.id,
    ]);
    expect(row.rows[0]).toEqual({ status: 'DECLARED' });
  });
});

describe('Tự tạo chai khi tiếp nhận (FR-INV-26 AC4, AC5 — ADR-0025)', () => {
  async function skuOf(product: number): Promise<string> {
    const { rows } = await client.query<{ sku: string }>(
      `SELECT sku FROM fragrance_products WHERE id = $1`,
      [fx.products[product]],
    );
    return rows[0]!.sku;
  }

  async function bottlesOfBatch(batchId: string) {
    const { rows } = await client.query<{
      identifier: string;
      status: string;
      owner: string;
      brand_id: string;
      fragrance_product_id: string;
      initial_volume_ml: string;
      current_estimated_ml: string;
      expires_at: Date | null;
    }>(
      `SELECT identifier, status, owner, brand_id, fragrance_product_id, initial_volume_ml,
              current_estimated_ml, expires_at
         FROM bottles WHERE batch_id = $1 ORDER BY identifier`,
      [batchId],
    );
    return rows;
  }

  it('test_FR_INV_26_auto_create_bottles_on_receive — đủ N chai IN_STOCK, mã theo SKU và số lô, dung tích thực nhận', async () => {
    const declaration = await declare(4, 1);
    const batchNumber = `LOT-${fx.runId}-AUTO`;
    const res = await staff('POST', `/shipment-declarations/${declaration.id}/receive`, {
      payload: {
        receivedQuantity: 4,
        receivedBottleVolumeMl: BOTTLE_ML,
        receivedSealCodes: await sealsOf(declaration.id, 4),
        batchNumber,
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const { batch } = res.json<{ batch: Batch }>();

    const sku = await skuOf(1);
    const bottles = await bottlesOfBatch(batch.id);
    expect(bottles.map((b) => b.identifier)).toEqual(
      ['001', '002', '003', '004'].map((n) => `${sku}-${batchNumber}-${n}`),
    );
    for (const b of bottles) {
      expect(b).toMatchObject({
        status: 'IN_STOCK',
        owner: 'BRAND',
        brand_id: fx.brandA,
        fragrance_product_id: fx.products[1],
      });
      // Kho nhận đúng chai 500 ml như khai báo (ADR-0038 mục 4.2).
      expect(Number(b.initial_volume_ml)).toBe(500);
      expect(Number(b.current_estimated_ml)).toBe(500);
      expect(b.expires_at?.toISOString()).toBe(EXPIRES_AT);
    }

    // Chai tạo ra xuất hiện ngay trong kho của thương hiệu — đúng thứ phiếu nạp sẽ chọn.
    const list = await brandA('GET', `/bottles?batchId=${batch.id}&status=IN_STOCK`);
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json<{ meta: { total: number } }>().meta.total).toBe(4);
  });

  it('test_FR_INV_26_discrepancy_creates_received_count — lệch số thì tạo theo số thực nhận, không theo số khai báo', async () => {
    const declaration = await declare(5);
    const res = await receive(declaration.id, 3, 'Vỡ 2 chai khi vận chuyển');
    expect(res.statusCode, res.body).toBe(200);
    const { batch } = res.json<{ batch: Batch }>();
    expect(await bottlesOfBatch(batch.id)).toHaveLength(3);
  });

  it('test_FR_INV_26_receive_zero_creates_no_bottle — nhận 0 chai thì không có lô nên không có chai', async () => {
    const declaration = await declare(2);
    const before = await client.query(
      `SELECT count(*)::int AS n FROM bottles WHERE brand_id = $1`,
      [fx.brandA],
    );
    const res = await receive(declaration.id, 0, 'Không nhận được kiện');
    expect(res.statusCode, res.body).toBe(200);
    const after = await client.query(`SELECT count(*)::int AS n FROM bottles WHERE brand_id = $1`, [
      fx.brandA,
    ]);
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it('test_FR_INV_26_bottle_identifier_clash_rolls_back — mã sinh ra trùng chai đăng ký tay thì hủy cả lần tiếp nhận', async () => {
    const sku = await skuOf(0);
    const batchNumber = `LOT-${fx.runId}-CLASH`;
    // Chai đăng ký tay (FR-INV-02) vào một lô có sẵn, mang đúng mã mà lần tiếp nhận sau sẽ sinh.
    const existing = await receivedBatch();
    const manual = await staff('POST', '/bottles', {
      payload: {
        batchId: existing.id,
        identifier: `${sku}-${batchNumber}-002`,
        initialVolumeMl: 50,
      },
    });
    expect(manual.statusCode, manual.body).toBe(201);

    const declaration = await declare(3);
    const res = await staff('POST', `/shipment-declarations/${declaration.id}/receive`, {
      payload: {
        receivedQuantity: 3,
        receivedBottleVolumeMl: BOTTLE_ML,
        receivedSealCodes: await sealsOf(declaration.id, 3),
        batchNumber,
      },
    });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { fields: [{ path: 'batchNumber', messageKey: 'inv.batchBottleIdentifierTaken' }] },
    });

    const decl = await client.query(
      `SELECT status FROM brand_shipment_declarations WHERE id = $1`,
      [declaration.id],
    );
    expect(decl.rows[0]).toEqual({ status: 'DECLARED' });
    const batches = await client.query(
      `SELECT count(*)::int AS n FROM inventory_batches WHERE source_declaration_id = $1`,
      [declaration.id],
    );
    expect(batches.rows[0]).toEqual({ n: 0 });
    const bottles = await client.query(
      `SELECT count(*)::int AS n FROM bottles WHERE identifier LIKE $1`,
      [`${sku}-${batchNumber}-%`],
    );
    expect(bottles.rows[0]).toEqual({ n: 1 });
  });

  it('test_FR_INV_26_receive_quantity_limit — vượt SHIPMENT_RECEIVE_MAX_BOTTLES bị từ chối, khai báo giữ nguyên', async () => {
    const declaration = await declare(3);
    const res = await receive(declaration.id, 2001, 'Nhập thử số quá lớn');
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: {
        fields: [{ path: 'receivedQuantity', messageKey: 'inv.receivedQuantityTooLarge' }],
      },
    });
    const decl = await client.query(
      `SELECT status FROM brand_shipment_declarations WHERE id = $1`,
      [declaration.id],
    );
    expect(decl.rows[0]).toEqual({ status: 'DECLARED' });
  });
});

describe('Dung tích thực nhận và chuỗi ml (ADR-0038 mục 4)', () => {
  it('test_FR_INV_24_received_volume_required — nhận chai mà thiếu dung tích thực nhận bị từ chối', async () => {
    const declaration = await declare(4);
    const res = await receive(declaration.id, 4, undefined, null);
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: {
        fields: [{ path: 'receivedBottleVolumeMl', messageKey: 'inv.receivedVolumeRequired' }],
      },
    });
    const row = await client.query(`SELECT status FROM brand_shipment_declarations WHERE id = $1`, [
      declaration.id,
    ]);
    expect(row.rows[0]).toEqual({ status: 'DECLARED' });

    // Nhận 0 chai thì không cần dung tích.
    const zero = await receive(declaration.id, 0, 'Không nhận được kiện', null);
    expect(zero.statusCode, zero.body).toBe(200);
    expect(zero.json<{ declaration: Declaration }>().declaration.receivedBottleVolumeMl).toBeNull();
  });

  it('test_FR_INV_25_volume_discrepancy — đủ số chai nhưng lệch dung tích vẫn là DISCREPANCY', async () => {
    const declaration = await declare(4);
    const missing = await receive(declaration.id, 4, undefined, 450);
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({
      details: {
        fields: [{ path: 'discrepancyNotes', messageKey: 'inv.discrepancyNotesRequired' }],
      },
    });

    const res = await receive(declaration.id, 4, 'Nhãn chai ghi 450 ml', 450);
    expect(res.statusCode, res.body).toBe(200);
    const { declaration: after, batch } = res.json<{ declaration: Declaration; batch: Batch }>();
    expect(after).toMatchObject({
      status: 'DISCREPANCY',
      receivedQuantity: 4,
      declaredBottleVolumeMl: BOTTLE_ML,
      receivedBottleVolumeMl: 450,
    });

    // Chai sinh ra mang dung tích thực nhận, không phải dung tích khai.
    const bottles = await client.query<{ initial: string; current: string }>(
      `SELECT initial_volume_ml AS initial, current_estimated_ml AS current FROM bottles WHERE batch_id = $1`,
      [batch.id],
    );
    expect(bottles.rows.map((b) => [Number(b.initial), Number(b.current)])).toEqual(
      Array(4).fill([450, 450]),
    );

    const notices = await client.query<{ content: string }>(
      `SELECT content FROM notifications WHERE type = 'SHIPMENT_DISCREPANCY' AND reference_id = $1`,
      [declaration.id],
    );
    expect(notices.rows[0]!.content).toContain('500 ml');
    expect(notices.rows[0]!.content).toContain('450 ml');
  });

  it('test_FR_INV_26_batch_volume_chain — lô hiện ml khai, ml nhập kho và ml đã xịt', async () => {
    const declaration = await declare(6);
    const received = await receive(declaration.id, 5, 'Vỡ 1 chai khi vận chuyển');
    const { batch } = received.json<{ batch: Batch }>();
    expect(batch).toMatchObject({
      declaredVolumeMl: 6 * BOTTLE_ML,
      receivedVolumeMl: 5 * BOTTLE_ML,
      consumedVolumeMl: 0,
    });

    // Đã xịt = tổng liều đã trừ khỏi các chai của lô (FR-INV-09).
    await client.query(
      `UPDATE bottles SET current_estimated_ml = initial_volume_ml - 12.5
        WHERE id = (SELECT id FROM bottles WHERE batch_id = $1 ORDER BY identifier LIMIT 1)`,
      [batch.id],
    );
    const list = await brandA('GET', `/inventory-batches?pageSize=200`);
    expect(list.statusCode, list.body).toBe(200);
    const seen = list.json<{ items: Batch[] }>().items.find((b) => b.id === batch.id);
    expect(seen).toMatchObject({ receivedVolumeMl: 2500, consumedVolumeMl: 12.5 });
  });
});

describe('Giấy tờ chính hãng của lô (FR-INV-33, 34)', () => {
  it('tái hiện form chứng nhận xuất xứ với URL có query và lô đã có hạn', async () => {
    const batch = await receivedBatch();
    const res = await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: {
        documentUrl: 'https://translate.google.com/?sl=en&tl=vi&op=translate',
        documentType: 'CERTIFICATE_OF_ORIGIN',
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      authenticityStatus: 'PENDING',
      authenticityDocumentType: 'CERTIFICATE_OF_ORIGIN',
    });
  });
  it('test_FR_INV_33_submit_authenticity_documents — Brand Admin nộp, lô chuyển PENDING và ghi nhật ký', async () => {
    const batch = await receivedBatch();
    const res = await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: { documentUrl: 'https://docs.test/hoa-don.pdf', documentType: 'PURCHASE_INVOICE' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      authenticityStatus: 'PENDING',
      authenticityDocumentUrl: 'https://docs.test/hoa-don.pdf',
    });
    const audit = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = 'inv.batch.authenticity_submitted' AND target_id = $1`,
      [batch.id],
    );
    expect(audit.rowCount).toBe(1);

    // Lô chờ duyệt → báo trong ứng dụng cho người có inventory.verify (Super Admin của fixture);
    // nhân viên kho không có quyền duyệt và Brand Admin không nhận.
    const notices = await client.query<{ recipient_user_id: string; channel: string }>(
      `SELECT recipient_user_id, channel FROM notifications
        WHERE type = 'BATCH_AUTHENTICITY_SUBMITTED' AND reference_id = $1`,
      [batch.id],
    );
    const recipients = notices.rows.map((r) => r.recipient_user_id);
    expect(recipients).toContain(fx.superAdminId);
    expect(recipients).not.toContain(inventoryStaff.userId);
    const brandAdmins = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE brand_id IS NOT NULL AND id = ANY($1::uuid[])`,
      [recipients],
    );
    expect(brandAdmins.rowCount).toBe(0);
    expect(notices.rows.every((r) => r.channel === 'IN_APP')).toBe(true);
  });

  it('test_FR_INV_33_brand_sets_batch_expiry — lô chưa có hạn thì bắt buộc khai; khai lại thì lô và chai đổi theo', async () => {
    // Khai báo tạo trước ADR-0048 chưa có hạn: vẫn tiếp nhận được, lô chưa có hạn.
    const declaration = await declare(2);
    await client.query(`UPDATE brand_shipment_declarations SET expiry_date = NULL WHERE id = $1`, [
      declaration.id,
    ]);
    const received = await receive(declaration.id, 2);
    expect(received.statusCode, received.body).toBe(200);
    const { batch } = received.json<{ batch: Batch }>();
    expect(batch.expiresAt).toBeNull();

    const submit = (expiryDate?: string) =>
      brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
        payload: {
          documentUrl: 'https://docs.test/han.pdf',
          ...(expiryDate ? { expiryDate } : {}),
        },
      });
    const missing = await submit();
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { fields: [{ path: 'expiryDate', messageKey: 'inv.batchExpiryRequired' }] },
    });
    expect((await submit('2020-01-01')).statusCode).toBe(400);

    const bottleExpiries = async () =>
      (
        await client.query<{ at: Date }>(
          `SELECT DISTINCT expires_at AS at FROM bottles WHERE batch_id = $1`,
          [batch.id],
        )
      ).rows.map((b) => b.at.toISOString());
    const first = await submit('2029-12-31');
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<Batch>().expiresAt).toBe('2029-12-31T16:59:59.999Z');
    expect(await bottleExpiries()).toEqual(['2029-12-31T16:59:59.999Z']);

    // Bị từ chối vì sai hạn rồi nộp lại với hạn đúng; không gửi hạn thì giữ hạn đã có.
    await superAdmin('POST', `/inventory-batches/${batch.id}/reject-authenticity`, {
      payload: { reason: 'Hạn khác nhãn chai' },
    });
    expect((await submit(EXPIRY_DATE)).json<Batch>().expiresAt).toBe(EXPIRES_AT);
    expect((await submit()).json<Batch>().expiresAt).toBe(EXPIRES_AT);
    expect(await bottleExpiries()).toEqual([EXPIRES_AT]);
  });

  it('test_FR_INV_33_forbid_other_brand — Brand B nộp giấy tờ cho lô của A trả FORBIDDEN_SCOPE', async () => {
    const batch = await receivedBatch();
    const res = await brandB('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: { documentUrl: 'https://docs.test/gia.pdf' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
  });

  it('test_FR_INV_33_submission_expired — không còn hóa đơn hiệu lực hay chờ nạp hàng thì quá hạn nộp', async () => {
    const batch = await receivedBatch();
    const rentals = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM slot_rentals WHERE brand_id = $1 AND status IN ('ACTIVE', 'EXPIRING', 'GRACE')`,
      [fx.brandA],
    );
    await client.query(`UPDATE slot_rentals SET status = 'TERMINATED' WHERE id = ANY($1::uuid[])`, [
      rentals.rows.map((r) => r.id),
    ]);
    try {
      const res = await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
        payload: { documentUrl: 'https://docs.test/tre.pdf' },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'DOCUMENT_SUBMISSION_EXPIRED' });
    } finally {
      for (const r of rentals.rows) {
        await client.query(`UPDATE slot_rentals SET status = $2 WHERE id = $1`, [r.id, r.status]);
      }
    }
  });

  it('test_FR_INV_34_review_authenticity_documents — chỉ duyệt lô PENDING, từ chối cần lý do, thông báo thương hiệu', async () => {
    const batch = await receivedBatch();
    const approve = (as: ReturnType<typeof asUser>) =>
      as('POST', `/inventory-batches/${batch.id}/approve-authenticity`);
    const reject = (reason?: string) =>
      superAdmin('POST', `/inventory-batches/${batch.id}/reject-authenticity`, {
        payload: reason === undefined ? {} : { reason },
      });

    // Chưa nộp giấy tờ thì không duyệt được — chặn lỗ "duyệt lô trống" làm vô hiệu FR-INV-35.
    const early = await approve(superAdmin);
    expect(early.statusCode).toBe(409);
    expect(early.json()).toMatchObject({ code: 'AUTHENTICITY_NOT_PENDING' });

    await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: { documentUrl: 'https://docs.test/co.pdf', documentType: 'CERTIFICATE_OF_ORIGIN' },
    });

    // AC4: chỉ Super Admin.
    for (const as of [brandA, staff]) {
      const res = await approve(as);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'FORBIDDEN_SCOPE' });
    }

    // AC3: thiếu lý do.
    for (const reason of [undefined, '   ']) {
      const res = await reject(reason);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'REASON_REQUIRED' });
    }

    // AC2: từ chối có lý do, thông báo Brand Admin.
    const rejected = await reject('Chứng từ mờ không hợp lệ');
    expect(rejected.statusCode, rejected.body).toBe(200);
    expect(rejected.json()).toMatchObject({
      authenticityStatus: 'REJECTED',
      authenticityRejectionReason: 'Chứng từ mờ không hợp lệ',
    });
    expect((await reject('lần hai')).statusCode).toBe(409);

    // Nộp lại sau khi bị từ chối rồi duyệt (AC1).
    await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: { documentUrl: 'https://docs.test/co-ban-ro.pdf' },
    });
    const approved = await approve(superAdmin);
    expect(approved.statusCode, approved.body).toBe(200);
    expect(approved.json<Batch>()).toMatchObject({
      authenticityStatus: 'APPROVED',
      authenticityRejectionReason: null,
    });
    expect(approved.json<Batch>().authenticityVerifiedAt).not.toBeNull();

    // Kết quả duyệt gửi Brand Admin trong ứng dụng và qua email (FR-INV-34, FR-ALR-16). Chỉ xét
    // người nhận của thương hiệu — thông báo "chờ duyệt" gửi tài khoản nền tảng.
    const notices = await client.query<{ type: string; channel: string; status: string }>(
      `SELECT type, channel, status FROM notifications WHERE reference_id = $1 AND brand_id = $2
          AND recipient_user_id IN (SELECT id FROM users WHERE brand_id = $2)
        ORDER BY created_at, channel DESC`,
      [batch.id, fx.brandA],
    );
    expect(notices.rows).toEqual([
      { type: 'BATCH_AUTHENTICITY_REJECTED', channel: 'IN_APP', status: 'SENT' },
      { type: 'BATCH_AUTHENTICITY_REJECTED', channel: 'EMAIL', status: 'PENDING' },
      { type: 'BATCH_AUTHENTICITY_APPROVED', channel: 'IN_APP', status: 'SENT' },
      { type: 'BATCH_AUTHENTICITY_APPROVED', channel: 'EMAIL', status: 'PENDING' },
    ]);

    // Đã duyệt thì không nộp lại được.
    const resubmit = await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: { documentUrl: 'https://docs.test/khac.pdf' },
    });
    expect(resubmit.statusCode).toBe(409);
    expect(resubmit.json()).toMatchObject({ code: 'AUTHENTICITY_NOT_PENDING' });
  });

  it('test_FR_INV_34_pending_queue_scoped — Super Admin lọc lô chờ duyệt; Brand B không thấy lô của A', async () => {
    const batch = await receivedBatch();
    await brandA('POST', `/inventory-batches/${batch.id}/authenticity-documents`, {
      payload: { documentUrl: 'https://docs.test/cho-duyet.pdf' },
    });
    const queue = (
      await superAdmin('GET', '/inventory-batches?authenticityStatus=PENDING&pageSize=200')
    ).json<{ items: Batch[] }>().items;
    expect(queue.some((b) => b.id === batch.id)).toBe(true);
    expect(queue.every((b) => b.authenticityStatus === 'PENDING')).toBe(true);

    const other = (await brandB('GET', '/inventory-batches?pageSize=200')).json<{
      items: Batch[];
    }>().items;
    expect(other.some((b) => b.brandId === fx.brandA)).toBe(false);
  });

  it('CSDL chặn trạng thái chính hãng thiếu dấu vết (CHECK của ADR-0017)', async () => {
    const batch = await receivedBatch();
    await expect(
      client.query(`UPDATE inventory_batches SET authenticity_status = 'APPROVED' WHERE id = $1`, [
        batch.id,
      ]),
    ).rejects.toThrow(/chk_batch_authenticity/);
  });
});
