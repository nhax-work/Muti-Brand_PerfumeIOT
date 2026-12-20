/**
 * Mã tem niêm phong của chai nền tảng (ADR-0038 mục 5.3): 10 ký tự Crockford base32 (50 bit ngẫu nhiên),
 * hiển thị `XXXXX-XXXXX`, lưu không dấu gạch. Nhập lại thì bỏ dấu gạch, khoảng trắng, không phân biệt hoa
 * thường, và đọc I, L thành 1, O thành 0 như Crockford quy định — những ký tự đó không bao giờ được in.
 */

import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 10;
const GROUP = 5;

/** Mỗi byte lấy 5 bit thấp: 256 chia hết cho 32 nên mọi ký tự đều đồng xác suất. */
export function generateSealCode(): string {
  const bytes = randomBytes(LENGTH);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte & 31];
  return code;
}

/** `ab3k7-9xq2m` → `AB3K79XQ2M`; ký tự ngoài bảng chữ thì giữ nguyên để so sánh trượt. */
export function normalizeSealCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0');
}

export function formatSealCode(code: string): string {
  return code.length === LENGTH ? `${code.slice(0, GROUP)}-${code.slice(GROUP)}` : code;
}
