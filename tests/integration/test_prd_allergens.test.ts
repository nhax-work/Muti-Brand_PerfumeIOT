/**
 * Thành phần dễ gây dị ứng trên PostgreSQL thật (FR-PRD-01, 02, 07, ADR-0037 mục 2): lưu, kiểm đầu vào,
 * cô lập giữa thương hiệu, và kiosk nhận đúng dữ liệu thương hiệu đã khai.
 */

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

let app: NestFastifyApplication;
let raw: pg.Client;
let fx: IsolationFixture;
let brandA: ReturnType<typeof asUser>;
let brandB: ReturnType<typeof asUser>;

beforeAll(async () => {
  raw = await openRawClient();
  fx = await seedIsolationFixture(raw);
  app = await createTestApp();
  brandA = asUser(app, (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
}, 60_000);

afterAll(async () => {
  await cleanupIsolationFixture(raw, fx);
  await app.close();
  await raw.end();
});

const patch = (payload: Record<string, unknown>, as = brandA) =>
  as('PATCH', `/products/${fx.products[0]}`, { payload });

async function kioskProduct() {
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/kiosk/machines/${fx.machineSerial}/catalog`,
  });
  expect(res.statusCode, res.body).toBe(200);
  return res
    .json<{
      items: {
        slotNumber: number;
        product: { allergenCodes: string[]; otherAllergens: string | null } | null;
      }[];
    }>()
    .items.find((i) => i.slotNumber === 1)!.product!;
}

describe('thành phần dễ gây dị ứng (FR-PRD-07)', () => {
  it('test_FR_PRD_07_undeclared_by_default — sản phẩm chưa khai trả mảng rỗng và null', async () => {
    expect(await kioskProduct()).toMatchObject({ allergenCodes: [], otherAllergens: null });
  });

  it('test_FR_PRD_01_create_with_allergens — tạo sản phẩm kèm chất trong danh sách và chất khác', async () => {
    const res = await brandA('POST', '/products', {
      payload: {
        sku: `ALG-${fx.runId}`,
        name: 'Có khai dị ứng',
        defaultPrice: '30000',
        fullBottleVolumeMl: 50,
        allergenCodes: ['LINALOOL', 'BUTYLPHENYL_METHYLPROPIONAL'],
        otherAllergens: '  Nhựa thơm Peru ',
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      allergenCodes: ['LINALOOL', 'BUTYLPHENYL_METHYLPROPIONAL'],
      otherAllergens: 'Nhựa thơm Peru',
    });
  });

  it('test_FR_PRD_07_kiosk_shows_declared — kiosk nhận đúng dữ liệu; sửa trường khác không xóa khai báo', async () => {
    expect((await patch({ allergenCodes: ['CITRAL', 'LIMONENE'] })).statusCode).toBe(200);
    expect((await patch({ otherAllergens: 'Chất X' })).statusCode).toBe(200);
    expect((await patch({ name: 'Đổi tên' })).statusCode).toBe(200);
    expect(await kioskProduct()).toMatchObject({
      allergenCodes: ['CITRAL', 'LIMONENE'],
      otherAllergens: 'Chất X',
    });
  });

  it('test_FR_PRD_02_clear_allergens — xóa khai báo; chuỗi chỉ có khoảng trắng lưu thành null', async () => {
    await patch({ allergenCodes: ['CITRAL'], otherAllergens: 'Chất X' });
    const onlyOther = await patch({ allergenCodes: [], otherAllergens: 'Chất X' });
    expect(onlyOther.json()).toMatchObject({ allergenCodes: [], otherAllergens: 'Chất X' });
    expect((await patch({ otherAllergens: '   ' })).json()).toMatchObject({
      otherAllergens: null,
    });
    expect(await kioskProduct()).toMatchObject({ allergenCodes: [], otherAllergens: null });
  });

  it.each([
    ['mã lạ', { allergenCodes: ['UNKNOWN'] }],
    ['mã trùng', { allergenCodes: ['LINALOOL', 'LINALOOL'] }],
    ['quá 500 ký tự', { otherAllergens: 'x'.repeat(501) }],
  ])('test_FR_PRD_02_reject_invalid_allergens — từ chối %s', async (_, payload) => {
    expect((await patch(payload)).statusCode).toBe(400);
  });

  it('test_FR_PRD_03_allergens_isolated — thương hiệu khác không sửa được', async () => {
    expect((await patch({ allergenCodes: ['LINALOOL'] }, brandB)).statusCode).toBe(403);
  });
});
