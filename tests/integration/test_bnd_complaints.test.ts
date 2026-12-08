/**
 * Phiếu khiếu nại của thương hiệu trên PostgreSQL thật (ADR-0039, FR-BND-12..14):
 *   - Brand Admin mở phiếu, nền tảng nhận thông báo; tài khoản nền tảng không mở thay được;
 *   - trao đổi OPEN ↔ ANSWERED, đóng một lần, phiếu đóng từ chối mọi thao tác (COMPLAINT_CLOSED);
 *   - cô lập: thương hiệu B không thấy, không nhắn, không đóng được phiếu của A (nhóm trọng yếu);
 *   - ràng buộc CSDL giữ bất biến CLOSED ↔ closed_at, closed_by kể cả khi ghi thẳng.
 */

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

interface Message {
  authorSide: 'BRAND' | 'PLATFORM';
  authorName: string | null;
  body: string;
}
interface Complaint {
  id: string;
  complaintNumber: number;
  brandId: string;
  brandName: string;
  status: 'OPEN' | 'ANSWERED' | 'CLOSED';
  closedAt: string | null;
  messages: Message[];
}
interface Page {
  items: Complaint[];
  meta: { total: number };
}

let app: NestFastifyApplication;
let client: pg.Client;
let fx: IsolationFixture;
let ops: PlatformStaff;
let superToken: string;
let brandAToken: string;
let brandBToken: string;
let opsToken: string;

async function notices(type: string, referenceId: string): Promise<[string, string][]> {
  const res = await client.query<{ email: string; channel: string }>(
    `SELECT u.email, n.channel FROM notifications n
       JOIN users u ON u.id = n.recipient_user_id
      WHERE n.type = $1 AND n.reference_id = $2 ORDER BY u.email, n.channel`,
    [type, referenceId],
  );
  return res.rows.map((r) => [r.email, r.channel]);
}

async function openComplaint(subject = 'Máy hay mất kết nối'): Promise<Complaint> {
  const res = await asUser(app, brandAToken)('POST', '/brand-complaints', {
    payload: {
      category: 'MACHINE',
      subject,
      referenceText: 'HD-000123',
      message: 'Slot số 1 không bán được từ chiều qua.',
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Complaint>();
}

beforeAll(async () => {
  client = await openRawClient();
  fx = await seedIsolationFixture(client);
  ops = await seedPlatformStaff(client, fx, 'OPERATIONS_STAFF', [
    'machine.view',
    'report.platform',
  ]);
  app = await createTestApp();
  superToken = (await login(app, fx.superAdminEmail, TEST_PASSWORD)).accessToken;
  brandAToken = (await login(app, fx.brandAdminAEmail, TEST_PASSWORD)).accessToken;
  brandBToken = (await login(app, fx.brandAdminBEmail, TEST_PASSWORD)).accessToken;
  opsToken = (await login(app, ops.email, TEST_PASSWORD)).accessToken;
}, 60_000);

afterAll(async () => {
  await ops.cleanup();
  await cleanupIsolationFixture(client, fx);
  await app.close();
  await client.end();
});

describe('Mở phiếu khiếu nại (FR-BND-12)', () => {
  it('test_FR_BND_12_brand_opens_complaint_and_platform_is_notified', async () => {
    const complaint = await openComplaint();

    expect(complaint.status).toBe('OPEN');
    expect(complaint.brandId).toBe(fx.brandA);
    expect(complaint.complaintNumber).toBeGreaterThan(0);
    expect(complaint.messages).toEqual([
      expect.objectContaining({
        authorSide: 'BRAND',
        body: 'Slot số 1 không bán được từ chiều qua.',
      }),
    ]);

    const recipients = await notices('BRAND_COMPLAINT_OPENED', complaint.id);
    expect(recipients).toContainEqual([fx.superAdminEmail, 'IN_APP']);
    expect(recipients.map(([email]) => email)).not.toContain(fx.brandAdminAEmail);
    expect(recipients.map(([email]) => email)).not.toContain(ops.email);

    const audit = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = 'bnd.complaint.created' AND target_id = $1`,
      [complaint.id],
    );
    expect(audit.rowCount).toBe(1);
  });

  it('test_FR_BND_12_platform_account_cannot_open_complaint', async () => {
    const res = await asUser(app, superToken)('POST', '/brand-complaints', {
      payload: { category: 'OTHER', subject: 'Thử', message: 'Thử' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json<{ code: string }>().code).toBe('FORBIDDEN_SCOPE');
  });

  it('test_FR_BND_12_rejects_blank_subject_and_unknown_category', async () => {
    const call = asUser(app, brandAToken);
    const blank = await call('POST', '/brand-complaints', {
      payload: { category: 'OTHER', subject: '   ', message: 'Nội dung' },
    });
    expect(blank.statusCode).toBe(400);
    const unknown = await call('POST', '/brand-complaints', {
      payload: { category: 'REFUND', subject: 'Tiêu đề', message: 'Nội dung' },
    });
    expect(unknown.statusCode).toBe(400);
  });
});

describe('Trao đổi và đóng phiếu (FR-BND-13)', () => {
  it('test_FR_BND_13_reply_switches_status_and_notifies_other_side', async () => {
    const complaint = await openComplaint('Lệch số chai khi nhận hàng');

    const answered = await asUser(app, superToken)(
      'POST',
      `/brand-complaints/${complaint.id}/messages`,
      { payload: { body: 'Kho đang kiểm lại, sẽ báo trong hôm nay.' } },
    );
    expect(answered.statusCode, answered.body).toBe(200);
    expect(answered.json<Complaint>().status).toBe('ANSWERED');
    expect(await notices('BRAND_COMPLAINT_ANSWERED', complaint.id)).toEqual([
      [fx.brandAdminAEmail, 'EMAIL'],
      [fx.brandAdminAEmail, 'IN_APP'],
    ]);

    // Thương hiệu thấy tin của nền tảng nhưng không thấy tên nhân sự.
    const seenByBrand = await asUser(app, brandAToken)('GET', `/brand-complaints/${complaint.id}`);
    const platformMessage = seenByBrand.json<Complaint>().messages[1]!;
    expect(platformMessage).toMatchObject({ authorSide: 'PLATFORM', authorName: null });
    const seenByPlatform = await asUser(app, superToken)(
      'GET',
      `/brand-complaints/${complaint.id}`,
    );
    expect(seenByPlatform.json<Complaint>().messages[1]!.authorName).not.toBeNull();

    const reopened = await asUser(app, brandAToken)(
      'POST',
      `/brand-complaints/${complaint.id}/messages`,
      { payload: { body: 'Đã gửi thêm ảnh phiếu giao hàng qua email.' } },
    );
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json<Complaint>().status).toBe('OPEN');
    expect(reopened.json<Complaint>().messages).toHaveLength(3);
    expect(await notices('BRAND_COMPLAINT_REPLIED', complaint.id)).toContainEqual([
      fx.superAdminEmail,
      'IN_APP',
    ]);
  });

  it('test_FR_BND_13_closed_complaint_rejects_reply_and_second_close', async () => {
    const complaint = await openComplaint('Hỏi về hợp đồng');
    const url = `/brand-complaints/${complaint.id}`;

    const closed = await asUser(app, superToken)('POST', `${url}/close`);
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json<Complaint>()).toMatchObject({ status: 'CLOSED' });
    expect(closed.json<Complaint>().closedAt).not.toBeNull();
    expect(await notices('BRAND_COMPLAINT_CLOSED', complaint.id)).toEqual([
      [fx.brandAdminAEmail, 'EMAIL'],
      [fx.brandAdminAEmail, 'IN_APP'],
    ]);

    const reply = await asUser(app, brandAToken)('POST', `${url}/messages`, {
      payload: { body: 'Còn một câu nữa' },
    });
    expect(reply.statusCode).toBe(409);
    expect(reply.json<{ code: string }>().code).toBe('COMPLAINT_CLOSED');
    const again = await asUser(app, brandAToken)('POST', `${url}/close`);
    expect(again.statusCode).toBe(409);
    expect(again.json<{ code: string }>().code).toBe('COMPLAINT_CLOSED');

    const audit = await client.query(
      `SELECT 1 FROM audit_logs WHERE action = 'bnd.complaint.closed' AND target_id = $1`,
      [complaint.id],
    );
    expect(audit.rowCount).toBe(1);
  });

  it('test_FR_BND_13_brand_closes_own_complaint_without_notifying_itself', async () => {
    const complaint = await openComplaint('Đã tự xử lý xong');
    const res = await asUser(app, brandAToken)('POST', `/brand-complaints/${complaint.id}/close`);
    expect(res.statusCode).toBe(200);
    expect(res.json<Complaint>().status).toBe('CLOSED');
    expect(await notices('BRAND_COMPLAINT_CLOSED', complaint.id)).toEqual([]);
  });

  it('test_FR_BND_13_db_rejects_closed_without_closer_and_blank_message', async () => {
    const complaint = await openComplaint('Ràng buộc CSDL');
    await expect(
      client.query(`UPDATE brand_complaints SET status = 'CLOSED' WHERE id = $1`, [complaint.id]),
    ).rejects.toThrow(/chk_brand_complaint_closed/);
    await expect(
      client.query(
        `INSERT INTO brand_complaint_messages (complaint_id, author_user_id, author_side, body)
         SELECT $1, created_by, 'BRAND', '   ' FROM brand_complaints WHERE id = $1`,
        [complaint.id],
      ),
    ).rejects.toThrow(/chk_brand_complaint_message_length/);
  });
});

describe('Xem và cô lập phiếu khiếu nại (FR-BND-14)', () => {
  it('test_FR_BND_14_brand_cannot_see_or_act_on_other_brand_complaint', async () => {
    const complaint = await openComplaint('Phiếu riêng của A');
    const asB = asUser(app, brandBToken);

    const list = await asB('GET', `/brand-complaints?brandId=${fx.brandA}&pageSize=200`);
    expect(list.statusCode).toBe(200);
    const page = list.json<Page>();
    expect(page.items.every((c) => c.brandId === fx.brandB)).toBe(true);
    expect(list.body).not.toContain('Phiếu riêng của A');

    for (const [method, path, payload] of [
      ['GET', '', undefined],
      ['POST', '/messages', { body: 'Chen vào' }],
      ['POST', '/close', undefined],
    ] as const) {
      const res = await asB(method, `/brand-complaints/${complaint.id}${path}`, {
        ...(payload ? { payload } : {}),
      });
      expect(res.statusCode, `${method} ${path}`).toBe(403);
      expect(res.json<{ code: string }>().code).toBe('FORBIDDEN_SCOPE');
    }
    const after = await asUser(app, brandAToken)('GET', `/brand-complaints/${complaint.id}`);
    expect(after.json<Complaint>()).toMatchObject({ status: 'OPEN' });
    expect(after.json<Complaint>().messages).toHaveLength(1);
  });

  it('test_FR_BND_14_platform_lists_all_brands_and_filters', async () => {
    const a = await openComplaint('Phiếu A để lọc');
    const b = await asUser(app, brandBToken)('POST', '/brand-complaints', {
      payload: { category: 'PAYOUT', subject: 'Phiếu B để lọc', message: 'Hỏi lịch chi trả' },
    });
    expect(b.statusCode).toBe(201);

    const call = asUser(app, superToken);
    const all = (await call('GET', '/brand-complaints?pageSize=200')).json<Page>();
    const ids = all.items.map((c) => c.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.json<Complaint>().id);

    const onlyB = (
      await call('GET', `/brand-complaints?brandId=${fx.brandB}&pageSize=200`)
    ).json<Page>();
    expect(onlyB.items.length).toBeGreaterThan(0);
    expect(onlyB.items.every((c) => c.brandId === fx.brandB)).toBe(true);

    const payout = (
      await call('GET', '/brand-complaints?category=PAYOUT&status=OPEN')
    ).json<Page>();
    expect(payout.items.map((c) => c.id)).toContain(b.json<Complaint>().id);
    expect(payout.items.map((c) => c.id)).not.toContain(a.id);
  });

  it('test_FR_BND_14_platform_staff_without_brand_manage_is_forbidden', async () => {
    const res = await asUser(app, opsToken)('GET', '/brand-complaints');
    expect(res.statusCode).toBe(403);
  });
});
