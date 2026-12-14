import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, createTestApp, login } from './helpers/app.js';
import { openRawClient } from './helpers/db.js';
import { imageEvidence, uploadShipmentEvidence } from './helpers/shipment-evidence.js';
import { bmffVideo } from '../helpers/bmff.js';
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
let inventoryToken: string;
let brandToken: string;
let declarationId: string;
let sealCodes: string[] = [];
let evidenceId: string;
beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  staff = await seedPlatformStaff(client, fx, 'INVENTORY_STAFF', ['inventory.manage']);
  app = await createTestApp();
  inventoryToken = (await login(app, staff.email, TEST_PASSWORD)).accessToken;
  brandToken = (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken;
  const created = await asUser(app, brandToken)('POST', '/shipment-declarations', {
    payload: {
      fragranceProductId: fx.products[0],
      declaredQuantity: 10,
      declaredBottleVolumeMl: 50,
      expiryDate: '2030-06-30',
    },
  });
  expect(created.statusCode).toBe(201);
  declarationId = created.json().id;
  sealCodes = created.json().sealCodes ?? [];
}, 60_000);
afterAll(async () => {
  if (fx) await cleanupIsolationFixture(client, fx);
  await staff?.cleanup();
  await app?.close();
  await client?.end();
});
const receive = (quantity: number) =>
  asUser(app, inventoryToken)('POST', `/shipment-declarations/${declarationId}/receive`, {
    payload: {
      receivedQuantity: quantity,
      receivedBottleVolumeMl: 50,
      ...(quantity > 0 ? { receivedSealCodes: sealCodes.slice(0, quantity) } : {}),
      batchNumber: `EVD-${fx.runId}`,
      discrepancyNotes: 'Thiếu kiện khi nhận hàng',
    },
  });

describe('Bằng chứng chênh lệch số lượng', () => {
  it('thiếu bằng chứng thì từ chối, chưa ghi nhận hàng hoặc tạo lô', async () => {
    const response = await receive(9);
    expect(response.statusCode).toBe(400);
    expect(response.json().details.messageKey).toBe('inv.shipmentEvidenceRequired');
    const saved = await client.query('SELECT status FROM brand_shipment_declarations WHERE id=$1', [
      declarationId,
    ]);
    expect(saved.rows[0].status).toBe('DECLARED');
  });
  it('chỉ kho được tải; kiểm nội dung ảnh, Brand xem được đúng khai báo của mình', async () => {
    const png = await imageEvidence();
    expect((await uploadShipmentEvidence(app, brandToken, declarationId, png)).statusCode).toBe(
      403,
    );
    expect(
      (
        await uploadShipmentEvidence(
          app,
          inventoryToken,
          declarationId,
          Buffer.from('<script>fake image</script>'),
        )
      ).statusCode,
    ).toBe(415);
    const response = await uploadShipmentEvidence(app, inventoryToken, declarationId, png);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().discrepancyEvidence[0]).toMatchObject({
      mediaType: 'IMAGE',
      contentType: 'image/webp',
    });
    evidenceId = response.json().discrepancyEvidence[0].id;
    const own = await asUser(app, brandToken)('GET', '/shipment-declarations?pageSize=200');
    expect(
      own.json().items.find((item: { id: string }) => item.id === declarationId)
        .discrepancyEvidence[0].id,
    ).toBe(evidenceId);
    const otherToken = (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken;
    const other = await asUser(app, otherToken)('GET', '/shipment-declarations?pageSize=200');
    expect(other.json().items.some((item: { id: string }) => item.id === declarationId)).toBe(
      false,
    );
  });
  it('xóa trước khi nhận; kể cả nhận 0 chai cũng phải có bằng chứng', async () => {
    const removed = await asUser(app, inventoryToken)(
      'DELETE',
      `/shipment-declarations/${declarationId}/discrepancy-evidence/${evidenceId}`,
    );
    expect(removed.statusCode).toBe(200);
    expect((await receive(0)).statusCode).toBe(400);
    expect(
      (await uploadShipmentEvidence(app, inventoryToken, declarationId, await imageEvidence()))
        .statusCode,
    ).toBe(200);
    const received = await receive(0);
    expect(received.statusCode, received.body).toBe(200);
    expect(received.json()).toMatchObject({ declaration: { status: 'DISCREPANCY' }, batch: null });
    evidenceId = received.json().declaration.discrepancyEvidence[0].id;
    expect(
      (await uploadShipmentEvidence(app, inventoryToken, declarationId, await imageEvidence()))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await asUser(app, inventoryToken)(
          'DELETE',
          `/shipment-declarations/${declarationId}/discrepancy-evidence/${evidenceId}`,
        )
      ).statusCode,
    ).toBe(409);
  });
  it('nhận video MP4 theo nội dung, giới hạn tối đa ba tệp và không cho upload quá giới hạn', async () => {
    const created = await asUser(app, brandToken)('POST', '/shipment-declarations', {
      payload: {
        fragranceProductId: fx.products[0],
        declaredQuantity: 10,
        declaredBottleVolumeMl: 50,
        expiryDate: '2030-06-30',
      },
    });
    const id = created.json().id;
    const video = await uploadShipmentEvidence(
      app,
      inventoryToken,
      id,
      bmffVideo(),
      'application/octet-stream',
    );
    expect(video.statusCode, video.body).toBe(200);
    expect(video.json().discrepancyEvidence[0]).toMatchObject({
      mediaType: 'VIDEO',
      contentType: 'video/mp4',
    });
    for (let i = 0; i < 2; i++)
      expect(
        (await uploadShipmentEvidence(app, inventoryToken, id, await imageEvidence())).statusCode,
      ).toBe(200);
    const over = await uploadShipmentEvidence(app, inventoryToken, id, await imageEvidence());
    expect(over.statusCode).toBe(400);
    expect(over.json().details.messageKey).toBe('inv.shipmentEvidenceLimit');
  });
});
