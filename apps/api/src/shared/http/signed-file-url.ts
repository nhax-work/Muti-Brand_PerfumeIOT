/**
 * Đường dẫn ký có hạn cho tệp trong kho riêng tư mà thẻ <img> phải mở được (không gửi được Bearer token):
 * ảnh tem lúc mở khóa slot (ADR-0066 mục 4), ảnh CCCD (ADR-0066 mục 7). Cùng cách với đường dẫn bằng chứng
 * camera (ADR-0032): HMAC trên `mục đích:id:hạn`, mỗi mục đích một khóa con nên chữ ký của loại này không
 * mở được tệp loại khác.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SignedFileUrls {
  readonly key: Buffer;
  /** Đường dẫn gốc tương đối với API, ví dụ `/bottle-event-photos`. */
  readonly basePath: string;
}

export function signedFileUrls(
  rootSecret: string,
  purpose: string,
  basePath: string,
): SignedFileUrls {
  return {
    key: createHmac('sha256', rootSecret).update(`signed-file:${purpose}`).digest(),
    basePath,
  };
}

function signature(key: Buffer, id: string, exp: number): string {
  return createHmac('sha256', key).update(`${id}:${exp}`).digest('base64url');
}

/** `id` là phần đường dẫn sau `basePath`, ví dụ `<uuid>` hoặc `<uuid>/front`. */
export function signFile(
  urls: SignedFileUrls,
  id: string,
  now: Date,
  ttlSec: number,
): { url: string; expiresAt: Date } {
  const exp = Math.floor(now.getTime() / 1000) + ttlSec;
  return {
    url: `${urls.basePath}/${id}?exp=${exp}&sig=${signature(urls.key, id, exp)}`,
    expiresAt: new Date(exp * 1000),
  };
}

export function verifyFile(
  urls: SignedFileUrls,
  id: string,
  exp: number,
  sig: string,
  now: Date,
): boolean {
  if (!Number.isInteger(exp) || exp * 1000 < now.getTime()) return false;
  const expected = Buffer.from(signature(urls.key, id, exp));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
