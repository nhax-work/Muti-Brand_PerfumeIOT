/**
 * Sinh catalog chữ cho ứng dụng kiosk Flutter (ADR-0033) từ `packages/i18n`.
 *
 *   npm run kiosk-app:i18n
 *
 * `packages/i18n` là nguồn duy nhất cho chuỗi hướng người dùng (NFR-USA-07). Ứng dụng Flutter không
 * đọc được TypeScript, nên catalog được làm phẳng thành `{"<vùng>.<khóa>": "<chuỗi>"}` — cùng dạng
 * khóa với `translate()` và với `details.messageKey` máy chủ trả. Xuất cả catalog chứ không chỉ vùng
 * `kiosk`, vì lỗi máy chủ có thể mang khóa ở bất kỳ vùng nào (`ord.*`, `mch.*`, `ui.*`…).
 *
 * `tests/contract/kiosk-app-i18n.test.ts` báo đỏ nếu quên chạy lại sau khi sửa `packages/i18n`.
 */

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { catalogs, LOCALES, type Locale } from '../packages/i18n/src/index.js';

export const KIOSK_APP_I18N_DIR = 'apps/kiosk-app/assets/i18n';

/** Catalog một ngôn ngữ, làm phẳng thành khóa `<vùng>.<tên>`. */
export function flatCatalog(locale: Locale): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [namespace, entries] of Object.entries(catalogs[locale])) {
    for (const [name, value] of Object.entries(entries as Record<string, string>)) {
      out[`${namespace}.${name}`] = value;
    }
  }
  return out;
}

// Chỉ ghi file khi chạy trực tiếp — test import `flatCatalog` mà không sinh lại file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const locale of LOCALES) {
    writeFileSync(
      `${KIOSK_APP_I18N_DIR}/${locale}.json`,
      JSON.stringify(flatCatalog(locale), null, 2) + '\n',
    );
  }
  console.log(`Đã sinh catalog ${LOCALES.join(', ')} cho apps/kiosk-app.`);
}
