/**
 * Integration tests cho ADR-0061: quy trình cấp chai rỗng, Brand tự chiết & hệ thống sinh tem,
 * Inventory tiếp nhận mù (chỉ thấy tem trên chai vật lý) và khóa Inventory tạo phiếu chiết mới.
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

const EXPIRY_DATE = '2030-06-30';

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let inventoryStaff: PlatformStaff;
let brandA: ReturnType<typeof asUser>;
let brandAToken: string;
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
  brandAToken = (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken;
  brandA = asUser(app, brandAToken);
  brandB = asUser(app, (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken);
  superAdmin = asUser(app, (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken);
  staffToken = (await login(app, inventoryStaff.email, TEST_PASSWORD)).accessToken;
  staff = asUser(app, staffToken);
}, 60_000);

afterAll(async () => {
  await client.query(`DELETE FROM empty_bottle_issues WHERE brand_id = ANY($1::uuid[])`, [
    [fx.brandA, fx.brandB],
  ]);
  await cleanupIsolationFixture(client, fx);
  await inventoryStaff.cleanup();
  await app.close();
  await client.end();
});

describe('ADR-0061: Cấp chai rỗng, Brand tự chiết & hệ thống sinh tem', () => {
  it('test_FR_INV_42_empty_bottle_issue_flow: yêu cầu -> xuất -> xác nhận nhận & lệch số lượng', async () => {
    // Thiếu địa chỉ nhận hàng -> 400
    const noAddr = await brandA('POST', '/empty-bottle-issues', {
      payload: { quantity: 10 },
    });
    expect(noAddr.statusCode).toBe(400);

    // Chọn dùng địa chỉ hồ sơ khi brand chưa có địa chỉ -> 400
    const noProfileAddr = await brandA('POST', '/empty-bottle-issues', {
      payload: { quantity: 10, useProfileAddress: true },
    });
    expect(noProfileAddr.statusCode).toBe(400);

    const reqRes = await brandA('POST', '/empty-bottle-issues', {
      payload: {
        quantity: 10,
        shippingAddress: '123 Nguyễn Huệ, Q1, TP.HCM',
        notes: 'Cần 10 chai 100ml',
      },
    });
    expect(reqRes.statusCode).toBe(201);
    const issue = reqRes.json<{
      id: string;
      status: string;
      requestedQuantity: number;
      shippingAddress: string | null;
    }>();
    expect(issue.status).toBe('REQUESTED');
    expect(issue.requestedQuantity).toBe(10);
    expect(issue.shippingAddress).toBe('123 Nguyễn Huệ, Q1, TP.HCM');

    // Brand B không xem được phiếu của Brand A
    const listB = await brandB('GET', '/empty-bottle-issues');
    expect(listB.statusCode).toBe(200);
    expect(listB.json<{ items: { id: string }[] }>().items.some((i) => i.id === issue.id)).toBe(
      false,
    );

    // Inventory Staff xác nhận xuất -> sinh boxSealCode
    const issuedRes = await staff('POST', `/empty-bottle-issues/${issue.id}/issue`, {
      payload: { issuedQuantity: 10 },
    });
    expect(issuedRes.statusCode).toBe(200);
    expect(issuedRes.json<{ status: string; boxSealCode: string | null }>().status).toBe('ISSUED');
    expect(issuedRes.json<{ boxSealCode: string | null }>().boxSealCode).toBeTruthy();

    // Thiếu ảnh/video khui hàng -> 400
    const noUnboxing = await brandA('POST', `/empty-bottle-issues/${issue.id}/confirm-receipt`, {
      payload: { receivedQuantity: 10 },
    });
    expect(noUnboxing.statusCode).toBe(400);

    // Tải ảnh khui hàng -> xác nhận nhận đủ -> RECEIVED và tự sinh đúng 10 mã tem
    const img = await imageEvidence();
    const boundary = `----unboxing-${Date.now()}`;
    const multipartBody = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="unbox.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      img,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const upRes = await app.inject({
      method: 'POST',
      url: `/api/v1/empty-bottle-issues/${issue.id}/unboxing-evidence`,
      headers: {
        authorization: `Bearer ${brandAToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipartBody,
    });
    expect(upRes.statusCode).toBe(200);

    const recvRes = await brandA('POST', `/empty-bottle-issues/${issue.id}/confirm-receipt`, {
      payload: { receivedQuantity: 10 },
    });
    expect(recvRes.statusCode).toBe(200);
    const recvBody = recvRes.json<{ status: string; sealCodes: string[] | null }>();
    expect(recvBody.status).toBe('RECEIVED');
    expect(Array.isArray(recvBody.sealCodes)).toBe(true);
    expect(recvBody.sealCodes).toHaveLength(10);

    // Inventory Staff không thấy sealCodes ở GET /empty-bottle-issues
    const staffEmptyList = await staff('GET', '/empty-bottle-issues?page=1&pageSize=50');
    expect(staffEmptyList.statusCode).toBe(200);
    const staffIssue = staffEmptyList
      .json<{ items: { id: string; sealCodes: string[] | null }[] }>()
      .items.find((i) => i.id === issue.id);
    expect(staffIssue?.sealCodes).toBeNull();

    // Luồng lệch số lượng -> DISCREPANCY bắt buộc ghi chú
    const req2 = await brandA('POST', '/empty-bottle-issues', {
      payload: { plannedVolumeMl: 2200, shippingAddress: '456 Lê Lợi, Q1, TP.HCM' },
    });
    expect(req2.statusCode).toBe(201);
    const issue2 = req2.json<{
      id: string;
      requestedQuantity: number;
      suggestedQuantity: number;
    }>();
    expect(issue2.requestedQuantity).toBe(5);
    expect(issue2.suggestedQuantity).toBe(5);
    const issue2Id = issue2.id;
    // ADR-0065 mục 3: kho không được xuất ít hơn số chai thương hiệu yêu cầu.
    const tooFew = await staff('POST', `/empty-bottle-issues/${issue2Id}/issue`, {
      payload: { issuedQuantity: 4 },
    });
    expect(tooFew.statusCode).toBe(400);
    const issued2 = await staff('POST', `/empty-bottle-issues/${issue2Id}/issue`, {
      payload: { issuedQuantity: 5 },
    });
    expect(issued2.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url: `/api/v1/empty-bottle-issues/${issue2Id}/unboxing-evidence`,
      headers: {
        authorization: `Bearer ${brandAToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: multipartBody,
    });
    const badDisc = await brandA('POST', `/empty-bottle-issues/${issue2Id}/confirm-receipt`, {
      payload: { receivedQuantity: 4 },
    });
    expect(badDisc.statusCode).toBe(400);

    const okDisc = await brandA('POST', `/empty-bottle-issues/${issue2Id}/confirm-receipt`, {
      payload: { receivedQuantity: 4, discrepancyNotes: 'Vỡ 1 chai khi vận chuyển' },
    });
    expect(okDisc.statusCode).toBe(200);
    expect(okDisc.json<{ status: string }>().status).toBe('DISCREPANCY');
  });

  it('test_FR_INV_22_auto_generates_seal_codes & test_FR_INV_22_platform_volume_limit', async () => {
    const productA = fx.products[0]!;
    // Vượt quá PLATFORM_BOTTLE_MAX_ML (500 ml) -> 400
    const tooLarge = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: productA,
        declaredQuantity: 2,
        declaredBottleVolumeMl: 600,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(tooLarge.statusCode).toBe(400);

    // Dung tích <= 500 ml (khác dung tích sản phẩm gốc vẫn hợp lệ) -> 201 và sinh đủ N mã tem
    const ok = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: productA,
        declaredQuantity: 3,
        declaredBottleVolumeMl: 200,
        expiryDate: EXPIRY_DATE,
      },
    });
    expect(ok.statusCode).toBe(201);
    const decl = ok.json<{ sealCodes: string[] | null }>();
    expect(Array.isArray(decl.sealCodes)).toBe(true);
    expect(decl.sealCodes).toHaveLength(3);
    expect(new Set(decl.sealCodes).size).toBe(3);
  });

  it('test_FR_INV_24_inventory_sees_declared_seals & test_FR_INV_24_undeclared_seal_is_discrepancy', async () => {
    const productA = fx.products[0]!;
    const createRes = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: productA,
        declaredQuantity: 2,
        declaredBottleVolumeMl: 300,
        expiryDate: EXPIRY_DATE,
      },
    });
    const decl = createRes.json<{ id: string; sealCodes: string[] }>();

    // Kho thấy mã tem đã khai để đối chiếu khi tiếp nhận, như Brand Admin.
    const staffList = await staff('GET', '/shipment-declarations?page=1&pageSize=50');
    expect(staffList.statusCode).toBe(200);
    const staffFound = staffList
      .json<{ items: { id: string; sealCodes: string[] | null }[] }>()
      .items.find((i) => i.id === decl.id);
    expect(staffFound).toBeDefined();
    expect(staffFound!.sealCodes).toEqual(decl.sealCodes);

    const brandList = await brandA('GET', '/shipment-declarations?page=1&pageSize=50');
    const brandFound = brandList
      .json<{ items: { id: string; sealCodes: string[] | null }[] }>()
      .items.find((i) => i.id === decl.id);
    expect(brandFound!.sealCodes).toEqual(decl.sealCodes);

    // Mã tem không có trong khai báo là sai lệch: thiếu ghi chú thì bị từ chối.
    const wrongSeals = [decl.sealCodes[0], 'ZZZZZ-ZZZZZ'];
    const noNotes = await staff('POST', `/shipment-declarations/${decl.id}/receive`, {
      payload: {
        receivedQuantity: 2,
        receivedBottleVolumeMl: 300,
        batchNumber: 'LOT-WRONG-SEAL',
        receivedSealCodes: wrongSeals,
      },
    });
    expect(noNotes.statusCode).toBe(400);
    expect(noNotes.json()).toMatchObject({
      details: {
        fields: [{ path: 'discrepancyNotes', messageKey: 'inv.discrepancyNotesRequired' }],
      },
    });

    // Có ghi chú và ảnh bằng chứng thì ghi nhận DISCREPANCY, lưu đúng mã tem đọc được.
    await uploadShipmentEvidence(app, staffToken, decl.id, await imageEvidence());
    const accepted = await staff('POST', `/shipment-declarations/${decl.id}/receive`, {
      payload: {
        receivedQuantity: 2,
        receivedBottleVolumeMl: 300,
        batchNumber: 'LOT-WRONG-SEAL',
        discrepancyNotes: 'Chai thứ hai mang tem khác khai báo',
        receivedSealCodes: wrongSeals,
      },
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(
      accepted.json<{ declaration: { status: string; receivedSealCodes: string[] } }>().declaration,
    ).toMatchObject({ status: 'DISCREPANCY', receivedSealCodes: wrongSeals });
  });

  it('test_FR_INV_25_broken_seal_discrepancy & test_FR_INV_26_creates_platform_bottles', async () => {
    const productA = fx.products[0]!;
    // 1. Trường hợp tem rách / thiếu 1 chai -> DISCREPANCY, tạo N-1 chai PLATFORM
    const c1 = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: productA,
        declaredQuantity: 3,
        declaredBottleVolumeMl: 250,
        expiryDate: EXPIRY_DATE,
      },
    });
    const d1 = c1.json<{ id: string; sealCodes: string[] }>();
    await uploadShipmentEvidence(app, staffToken, d1.id, await imageEvidence());

    const discRes = await staff('POST', `/shipment-declarations/${d1.id}/receive`, {
      payload: {
        receivedQuantity: 2,
        receivedBottleVolumeMl: 250,
        batchNumber: 'LOT-ADR61-DISC',
        discrepancyNotes: '1 chai bị rách tem niêm phong',
        receivedSealCodes: [d1.sealCodes[0], d1.sealCodes[1]],
      },
    });
    expect(discRes.statusCode).toBe(200);
    const discBody = discRes.json<{
      declaration: { status: string };
      batch: { quantityReceived: number };
    }>();
    expect(discBody.declaration.status).toBe('DISCREPANCY');
    expect(discBody.batch.quantityReceived).toBe(2);

    // 2. Trường hợp nhận đủ -> tạo N chai PLATFORM (decantSessionId = null), Inventory không thấy sealCode ở GET /bottles
    const c2 = await brandA('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: productA,
        declaredQuantity: 2,
        declaredBottleVolumeMl: 300,
        expiryDate: EXPIRY_DATE,
      },
    });
    const d2 = c2.json<{ id: string; sealCodes: string[] }>();
    const okRes = await staff('POST', `/shipment-declarations/${d2.id}/receive`, {
      payload: {
        receivedQuantity: 2,
        receivedBottleVolumeMl: 300,
        batchNumber: 'LOT-ADR61-OK',
        receivedSealCodes: d2.sealCodes,
      },
    });
    expect(okRes.statusCode).toBe(200);
    const batchId = okRes.json<{ batch: { id: string } }>().batch.id;

    const staffBottles = await staff('GET', `/bottles?batchId=${batchId}`);
    expect(staffBottles.statusCode).toBe(200);
    const staffItems = staffBottles.json<{
      items: { kind: string; decantSessionId: string | null; sealCode: string | null }[];
    }>().items;
    expect(staffItems).toHaveLength(2);
    for (const b of staffItems) {
      expect(b.kind).toBe('PLATFORM');
      expect(b.decantSessionId).toBeNull();
      expect(b.sealCode).toBeNull();
    }

    // Super Admin vẫn thấy sealCode
    const adminBottles = await superAdmin('GET', `/bottles?batchId=${batchId}`);
    const adminItems = adminBottles.json<{ items: { sealCode: string | null }[] }>().items;
    expect(adminItems[0]!.sealCode).toBeTruthy();
  });

  it('test_FR_INV_22_per_bottle_volumes — khai dung tích từng chai, kiểm từng chai và số phần tử (ADR-0065)', async () => {
    const productA = fx.products[0]!;
    const declare = (extra: Record<string, unknown>) =>
      brandA('POST', '/shipment-declarations', {
        payload: { fragranceProductId: productA, expiryDate: EXPIRY_DATE, ...extra },
      });

    // Thiếu cả dung tích chung lẫn từng chai.
    expect((await declare({ declaredQuantity: 2 })).statusCode).toBe(400);
    // Số phần tử khác số chai.
    expect(
      (await declare({ declaredQuantity: 3, declaredBottleVolumesMl: [500, 480] })).statusCode,
    ).toBe(400);
    // Một chai vượt PLATFORM_BOTTLE_MAX_ML.
    expect(
      (await declare({ declaredQuantity: 2, declaredBottleVolumesMl: [500, 501] })).statusCode,
    ).toBe(400);

    const ok = await declare({ declaredQuantity: 3, declaredBottleVolumesMl: [500, 480, 250] });
    expect(ok.statusCode, ok.body).toBe(201);
    const decl = ok.json<{
      declaredBottleVolumeMl: number;
      declaredBottleVolumesMl: number[];
      sealCodes: string[];
    }>();
    expect(decl.declaredBottleVolumesMl).toEqual([500, 480, 250]);
    // Cột dung tích chung giữ chai lớn nhất.
    expect(decl.declaredBottleVolumeMl).toBe(500);
    expect(decl.sealCodes).toHaveLength(3);

    // Kho thấy cả mã tem lẫn dung tích từng chai.
    const staffFound = (await staff('GET', '/shipment-declarations?page=1&pageSize=100'))
      .json<{ items: { id: string; declaredBottleVolumesMl: number[] }[] }>()
      .items.find((i) => i.id === ok.json<{ id: string }>().id);
    expect(staffFound?.declaredBottleVolumesMl).toEqual([500, 480, 250]);
  });

  it('test_FR_INV_26_per_bottle_volumes_on_receive — mỗi chai mang dung tích của mã tem; nhãn khác khai là sai lệch (ADR-0065)', async () => {
    const productA = fx.products[0]!;
    const declare = async () => {
      const res = await brandA('POST', '/shipment-declarations', {
        payload: {
          fragranceProductId: productA,
          declaredQuantity: 3,
          declaredBottleVolumesMl: [500, 480, 250],
          expiryDate: EXPIRY_DATE,
        },
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json<{ id: string; sealCodes: string[] }>();
    };
    const volumesBySeal = async (batchId: string) => {
      const items = (await superAdmin('GET', `/bottles?batchId=${batchId}`)).json<{
        items: { sealCode: string; initialVolumeMl: number }[];
      }>().items;
      return new Map(items.map((b) => [b.sealCode.replace(/-/g, ''), Number(b.initialVolumeMl)]));
    };
    const plain = (code: string) => code.replace(/-/g, '');

    // Nhận đủ, kho đọc tem theo thứ tự khác lúc khai và không ghi dung tích: chai lấy dung tích khai.
    const d1 = await declare();
    const reversed = [...d1.sealCodes].reverse();
    const ok = await staff('POST', `/shipment-declarations/${d1.id}/receive`, {
      payload: { receivedQuantity: 3, batchNumber: 'LOT-ADR65-OK', receivedSealCodes: reversed },
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<{ declaration: { status: string } }>().declaration.status).toBe('RECEIVED');
    const byseal1 = await volumesBySeal(ok.json<{ batch: { id: string } }>().batch.id);
    expect(d1.sealCodes.map((c) => byseal1.get(plain(c)))).toEqual([500, 480, 250]);

    // Nhãn một chai khác khai: thiếu ghi chú thì từ chối; có ghi chú thì DISCREPANCY, chai mang dung tích nhãn.
    const d2 = await declare();
    const labels = [null, 470, null];
    const noNotes = await staff('POST', `/shipment-declarations/${d2.id}/receive`, {
      payload: {
        receivedQuantity: 3,
        batchNumber: 'LOT-ADR65-DIFF',
        receivedSealCodes: d2.sealCodes,
        receivedBottleVolumesMl: labels,
      },
    });
    expect(noNotes.statusCode).toBe(400);
    const diff = await staff('POST', `/shipment-declarations/${d2.id}/receive`, {
      payload: {
        receivedQuantity: 3,
        batchNumber: 'LOT-ADR65-DIFF',
        receivedSealCodes: d2.sealCodes,
        receivedBottleVolumesMl: labels,
        discrepancyNotes: 'Chai thứ hai nhãn ghi 470 ml',
      },
    });
    expect(diff.statusCode, diff.body).toBe(200);
    expect(diff.json<{ declaration: { status: string } }>().declaration.status).toBe('DISCREPANCY');
    const byseal2 = await volumesBySeal(diff.json<{ batch: { id: string } }>().batch.id);
    expect(d2.sealCodes.map((c) => byseal2.get(plain(c)))).toEqual([500, 470, 250]);

    // Lô do kho nhận: ml khai là tổng các chai, không phải 3 × chai lớn nhất.
    const batch = (await superAdmin('GET', `/inventory-batches?page=1&pageSize=100`))
      .json<{ items: { id: string; declaredVolumeMl: number | null }[] }>()
      .items.find((b) => b.id === diff.json<{ batch: { id: string } }>().batch.id);
    expect(Number(batch?.declaredVolumeMl)).toBe(1230);
  });

  it('test_FR_INV_40_inventory_cannot_create_decant', async () => {
    const res = await staff('POST', '/decant-sessions', { payload: {} });
    expect(res.statusCode).toBe(403);
  });
});
