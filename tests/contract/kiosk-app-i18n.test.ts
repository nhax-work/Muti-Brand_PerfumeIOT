/**
 * Catalog chữ của ứng dụng kiosk Flutter (ADR-0033) phải khớp `packages/i18n`.
 *
 * Đỏ nghĩa là ai đó sửa `packages/i18n` mà quên `npm run kiosk-app:i18n` — hoặc sửa tay file JSON.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '../../packages/i18n/src/index.js';
import { flatCatalog, KIOSK_APP_I18N_DIR } from '../../scripts/gen-kiosk-app-i18n.js';

describe('catalog chữ của apps/kiosk-app', () => {
  it.each(LOCALES)('%s.json khớp packages/i18n', (locale) => {
    const onDisk = JSON.parse(readFileSync(`${KIOSK_APP_I18N_DIR}/${locale}.json`, 'utf8'));
    expect(onDisk).toEqual(flatCatalog(locale));
  });
});
