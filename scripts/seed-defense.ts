/**
 * Dữ liệu demo cho buổi hội đồng — chạy NGAY SAU `npm run db:seed` trên CSDL vừa làm sạch.
 *
 *   npm run db:seed:defense                  # dựng kịch bản, giá demo 5.000đ
 *   npm run db:seed:defense -- --real-prices # giữ giá thuê và giá lượt xịt của seed gốc
 *   npm run db:seed:defense -- --check       # chỉ đọc: chờ job của API rồi kiểm kịch bản đã đủ chưa
 *
 * Trên staging không gọi trực tiếp file này mà dùng infra/staging/reset-defense.sh (hoặc
 * scripts/reset-defense.ps1 từ laptop) — script đó sao lưu, làm sạch rồi mới gọi vào đây.
 *
 * Kịch bản, mọi mốc tính theo lúc chạy:
 *
 *   M001 slot 1  Maison Aurore (Aurore Nocturne) — đang thuê, còn khoảng 70 ngày, đã lắp chai, có đơn mẫu.
 *   M001 slot 2  Nhà Hương Việt (Hương Quế Trà Bồng) — như slot 1. Khách mua và xịt trực tiếp trên máy thật.
 *   M001 slot 3-5  trống, mở cho thuê; chai mẫu của seed đã về kho. Dành cho luồng thuê trực tiếp.
 *   M002 slot 1  Maison Aurore — còn 5 ngày là hết hợp đồng, kỳ doanh thu tháng trước chờ chi trả.
 *   M002 slot 2  Nhà Hương Việt — hết hợp đồng hơn 2 ngày, đang ân hạn và phát sinh phí lưu kho.
 *   M002 slot 3-4, M003   trống.
 *
 * Script chỉ đặt dữ liệu gốc (hóa đơn, đơn hàng, các kỳ đã trả xong). Phần còn lại để job của backend tự
 * làm khi API khởi động: ACTIVE → EXPIRING, nhắc hạn, ghi phí ân hạn, chốt kỳ tháng trước. Nhờ vậy số trên
 * màn hình là số hệ thống tính ra, không phải số gõ sẵn; `--check` xác nhận các job đó đã chạy.
 *
 * Mọi bản ghi giao dịch mẫu đều có chữ `MAU` trong mã và nhà cung cấp `mock`, để không ai nhầm với tiền thật.
 */

import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { DEFAULT_LOCALE, translate, type MessageKey } from '@scentstation/i18n';
import pg from 'pg';
import 'dotenv/config';
import { SPEC_CONSTRAINTS } from '../apps/api/src/shared/config/constraints.generated.js';
import { encryptJson, PII_KEY_VERSION } from '../apps/api/src/shared/crypto/pii-cipher.js';

/** Id cố định của scripts/seed.ts. */
const SEED = {
  superAdmin: '33333333-3333-4333-8333-000000000001',
  opsStaff: '33333333-3333-4333-8333-000000000002',
  inventoryStaff: '33333333-3333-4333-8333-000000000003',
} as const;

const VN = 'Asia/Ho_Chi_Minh';
const PACKAGE = 'Gói 3 tháng';
const STORAGE_PLAN = 'Cơ bản';

/** Staging thu tiền PayOS thật, nên giá demo để mức nhỏ nhất mà vẫn chạy đủ luồng. */
const DEMO = {
  rentPerMonth: 5000,
  sprayPrice: 5000,
  graceFeePerDay: 5000,
  storagePlans: { 'Cơ bản': 5000, 'Tiêu chuẩn': 6000, 'Toàn diện': 7000 },
} as const;

interface BrandSetup {
  readonly code: string;
  readonly adminEmail: string;
  /** Kỳ chi trả tháng trước đã trả xong hay để job chốt rồi chờ chuyển khoản. */
  readonly lastMonthPaid: boolean;
  readonly taxCode: string;
  readonly accountNumber: string;
  readonly accountHolder: string;
}

const BRANDS: readonly BrandSetup[] = [
  {
    code: 'MAISON_AURORE',
    adminEmail: 'admin@maison-aurore.local',
    lastMonthPaid: false,
    taxCode: '0300000001',
    accountNumber: '0000000001',
    accountHolder: 'MAISON AURORE (TAI KHOAN MAU)',
  },
  {
    code: 'HUONG_VIET',
    adminEmail: 'admin@huong-viet.local',
    lastMonthPaid: true,
    taxCode: '0300000002',
    accountNumber: '0000000002',
    accountHolder: 'NHA HUONG VIET (TAI KHOAN MAU)',
  },
];

interface Scenario {
  readonly machineSerial: string;
  readonly slotNumber: number;
  readonly brand: BrandSetup;
  readonly sku: string;
  /** Hạn hợp đồng so với lúc chạy (interval của PostgreSQL). */
  readonly endsIn: string;
  readonly status: 'ACTIVE' | 'GRACE';
}

const [MAISON_AURORE, HUONG_VIET] = BRANDS as [BrandSetup, BrandSetup];

const SCENARIOS: readonly Scenario[] = [
  // M001 là máy thật: hai thương hiệu thuê từ khoảng 20 ngày trước, còn xa hạn, để khách mua và xịt ngay.
  {
    machineSerial: 'M001',
    slotNumber: 1,
    brand: MAISON_AURORE,
    sku: 'MA-002',
    endsIn: '70 days',
    status: 'ACTIVE',
  },
  {
    machineSerial: 'M001',
    slotNumber: 2,
    brand: HUONG_VIET,
    sku: 'HV-002',
    endsIn: '70 days',
    status: 'ACTIVE',
  },
  {
    machineSerial: 'M002',
    slotNumber: 1,
    brand: MAISON_AURORE,
    sku: 'MA-001',
    endsIn: '5 days',
    status: 'ACTIVE',
  },
  {
    machineSerial: 'M002',
    slotNumber: 2,
    brand: HUONG_VIET,
    sku: 'HV-001',
    // Dư 2 giờ để luôn là ngày ân hạn thứ ba trong suốt buổi demo, không nhảy ngày giữa chừng.
    endsIn: '-50 hours',
    status: 'GRACE',
  },
];

const { values: flags } = parseArgs({
  options: {
    'real-prices': { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
  },
});

async function main(): Promise<void> {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new Error('Thiếu DATABASE_URL');
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    if (flags.check) {
      await checkScenario(client);
      return;
    }
    const key = payoutAccountKey();
    await client.query('BEGIN');
    try {
      await assertFreshSeed(client);
      await emptyMachine(client, 'M001');
      await assignMachineStaff(client);
      // Thông báo của seed trỏ tới hóa đơn vừa xóa; API sẽ tự sinh thông báo thật.
      await client.query('DELETE FROM notifications');
      if (!flags['real-prices']) await applyDemoPrices(client);
      for (const brand of BRANDS) await verifyBrand(client, brand, key);
      for (const scenario of SCENARIOS) await buildRental(client, scenario);
      // Sau khi có đủ đơn của mọi slot: một thương hiệu thuê nhiều slot vẫn chỉ có một kỳ chi trả mỗi tháng.
      for (const brand of BRANDS) await insertPaidPayouts(client, brand);
      await seedEmptyBottleIssues(client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    console.log(
      'Đã dựng dữ liệu hội đồng: M001 slot 1–2 hai thương hiệu đang thuê, slot 3–5 trống; ' +
        'M002 slot 1 sắp hết hạn, slot 2 ân hạn.',
    );
    console.log('Đã thêm phiếu cấp chai rỗng mẫu và chai PLATFORM theo ADR-0061.');
    console.log('Khởi động API để job chốt kỳ chi trả và ghi phí, rồi chạy lại với --check.');
  } finally {
    await client.end();
  }
}

function payoutAccountKey(): Buffer {
  const key = Buffer.from(process.env['REFUND_ACCOUNT_ENC_KEY'] ?? '', 'base64');
  if (key.length !== 32) {
    throw new Error(
      'REFUND_ACCOUNT_ENC_KEY phải là 32 byte base64 — thiếu thì không lưu được tài khoản nhận tiền, ' +
        'và không demo được bước chi trả.',
    );
  }
  return key;
}

/** Script xóa hóa đơn và thông báo, nên chỉ được chạy trên CSDL vừa seed, chưa ai dùng. */
async function assertFreshSeed(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ orders: number; payments: number; brands: number }>(
    `SELECT (SELECT count(*) FROM orders)::int   AS orders,
            (SELECT count(*) FROM payments)::int AS payments,
            (SELECT count(*) FROM brands)::int   AS brands`,
  );
  const found = rows[0]!;
  if (found.orders > 0 || found.payments > 0 || found.brands !== 2) {
    throw new Error(
      `CSDL không phải bản vừa seed (${found.orders} đơn, ${found.payments} thanh toán, ` +
        `${found.brands} thương hiệu) — dừng, không đổi gì. Hãy làm sạch CSDL rồi chạy db:seed trước.`,
    );
  }
}

/** Đưa máy về trống: bỏ hóa đơn mẫu, chai mẫu về kho, slot mở cho thuê. */
async function emptyMachine(client: pg.Client, serial: string): Promise<void> {
  const slots = `SELECT s.id FROM machine_slots s JOIN machines m ON m.id = s.machine_id
                  WHERE m.serial_number = $1`;
  await client.query(
    `UPDATE bottles SET status = 'IN_STOCK', installed_at = NULL, opened_at = NULL,
                        current_estimated_ml = initial_volume_ml
      WHERE id IN (SELECT active_bottle_id FROM machine_slots WHERE id IN (${slots}))`,
    [serial],
  );
  await client.query(
    `UPDATE machine_slots SET active_bottle_id = NULL, estimated_remaining_ml = 0,
                              estimated_remaining_sprays = 0, status = 'AVAILABLE'
      WHERE id IN (${slots})`,
    [serial],
  );
  const deleted = await client.query<{ checkout_id: string }>(
    `DELETE FROM slot_rentals WHERE slot_id IN (${slots}) RETURNING checkout_id`,
    [serial],
  );
  await client.query('DELETE FROM rental_checkouts WHERE id = ANY($1::uuid[])', [
    deleted.rows.map((r) => r.checkout_id),
  ]);
}

async function applyDemoPrices(client: pg.Client): Promise<void> {
  await client.query('UPDATE machine_slots SET monthly_rent_price = $1, grace_fee_per_day = $2', [
    DEMO.rentPerMonth,
    DEMO.graceFeePerDay,
  ]);
  for (const [name, price] of Object.entries(DEMO.storagePlans)) {
    await client.query('UPDATE storage_plans SET monthly_price = $2 WHERE name = $1', [
      name,
      price,
    ]);
  }
  await client.query('UPDATE fragrance_products SET default_price = $1', [DEMO.sprayPrice]);
}

interface RentalContext {
  readonly slotId: string;
  readonly machineId: string;
  readonly machineName: string;
  readonly brandId: string;
  readonly brandAdminId: string;
  readonly productId: string;
  readonly productName: string;
  readonly rentalId: string;
  readonly invoiceNumber: string;
  readonly endsAt: Date;
}

/** Pháp nhân đã xác minh và tài khoản nhận tiền, để demo được bước chi trả. */
async function verifyBrand(client: pg.Client, brand: BrandSetup, key: Buffer): Promise<void> {
  await client.query(
    `UPDATE brands
        SET tax_code = $2, business_license_number = $2, payout_account_ciphertext = $3,
            payout_account_key_version = $4, legal_verified_at = now() - interval '80 days',
            legal_verified_by = $5
      WHERE code = $1`,
    [
      brand.code,
      brand.taxCode,
      encryptJson(key, {
        bankCode: 'VCB',
        accountNumber: brand.accountNumber,
        accountHolder: brand.accountHolder,
      }),
      PII_KEY_VERSION,
      SEED.superAdmin,
    ],
  );
}

async function buildRental(client: pg.Client, s: Scenario): Promise<void> {
  const rental = await insertRental(client, s);
  await insertOrders(client, rental);
  await installBottle(client, s, rental);
  if (s.status === 'GRACE') await insertExpiryNotices(client, s, rental);
}

/** Phiên thanh toán đã trả và hóa đơn gói 3 tháng, chụp giá đúng công thức FR-SLT-33, FR-SLT-36. */
async function insertRental(client: pg.Client, s: Scenario): Promise<RentalContext> {
  const { rows } = await client.query<RentalContext & { checkoutId: string }>(
    `WITH src AS (
       SELECT ms.id AS slot_id, m.id AS machine_id, m.display_name AS machine_name,
              b.id AS brand_id, u.id AS brand_admin_id, p.id AS product_id, p.name AS product_name,
              p.default_price, ms.monthly_rent_price, ms.grace_fee_per_day,
              pk.id AS package_id, pk.duration_months, pk.discount_percent,
              sp.id AS plan_id, sp.monthly_price, sp.coverage_percent, sp.coverage_cap,
              (ms.monthly_rent_price * pk.duration_months * (1 - pk.discount_percent / 100))::numeric(19, 4) AS rent,
              (sp.monthly_price * pk.duration_months)::numeric(19, 4) AS storage,
              now() + $5::interval AS ends_at,
              now() + $5::interval - pk.duration_months * interval '1 month' AS starts_at
         FROM machine_slots ms
         JOIN machines m ON m.id = ms.machine_id AND m.serial_number = $11
         JOIN brands b ON b.code = $2
         JOIN users u ON u.email = $3 AND u.brand_id = b.id
         JOIN fragrance_products p ON p.sku = $4 AND p.brand_id = b.id
         JOIN rental_packages pk ON pk.name = $6
         JOIN storage_plans sp ON sp.name = $7
        WHERE ms.slot_number = $1
     ), checkout AS (
       INSERT INTO rental_checkouts (brand_id, total_amount, hold_expires_at, paid_at, created_by, created_at)
       SELECT brand_id, rent + storage, starts_at - interval '2 days' + $8 * interval '1 minute',
              starts_at - interval '2 days' + interval '3 minutes', brand_admin_id,
              starts_at - interval '2 days'
         FROM src
       RETURNING id, paid_at
     ), rental AS (
       INSERT INTO slot_rentals (slot_id, brand_id, fragrance_product_id, product_assigned_at, status,
                                 starts_at, ends_at, grace_ends_at, price_per_spray, created_by, created_at,
                                 invoice_number, rental_package_id, storage_plan_id, duration_months,
                                 monthly_rent_price, discount_percent, storage_monthly_price,
                                 storage_coverage_percent, storage_coverage_cap, rent_amount,
                                 storage_amount, total_amount, paid_at, checkout_id, grace_fee_per_day)
       SELECT slot_id, brand_id, product_id, c.paid_at + interval '1 hour', $9::slot_rental_status,
              starts_at, ends_at,
              CASE WHEN $9 = 'GRACE' THEN ends_at + $10 * interval '24 hours' END,
              default_price, brand_admin_id, starts_at - interval '2 days',
              -- MAU + số máy + số slot (M002 slot 1 → MAU201): không trùng giữa các máy.
              'HD-' || to_char(c.paid_at AT TIME ZONE '${VN}', 'YYYYMMDD') || '-MAU'
                    || right($11, 1) || lpad($1::text, 2, '0'),
              package_id, plan_id, duration_months, monthly_rent_price, discount_percent, monthly_price,
              coverage_percent, coverage_cap, rent, storage, rent + storage, c.paid_at, c.id,
              grace_fee_per_day
         FROM src, checkout c
       RETURNING id, invoice_number, checkout_id
     )
     SELECT src.slot_id AS "slotId", src.machine_id AS "machineId", src.machine_name AS "machineName",
            src.brand_id AS "brandId", src.brand_admin_id AS "brandAdminId",
            src.product_id AS "productId", src.product_name AS "productName", src.ends_at AS "endsAt",
            r.id AS "rentalId", r.invoice_number AS "invoiceNumber", r.checkout_id AS "checkoutId"
       FROM src, rental r`,
    [
      s.slotNumber,
      s.brand.code,
      s.brand.adminEmail,
      s.sku,
      s.endsIn,
      PACKAGE,
      STORAGE_PLAN,
      SPEC_CONSTRAINTS.RENTAL_CHECKOUT_HOLD_MIN,
      s.status,
      SPEC_CONSTRAINTS.GRACE_PERIOD_DEFAULT_DAYS,
      s.machineSerial,
    ],
  );
  const rental = rows[0];
  if (!rental) {
    throw new Error(
      `Không tìm thấy slot ${s.slotNumber} của ${s.machineSerial} hoặc dữ liệu seed cho ${s.sku}`,
    );
  }
  await client.query(
    `INSERT INTO payments (brand_id, rental_checkout_id, provider, provider_transaction_id, provider_reference,
                           amount, currency, status, raw_response, paid_at, created_at)
     SELECT brand_id, id, 'mock', 'MAU-' || id, 'MAU-' || id, total_amount, currency, 'SUCCEEDED',
            '{"sample": true}', paid_at, created_at
       FROM rental_checkouts WHERE id = $1`,
    [rental.checkoutId],
  );
  return rental;
}

/**
 * 1–4 đơn mỗi ngày, 09:00–20:59 giờ Việt Nam, từ lúc lắp chai tới hiện tại; khoảng 1/25 đơn khách không bấm
 * nút. Số lượng lấy từ hàm băm của ngày chứ không ngẫu nhiên, nên chạy lại trong ngày cho cùng kết quả.
 */
async function insertOrders(client: pg.Client, r: RentalContext): Promise<void> {
  await client.query('DROP TABLE IF EXISTS sample_orders');
  await client.query(
    `CREATE TEMP TABLE sample_orders AS
     WITH rental AS (SELECT * FROM slot_rentals WHERE id = '${r.rentalId}'),
     days AS (
       SELECT day::date AS day
         FROM rental, generate_series((starts_at AT TIME ZONE '${VN}')::date::timestamp,
                                      (now() AT TIME ZONE '${VN}')::date::timestamp, interval '1 day') day
     ), slots AS (
       SELECT day, k, hashtext('${r.invoiceNumber.slice(-6)}' || day || '/' || k)::bigint & 2147483647 AS h
         FROM days, generate_series(
           1, 1 + ((hashtext('${r.invoiceNumber.slice(-6)}' || day)::bigint & 2147483647) % 4)::int) k
     ), timed AS (
       SELECT (day + time '09:00' + (h % 43200) * interval '1 second') AT TIME ZONE '${VN}' AS at, h
         FROM slots
     )
     SELECT gen_random_uuid() AS id, gen_random_uuid() AS command_id,
            row_number() OVER (ORDER BY at, h) AS n, at, (h / 43200) % 25 = 0 AS forfeited
       FROM timed, rental
      WHERE at > starts_at AND at < now() - interval '10 minutes'`,
  );
  // Mốc kết thúc: đã xịt sau 30 giây; không bấm thì hết giờ chờ, tính từ lúc đèn sáng (giây 22).
  const done = `o.at + CASE WHEN o.forfeited THEN 22 + ${SPEC_CONSTRAINTS.DISPENSE_PRESS_WINDOW_SEC}
                            ELSE 30 END * interval '1 second'`;
  const from = `FROM sample_orders o, slot_rentals r WHERE r.id = $1`;

  await client.query(
    `INSERT INTO orders (id, brand_id, slot_rental_id, revenue_owner, machine_id, slot_id,
                         fragrance_product_id, product_name_snapshot, amount, currency, status,
                         payment_reference, idempotency_key, expires_at, paid_at, dispensed_at,
                         failure_code, created_at, updated_at)
     SELECT o.id, r.brand_id, r.id, 'BRAND', $2, r.slot_id, r.fragrance_product_id, $3, r.price_per_spray,
            r.currency, (CASE WHEN o.forfeited THEN 'FORFEITED' ELSE 'DISPENSED' END)::order_status,
            'ORD-' || to_char(o.at AT TIME ZONE '${VN}', 'YYYYMMDD') || '-MAU'
                   || right(r.invoice_number, 3) || lpad(o.n::text, 4, '0'),
            'sample-' || o.id, o.at + ${SPEC_CONSTRAINTS.ORDER_PAYMENT_TTL_SEC} * interval '1 second',
            o.at + interval '20 seconds', CASE WHEN NOT o.forfeited THEN ${done} END,
            CASE WHEN o.forfeited THEN 'PRESS_TIMEOUT' END, o.at, ${done}
       ${from}`,
    [r.rentalId, r.machineId, r.productName],
  );
  await client.query(
    `INSERT INTO payments (brand_id, order_id, provider, provider_transaction_id, provider_reference,
                           amount, currency, status, raw_response, paid_at, created_at)
     SELECT r.brand_id, o.id, 'mock', 'MAU-' || o.id, 'MAU-' || o.id, r.price_per_spray, r.currency,
            'SUCCEEDED', '{"sample": true}', o.at + interval '20 seconds', o.at
       ${from}`,
    [r.rentalId],
  );
  await client.query(
    `INSERT INTO order_status_histories (brand_id, order_id, from_status, to_status, reason, metadata,
                                         actor_type, occurred_at)
     SELECT r.brand_id, o.id, h.f::order_status, h.t::order_status, h.reason, '{"sample": true}', h.actor, h.at
       FROM sample_orders o
       JOIN slot_rentals r ON r.id = $1
      CROSS JOIN LATERAL (VALUES
        (NULL, 'CREATED', 'ORDER_CREATED', 'SYSTEM', o.at),
        ('CREATED', 'PENDING_PAYMENT', 'PAYMENT_REQUESTED', 'SYSTEM', o.at + interval '1 second'),
        ('PENDING_PAYMENT', 'PAID', 'PAYMENT_CONFIRMED', 'PAYMENT_PROVIDER', o.at + interval '20 seconds'),
        ('PAID', 'DISPENSE_REQUESTED', 'DISPENSE_REQUESTED', 'SYSTEM', o.at + interval '21 seconds'),
        ('DISPENSE_REQUESTED', CASE WHEN o.forfeited THEN 'FORFEITED' ELSE 'DISPENSED' END,
         CASE WHEN o.forfeited THEN 'PRESS_TIMEOUT' ELSE 'DISPENSE_CONFIRMED' END, 'DEVICE', ${done})
      ) h(f, t, reason, actor, at)`,
    [r.rentalId],
  );
  await client.query(
    `INSERT INTO dispense_commands (id, brand_id, order_id, machine_id, slot_id, command_type, command_token,
                                    signature, status, expires_at, sent_at, acknowledged_at, completed_at,
                                    created_at)
     SELECT o.command_id, r.brand_id, o.id, $2, r.slot_id, 'CUSTOMER', 'MAU-' || o.command_id, 'SAMPLE',
            (CASE WHEN o.forfeited THEN 'REJECTED' ELSE 'SUCCEEDED' END)::command_status,
            o.at + (21 + ${SPEC_CONSTRAINTS.DISPENSE_CMD_TTL_SEC}) * interval '1 second',
            o.at + interval '21 seconds', o.at + interval '22 seconds', ${done}, o.at + interval '21 seconds'
       ${from}`,
    [r.rentalId, r.machineId],
  );
  await client.query(
    `INSERT INTO dispense_results (brand_id, command_id, success, result_code, failure_code, executed_at,
                                   received_at, raw_payload)
     SELECT r.brand_id, o.command_id, NOT o.forfeited, CASE WHEN NOT o.forfeited THEN 'OK' END,
            CASE WHEN o.forfeited THEN 'PRESS_TIMEOUT' END, ${done}, ${done}, '{"sample": true}'
       ${from}`,
    [r.rentalId],
  );
  // Mỗi đơn một lượt chọn, cứ hai đơn thêm một lượt xem rồi bỏ — để xếp hạng mức quan tâm không rỗng.
  await client.query(
    `INSERT INTO kiosk_interaction_events (event_id, event_type, brand_id, slot_rental_id, machine_id, slot_id,
                                           fragrance_product_id, kiosk_session_id, occurred_at, received_at)
     SELECT 'sample-' || o.id || '-' || k, 'PRODUCT_SELECTED', r.brand_id, r.id, $2, r.slot_id,
            r.fragrance_product_id, gen_random_uuid(), o.at - k * interval '90 seconds',
            o.at - k * interval '90 seconds'
       FROM sample_orders o
       JOIN slot_rentals r ON r.id = $1
      CROSS JOIN LATERAL generate_series(1, CASE WHEN o.n % 2 = 0 THEN 2 ELSE 1 END) k`,
    [r.rentalId, r.machineId],
  );
}

/** Bảng chữ Crockford base32, cùng quy ước với apps/api/src/modules/inv/seal-code.ts. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Lô đã duyệt → phiếu chiết hai chai gốc → chai nền tảng 100 ml đang lắp, trừ dần theo số lượt đã xịt. */
async function installBottle(client: pg.Client, s: Scenario, r: RentalContext): Promise<void> {
  const volume = 100;
  const sealCode = [...randomBytes(10)].map((b) => CROCKFORD[b & 31]).join('');
  const batch = await client.query<{ id: string }>(
    `INSERT INTO inventory_batches (brand_id, fragrance_product_id, batch_number, received_at, expires_at,
                                    quantity_received, created_by, authenticity_status,
                                    authenticity_document_url, authenticity_document_type,
                                    authenticity_submitted_by, authenticity_submitted_at,
                                    authenticity_verified_by, authenticity_verified_at)
     SELECT r.brand_id, r.fragrance_product_id, 'LOT-' || $2 || '-' || $6, r.starts_at - interval '1 day',
            now() + interval '18 months', 2, $3, 'APPROVED', 'https://example.com/docs/coo-mau.pdf',
            'CERTIFICATE_OF_ORIGIN', $4, r.starts_at - interval '20 hours', $5,
            r.starts_at - interval '10 hours'
       FROM slot_rentals r WHERE r.id = $1
     RETURNING id`,
    [r.rentalId, s.sku, SEED.inventoryStaff, r.brandAdminId, SEED.superAdmin, s.machineSerial],
  );
  const batchId = batch.rows[0]!.id;
  // ADR-0061: chai PLATFORM tạo trực tiếp khi tiếp nhận lô brand tự chiết (decant_session_id = NULL).
  const bottle = await client.query<{ id: string }>(
    `INSERT INTO bottles (brand_id, batch_id, fragrance_product_id, identifier, kind, status,
                          initial_volume_ml, current_estimated_ml, opened_at, installed_at, expires_at,
                          seal_code)
     SELECT r.brand_id, $2, r.fragrance_product_id, $3 || '-' || $6 || '-P001', 'PLATFORM', 'INSTALLED', $4,
            $4 - ms.calibrated_dosage_ml
                 * (SELECT count(*) FROM orders o WHERE o.slot_rental_id = r.id AND o.status = 'DISPENSED'),
            r.starts_at, r.starts_at, now() + interval '18 months', $5
       FROM slot_rentals r JOIN machine_slots ms ON ms.id = r.slot_id WHERE r.id = $1
     RETURNING id`,
    [r.rentalId, batchId, s.sku, volume, sealCode, s.machineSerial],
  );
  await client.query(
    `UPDATE machine_slots ms
        SET active_bottle_id = b.id, estimated_remaining_ml = b.current_estimated_ml,
            estimated_remaining_sprays = floor(b.current_estimated_ml / ms.calibrated_dosage_ml)
       FROM bottles b WHERE b.id = $2 AND ms.id = $1`,
    [r.slotId, bottle.rows[0]!.id],
  );
}

/** ADR-0061: thêm phiếu cấp chai nền tảng rỗng mẫu để demo. */
async function seedEmptyBottleIssues(client: pg.Client): Promise<void> {
  await client.query(
    `INSERT INTO empty_bottle_issues (brand_id, requested_quantity, status, notes, requested_by)
     SELECT b.id, 10, 'REQUESTED', 'Cấp chai rỗng đợt mới cho chiến dịch tháng này', u.id
       FROM brands b
       JOIN users u ON u.brand_id = b.id
      WHERE b.code = 'MAISON_AURORE'
      LIMIT 1`,
  );
  await client.query(
    `INSERT INTO empty_bottle_issues
       (brand_id, requested_quantity, issued_quantity, status, notes, requested_by, issued_by, issued_at)
     SELECT b.id, 5, 5, 'ISSUED', 'Đã gửi chuyển phát nhanh', u.id, $1, now() - interval '2 hours'
       FROM brands b
       JOIN users u ON u.brand_id = b.id
      WHERE b.code = 'HUONG_VIET'
      LIMIT 1`,
    [SEED.inventoryStaff],
  );
}

/**
 * Các kỳ cũ đã chuyển khoản xong. Kỳ tháng trước của thương hiệu còn chờ chi trả thì KHÔNG tạo ở đây: job
 * refreshPayouts tự cộng đơn, chốt CONFIRMED và gửi thông báo khi API khởi động (FR-SLT-52).
 */
async function insertPaidPayouts(client: pg.Client, brand: BrandSetup): Promise<void> {
  await client.query(
    `INSERT INTO brand_payouts (brand_id, period_month, status, order_count, amount, confirmed_at, paid_at,
                                paid_by, transfer_reference)
     SELECT brand_id, month, 'PAID', orders, amount, least(closed_at + interval '5 minutes', now()),
            least(closed_at + interval '2 days 10 hours', now()), $2,
            'MAU-CK-' || to_char(month, 'YYYYMM')
       FROM (SELECT brand_id, month, count(*) AS orders, sum(amount) AS amount,
                    (month + interval '1 month') AT TIME ZONE '${VN}' AS closed_at
               FROM (SELECT o.*, date_trunc('month', o.paid_at AT TIME ZONE '${VN}')::date AS month
                       FROM orders o JOIN brands b ON b.id = o.brand_id
                      WHERE b.code = $1 AND o.status IN ('DISPENSED', 'FORFEITED')) o
              GROUP BY brand_id, month) p
      WHERE month < date_trunc('month', now() AT TIME ZONE '${VN}') - $3 * interval '1 month'`,
    [brand.code, SEED.superAdmin, brand.lastMonthPaid ? 0 : 1],
  );
}

/** Nhắc hạn T-7, T-3 và báo vào ân hạn, đúng mốc đã qua. Job không gửi bù cho hóa đơn đã ở GRACE. */
async function insertExpiryNotices(
  client: pg.Client,
  s: Scenario,
  r: RentalContext,
): Promise<void> {
  const DAY = 24 * 60 * 60 * 1000;
  const vnDate = (d: Date) => d.toLocaleDateString('vi-VN', { timeZone: VN });
  const expiring = {
    expiryDate: vnDate(r.endsAt),
    invoices: `${r.invoiceNumber} [Máy: ${r.machineName}, Slot #${s.slotNumber}, SP: ${r.productName}]`,
    actionLinks: `Hóa đơn ${r.invoiceNumber}: Gia hạn hoặc báo không gia hạn tại /rentals/${r.rentalId}`,
  };
  const grace = {
    invoiceNumber: r.invoiceNumber,
    startsAt: vnDate(r.endsAt),
    graceEndsAt: vnDate(
      new Date(r.endsAt.getTime() + SPEC_CONSTRAINTS.GRACE_PERIOD_DEFAULT_DAYS * DAY),
    ),
  };
  const noticeRef = (code: string) =>
    `EXPIRING_${code}_${r.brandId}_${r.endsAt.toISOString().slice(0, 10)}`;
  const notices = [
    ['RENTAL_EXPIRING_T7', 'slt.rentalExpiringT7', expiring, noticeRef('T7'), -7 * DAY],
    ['RENTAL_EXPIRING_T3', 'slt.rentalExpiringT3', expiring, noticeRef('T3'), -3 * DAY],
    ['RENTAL_GRACE_ENTERED', 'slt.rentalGraceEntered', grace, `GRACE_${r.rentalId}`, 0],
  ] as const;
  for (const [type, keyPrefix, params, referenceId, offset] of notices) {
    const at = new Date(r.endsAt.getTime() + offset);
    await client.query(
      `INSERT INTO notifications (brand_id, recipient_user_id, type, channel, subject, content, status,
                                  sent_at, created_at, reference_id)
       VALUES ($1, $2, $3, 'IN_APP', $4, $5, 'SENT', $6, $6, $7)`,
      [
        r.brandId,
        r.brandAdminId,
        type,
        translate(DEFAULT_LOCALE, `${keyPrefix}Subject` as MessageKey, params),
        translate(DEFAULT_LOCALE, `${keyPrefix}Content` as MessageKey, params),
        at,
        referenceId,
      ],
    );
  }
}

/**
 * ADR-0068: nhân viên vận hành và nhân viên kho chỉ thấy máy mình phụ trách. Hai tài khoản mẫu của seed phụ trách
 * mọi máy còn trống người, để hội đồng đăng nhập bằng tài khoản nhân viên vẫn thấy M001 và M002.
 */
async function assignMachineStaff(client: pg.Client): Promise<void> {
  await client.query(
    `UPDATE machines
        SET operations_staff_id = coalesce(operations_staff_id, $1),
            inventory_staff_id = coalesce(inventory_staff_id, $2)
      WHERE decommissioned_at IS NULL`,
    [SEED.opsStaff, SEED.inventoryStaff],
  );
}

// -----------------------------------------------------------------------------------
// --check
// -----------------------------------------------------------------------------------

const CHECK_TIMEOUT_MS = 150_000;
const CHECK_INTERVAL_MS = 5_000;

/** Mỗi dòng một điều kiện của kịch bản; điều kiện do job làm thì chờ tới khi đạt hoặc hết giờ. */
const CHECKS: readonly (readonly [label: string, sql: string])[] = [
  [
    'M001, M002: có nhân viên vận hành và nhân viên kho phụ trách (ADR-0068)',
    `SELECT count(*) = 2 AND bool_and(m.operations_staff_id IS NOT NULL
                                       AND m.inventory_staff_id IS NOT NULL) AS ok
       FROM machines m WHERE m.serial_number IN ('M001', 'M002')`,
  ],
  [
    'M001 slot 1–2: hai thương hiệu đang thuê (ACTIVE), đã lắp chai',
    `SELECT count(DISTINCT r.brand_id) = 2 AND count(*) = 2 AS ok
       FROM slot_rentals r JOIN machine_slots s ON s.id = r.slot_id
       JOIN machines m ON m.id = s.machine_id
      WHERE m.serial_number = 'M001' AND s.slot_number IN (1, 2) AND r.status = 'ACTIVE'
        AND r.fragrance_product_id IS NOT NULL AND s.active_bottle_id IS NOT NULL`,
  ],
  [
    'M001 slot 3–5: trống, mở cho thuê, không hóa đơn, không chai',
    `SELECT count(*) = 3 AND bool_and(s.status = 'AVAILABLE' AND s.active_bottle_id IS NULL
            AND s.monthly_rent_price IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM slot_rentals r WHERE r.slot_id = s.id)) AS ok
       FROM machine_slots s JOIN machines m ON m.id = s.machine_id
      WHERE m.serial_number = 'M001' AND s.slot_number IN (3, 4, 5)`,
  ],
  [
    'M002 slot 1: hợp đồng sắp hết hạn (EXPIRING)',
    `SELECT count(*) = 1 AS ok FROM slot_rentals r JOIN machine_slots s ON s.id = r.slot_id
       JOIN machines m ON m.id = s.machine_id
      WHERE m.serial_number = 'M002' AND s.slot_number = 1 AND r.status = 'EXPIRING' AND r.ends_at > now()`,
  ],
  [
    'M002 slot 1: kỳ doanh thu tháng trước đã chốt, chờ chi trả (CONFIRMED)',
    `SELECT count(*) = 1 AS ok FROM brand_payouts p JOIN brands b ON b.id = p.brand_id
      WHERE b.code = 'MAISON_AURORE' AND p.status = 'CONFIRMED' AND p.amount > 0
        AND p.period_month = date_trunc('month', now() AT TIME ZONE '${VN}') - interval '1 month'`,
  ],
  [
    'Hai thương hiệu đã xác minh pháp nhân và có tài khoản nhận tiền',
    `SELECT count(*) = 2 AS ok FROM brands
      WHERE code IN ('MAISON_AURORE', 'HUONG_VIET') AND legal_verified_at IS NOT NULL
        AND payout_account_ciphertext IS NOT NULL`,
  ],
  [
    'M002 slot 2: đang ân hạn (GRACE), chưa tới hạn thanh lý',
    `SELECT count(*) = 1 AS ok FROM slot_rentals r JOIN machine_slots s ON s.id = r.slot_id
       JOIN machines m ON m.id = s.machine_id
      WHERE m.serial_number = 'M002' AND s.slot_number = 2 AND r.status = 'GRACE' AND r.grace_ends_at > now()`,
  ],
  [
    'M002 slot 2: đã ghi phí lưu kho ân hạn',
    `SELECT count(*) > 0 AS ok FROM rental_grace_fees f JOIN slot_rentals r ON r.id = f.slot_rental_id
       JOIN machine_slots s ON s.id = r.slot_id JOIN machines m ON m.id = s.machine_id
      WHERE m.serial_number = 'M002' AND s.slot_number = 2 AND f.waived_at IS NULL AND f.amount > 0`,
  ],
];

async function checkScenario(client: pg.Client): Promise<void> {
  const deadline = Date.now() + CHECK_TIMEOUT_MS;
  let results: { label: string; ok: boolean }[] = [];
  for (;;) {
    results = [];
    for (const [label, sql] of CHECKS) {
      const { rows } = await client.query<{ ok: boolean | null }>(sql);
      results.push({ label, ok: rows[0]?.ok === true });
    }
    if (results.every((r) => r.ok) || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS));
  }
  for (const { label, ok } of results) console.log(`${ok ? '✅' : '❌'} ${label}`);

  const rentals = await client.query<Record<string, string>>(
    `SELECT m.serial_number || ' slot ' || s.slot_number AS "Vị trí", b.name AS "Thương hiệu",
            r.invoice_number AS "Hóa đơn", r.status AS "Trạng thái",
            to_char(r.ends_at AT TIME ZONE '${VN}', 'DD/MM/YYYY HH24:MI') AS "Hết hạn",
            coalesce(to_char(r.grace_ends_at AT TIME ZONE '${VN}', 'DD/MM/YYYY HH24:MI'), '') AS "Hết ân hạn",
            (SELECT count(*) || ' × ' || coalesce(max(f.amount), 0)::int || 'đ' FROM rental_grace_fees f
              WHERE f.slot_rental_id = r.id) AS "Phí ân hạn"
       FROM slot_rentals r JOIN machine_slots s ON s.id = r.slot_id JOIN machines m ON m.id = s.machine_id
       JOIN brands b ON b.id = r.brand_id ORDER BY 1`,
  );
  console.table(rentals.rows);
  const payouts = await client.query<Record<string, string>>(
    `SELECT b.name AS "Thương hiệu", to_char(p.period_month, 'MM/YYYY') AS "Kỳ", p.status AS "Trạng thái",
            p.order_count AS "Số đơn", p.amount::int AS "Doanh thu", p.grace_fee_amount::int AS "Phí đã trừ"
       FROM brand_payouts p JOIN brands b ON b.id = p.brand_id ORDER BY b.name, p.period_month`,
  );
  console.table(payouts.rows);
  const seals = await client.query<Record<string, string>>(
    `SELECT b.identifier AS "Mã chai", b.kind AS "Loại", b.status AS "Trạng thái", b.seal_code AS "Mã tem demo"
       FROM bottles b WHERE b.seal_code IS NOT NULL ORDER BY b.identifier LIMIT 20`,
  );
  console.table(seals.rows);

  if (results.some((r) => !r.ok)) {
    console.log(
      'Kịch bản chưa đủ: chưa chạy script dựng dữ liệu, hoặc API chưa chạy xong các job.',
    );
    process.exitCode = 1;
  }
}

await main();
