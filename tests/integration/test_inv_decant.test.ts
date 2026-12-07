/**
 * Phiếu chiết trên PostgreSQL thật (FR-INV-40, ADR-0038 mục 5.2, 5.3):
 *   - mở nguyên chai gốc, rót hết sang chai nền tảng: một chai ra nhiều chai, nhiều chai vào một chai;
 *   - ml ra lớn hơn ml vào bị từ chối; hao hụt quá ngưỡng bắt ghi chú và báo thương hiệu;
 *   - không đủ chai gốc, thiếu ảnh, chai nền tảng quá dung tích bị từ chối;
 *   - hai phiếu chiết cùng lúc trên một lô không dùng trùng chai gốc;
 *   - chai nền tảng kế thừa lô, sản phẩm, chủ sở hữu, hạn dùng và có mã tem;
 *   - thương hiệu chỉ xem phiếu của mình và không thấy mã tem; mã tem không vào AuditLog.
 */

import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login, TEST_MEDIA_DIR } from './helpers/app.js';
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
let inventoryStaff: PlatformStaff;
let staffToken: string;
let staff: ReturnType<typeof asUser>;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;

/** Lô riêng của A cho test này: 8 chai gốc 50 ml, hạn dùng cố định. */
const batchId = randomUUID();
const ORIGINALS = 8;
const EXPIRES_AT = new Date('2028-06-30T00:00:00.000Z');
let batchNumber: string;
let sku: string;

interface DecantBottle {
  id: string;
  identifier: string;
  volumeMl: number;
  status: string;
  sealCode: string | null;
}
interface Decant {
  id: string;
  brandId: string;
  batchId: string;
  originalCount: number;
  volumeInMl: number;
  volumeOutMl: number;
  lossMl: number;
  lossPercent: number;
  notes: string | null;
  photos: { url: string }[];
  performedBy: string;
  originalBottles: DecantBottle[];
  platformBottles: DecantBottle[];
}

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  inventoryStaff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  staffToken = (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken;
  staff = asUser(app, staffToken);
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);

  batchNumber = `DEC-${fx.runId}`;
  sku = (
    await client.query<{ sku: string }>(`SELECT sku FROM fragrance_products WHERE id = $1`, [
      fx.products[0],
    ])
  ).rows[0]!.sku;
  await client.query(
    `INSERT INTO inventory_batches (id, brand_id, fragrance_product_id, batch_number, received_at,
                                    expires_at, quantity_received, created_by)
     VALUES ($1, $2, $3, $4, now(), $5, $6, $7)`,
    [batchId, fx.brandA, fx.products[0], batchNumber, EXPIRES_AT, ORIGINALS, fx.superAdminId],
  );
  await client.query(
    `INSERT INTO bottles (brand_id, batch_id, fragrance_product_id, identifier, status,
                          initial_volume_ml, current_estimated_ml, expires_at)
     SELECT $1, $2, $3, $4 || lpad(g::text, 2, '0'), 'IN_STOCK', 50, 50, $5
       FROM generate_series(1, $6::int) g`,
    [fx.brandA, batchId, fx.products[0], `ORIG-${fx.runId}-`, EXPIRES_AT, ORIGINALS],
  );
}, 60_000);

afterAll(async () => {
  await app?.close();
  if (fx) await cleanupIsolationFixture(client, fx);
  await inventoryStaff?.cleanup();
  await client?.end();
  await rm(join(TEST_MEDIA_DIR, 'decants'), { recursive: true, force: true });
});

async function jpeg(seed: number): Promise<Buffer> {
  return sharp({
    create: { width: 640, height: 480, channels: 3, background: { r: seed, g: 120, b: 40 } },
  })
    .jpeg({ quality: 80 })
    .toBuffer();
}

/** POST /decant-sessions dạng multipart: `payload` (JSON) và các ảnh ở `photos`. */
async function decant(payload: Record<string, unknown>, photos?: Buffer[], token = staffToken) {
  const files = photos ?? [await jpeg(Math.floor(Math.random() * 255))];
  const boundary = '----scentstation-decant-boundary';
  const parts: Buffer[] = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n` +
        `${JSON.stringify(payload)}\r\n`,
    ),
  ];
  files.forEach((file, i) => {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="photos"; filename="p${i}.jpg"\r\n` +
          'Content-Type: image/jpeg\r\n\r\n',
      ),
      file,
      Buffer.from('\r\n'),
    );
  });
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return app.inject({
    method: 'POST',
    url: '/api/v1/decant-sessions',
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      authorization: `Bearer ${token}`,
    },
    payload: Buffer.concat(parts),
  });
}

async function decantOk(payload: Record<string, unknown>): Promise<Decant> {
  const res = await decant({ batchId, ...payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Decant>();
}

async function originalsInStock(): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM bottles
      WHERE batch_id = $1 AND kind = 'ORIGINAL' AND status = 'IN_STOCK'`,
    [batchId],
  );
  return rows[0]!.n;
}

describe('Phiếu chiết (FR-INV-40, ADR-0038 mục 5.2)', () => {
  it('test_FR_INV_40_one_original_into_many — một chai gốc ra hai chai nền tảng có tem, kế thừa lô và hạn dùng', async () => {
    const session = await decantOk({ originalCount: 1, outputVolumesMl: [20, 29.5] });
    expect(session).toMatchObject({
      brandId: fx.brandA,
      batchId,
      originalCount: 1,
      volumeInMl: 50,
      volumeOutMl: 49.5,
      lossMl: 0.5,
      lossPercent: 1,
      performedBy: inventoryStaff.userId,
    });
    expect(session.photos).toHaveLength(1);
    expect(session.originalBottles.map((b) => [b.identifier, b.status])).toEqual([
      [`ORIG-${fx.runId}-01`, 'DECANTED'],
    ]);
    expect(session.platformBottles.map((b) => [b.identifier, b.volumeMl, b.status])).toEqual([
      [`${sku}-${batchNumber}-P001`, 20, 'IN_STOCK'],
      [`${sku}-${batchNumber}-P002`, 29.5, 'IN_STOCK'],
    ]);
    for (const b of session.platformBottles) {
      expect(b.sealCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    }

    const rows = await client.query<{
      kind: string;
      status: string;
      current: string;
      owner: string;
      expires_at: Date;
      decant_session_id: string;
    }>(
      `SELECT kind, status, current_estimated_ml::text AS current, owner, expires_at,
              decant_session_id
         FROM bottles WHERE decant_session_id = $1 ORDER BY kind, identifier`,
      [session.id],
    );
    expect(rows.rows.map((r) => [r.kind, r.status, Number(r.current), r.owner])).toEqual([
      ['ORIGINAL', 'DECANTED', 0, 'BRAND'],
      ['PLATFORM', 'IN_STOCK', 20, 'BRAND'],
      ['PLATFORM', 'IN_STOCK', 29.5, 'BRAND'],
    ]);
    expect(rows.rows.every((r) => r.expires_at.getTime() === EXPIRES_AT.getTime())).toBe(true);

    // Mã tem không vào AuditLog.
    const codes = session.platformBottles.map((b) => b.sealCode!.replace('-', ''));
    const leaked = await client.query(
      `SELECT 1 FROM audit_logs
        WHERE coalesce(before_data::text, '') || coalesce(after_data::text, '')
              || coalesce(metadata::text, '') ~ $1`,
      [codes.join('|')],
    );
    expect(leaked.rowCount).toBe(0);
    const created = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = 'inv.decant.created' AND target_id = $1`,
      [session.id],
    );
    expect(created.rowCount).toBe(1);
  });

  it('test_FR_INV_40_many_originals_into_one — hai chai gốc gộp vào một chai nền tảng, số thứ tự nối tiếp', async () => {
    const session = await decantOk({ originalCount: 2, outputVolumesMl: [100] });
    expect(session).toMatchObject({ volumeInMl: 100, volumeOutMl: 100, lossMl: 0 });
    expect(session.originalBottles.map((b) => b.identifier)).toEqual([
      `ORIG-${fx.runId}-02`,
      `ORIG-${fx.runId}-03`,
    ]);
    expect(session.platformBottles.map((b) => b.identifier)).toEqual([
      `${sku}-${batchNumber}-P003`,
    ]);
  });

  it('test_FR_INV_40_out_exceeds_in — ml ra lớn hơn ml vào bị từ chối, không chai nào đổi', async () => {
    const before = await originalsInStock();
    const res = await decant({ batchId, originalCount: 1, outputVolumesMl: [30, 21] });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { fields: [expect.objectContaining({ path: 'outputVolumesMl' })] },
    });
    expect(await originalsInStock()).toBe(before);
  });

  it('test_FR_INV_40_loss_requires_notes_and_notifies — hao hụt quá ngưỡng bắt ghi chú và báo thương hiệu', async () => {
    const missing = await decant({ batchId, originalCount: 1, outputVolumesMl: [45] });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({
      details: { fields: [expect.objectContaining({ path: 'notes' })] },
    });

    const session = await decantOk({
      originalCount: 1,
      outputVolumesMl: [45],
      notes: 'Đổ tràn khi rót',
    });
    expect(session).toMatchObject({ lossMl: 5, lossPercent: 10, notes: 'Đổ tràn khi rót' });
    const notes = await client.query<{ brand_id: string; content: string }>(
      `SELECT brand_id, content FROM notifications
        WHERE type = 'DECANT_LOSS_HIGH' AND reference_id = $1`,
      [session.id],
    );
    expect(notes.rowCount).toBeGreaterThan(0);
    expect(notes.rows.every((n) => n.brand_id === fx.brandA)).toBe(true);
    expect(notes.rows[0]!.content).toContain('Đổ tràn khi rót');
  });

  it('test_FR_INV_40_rejects_bad_input — không đủ chai gốc, thiếu ảnh, chai nền tảng quá 500 ml', async () => {
    const notEnough = await decant({ batchId, originalCount: 99, outputVolumesMl: [10] });
    expect(notEnough.statusCode).toBe(400);
    expect(notEnough.json()).toMatchObject({
      details: { fields: [expect.objectContaining({ path: 'originalCount' })] },
    });

    const noPhoto = await decant({ batchId, originalCount: 1, outputVolumesMl: [49] }, []);
    expect(noPhoto.statusCode).toBe(400);
    expect(noPhoto.json()).toMatchObject({
      details: { fields: [expect.objectContaining({ path: 'photos' })] },
    });

    const tooBig = await decant({ batchId, originalCount: 1, outputVolumesMl: [501] });
    expect(tooBig.statusCode).toBe(400);
    expect(tooBig.json()).toMatchObject({
      details: { fields: [expect.objectContaining({ path: 'outputVolumesMl' })] },
    });

    // Brand Admin không tạo được phiếu chiết.
    const brandToken = (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken;
    const forbidden = await decant(
      { batchId, originalCount: 1, outputVolumesMl: [49] },
      undefined,
      brandToken,
    );
    expect(forbidden.statusCode).toBe(403);
  });

  it('test_FR_INV_40_concurrent_decants — hai phiếu cùng lúc trên một lô không dùng trùng chai gốc', async () => {
    const left = await originalsInStock();
    expect(left).toBe(4);
    const [a, b] = await Promise.all([
      decant({ batchId, originalCount: 3, outputVolumesMl: [149] }),
      decant({ batchId, originalCount: 3, outputVolumesMl: [149] }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 400]);
    expect(await originalsInStock()).toBe(1);
    const reused = await client.query(
      `SELECT bt.id FROM bottles bt
        WHERE bt.batch_id = $1 AND bt.kind = 'ORIGINAL' AND bt.status = 'DECANTED'
        GROUP BY bt.id HAVING count(DISTINCT bt.decant_session_id) > 1`,
      [batchId],
    );
    expect(reused.rowCount).toBe(0);
  });

  it('test_FR_INV_40_batch_volume_chain — lô hiện ml nhập kho (chỉ chai gốc), ml đã chiết và hao hụt', async () => {
    const res = await staff('GET', `/inventory-batches?pageSize=200`);
    expect(res.statusCode, res.body).toBe(200);
    const batch = res
      .json<{ items: Record<string, unknown>[] }>()
      .items.find((b) => b['id'] === batchId);
    expect(batch).toMatchObject({
      receivedVolumeMl: ORIGINALS * 50,
      decantedVolumeMl: 49.5 + 100 + 45 + 149,
      decantLossMl: 0.5 + 0 + 5 + 1,
      consumedVolumeMl: 0,
    });
  });
});

describe('Phạm vi xem phiếu chiết và mã tem (ADR-0038 mục 5.2, 5.3)', () => {
  it('test_FR_INV_40_brand_scope — Brand Admin chỉ xem phiếu của mình, không thấy mã tem; B không xem được của A', async () => {
    const list = await brandA('GET', `/decant-sessions?batchId=${batchId}`);
    expect(list.statusCode, list.body).toBe(200);
    const items = list.json<{ items: Decant[] }>().items;
    expect(items.length).toBe(4);
    expect(items.flatMap((d) => d.platformBottles).every((b) => b.sealCode === null)).toBe(true);

    const staffView = await staff('GET', `/decant-sessions/${items[0]!.id}`);
    expect(staffView.json<Decant>().platformBottles.every((b) => b.sealCode !== null)).toBe(true);

    const other = await brandB('GET', `/decant-sessions/${items[0]!.id}`);
    expect(other.statusCode).toBe(403);
    const otherList = await brandB('GET', '/decant-sessions?pageSize=200');
    expect(otherList.json<{ items: Decant[] }>().items.some((d) => d.batchId === batchId)).toBe(
      false,
    );

    const labels = await brandA('GET', `/decant-sessions/${items[0]!.id}/seal-labels`);
    expect(labels.statusCode).toBe(403);

    const bottles = await brandA('GET', `/bottles?batchId=${batchId}&kind=PLATFORM&pageSize=200`);
    expect(bottles.statusCode, bottles.body).toBe(200);
    const platform = bottles.json<{ items: { kind: string; sealCode: string | null }[] }>().items;
    expect(platform.length).toBe(5);
    expect(platform.every((b) => b.kind === 'PLATFORM' && b.sealCode === null)).toBe(true);
  });

  it('test_FR_INV_40_seal_labels — Inventory Staff in lại tem: mã, mã chai, sản phẩm, dung tích, hạn dùng', async () => {
    const list = await staff('GET', `/decant-sessions?batchId=${batchId}`);
    const first = list
      .json<{ items: Decant[] }>()
      .items.find((d) => d.platformBottles.length === 2)!;
    const res = await staff('GET', `/decant-sessions/${first.id}/seal-labels`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual([
      expect.objectContaining({
        identifier: `${sku}-${batchNumber}-P001`,
        sealCode: first.platformBottles[0]!.sealCode,
        volumeMl: 20,
        expiresAt: EXPIRES_AT.toISOString(),
      }),
      expect.objectContaining({ identifier: `${sku}-${batchNumber}-P002`, volumeMl: 29.5 }),
    ]);
  });
});
