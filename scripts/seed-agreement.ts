import 'dotenv/config';
import pg from 'pg';
import { AGREEMENT_V2_VERSION, seedAgreementV2 } from './lib/agreement-v2.js';

const SUPER_ADMIN_ID = '33333333-3333-4333-8333-000000000001';

/** Chỉ nạp hợp đồng khung v2 hiện tại vào CSDL đã có dữ liệu mẫu (ADR-0037 mục 9, ADR-0051). */
async function main() {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is missing');

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await seedAgreementV2(client, SUPER_ADMIN_ID);
    await client.query('COMMIT');
    console.log(`✅ Đã nạp Hợp đồng khung ${AGREEMENT_V2_VERSION} vào CSDL.`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
