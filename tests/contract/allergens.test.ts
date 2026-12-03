/**
 * 26 chất dễ gây dị ứng (ADR-0037 mục 2) khai ở ba nơi: openapi.yaml (hợp đồng), API (kiểm đầu vào) và
 * packages/i18n (tên hiển thị trên web, kiosk web và app kiosk). Lệch một mã là có chất khai được mà
 * không hiện, hoặc chọn được mà không lưu được.
 */

import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { ALLERGEN_CODES } from '../../apps/api/src/modules/prd/allergens.js';
import { catalogs } from '../../packages/i18n/src/index.js';

const openapi = load(readFileSync('spec/contracts/openapi.yaml', 'utf8')) as {
  components: { schemas: { AllergenCode: { enum: string[] } } };
};

describe('danh sách chất dễ gây dị ứng (FR-PRD-07)', () => {
  it('test_FR_PRD_07_allergen_codes_match — openapi, API và i18n cùng 26 mã, đúng thứ tự', () => {
    expect(ALLERGEN_CODES).toHaveLength(26);
    expect(new Set(ALLERGEN_CODES).size).toBe(26);
    expect(openapi.components.schemas.AllergenCode.enum).toEqual([...ALLERGEN_CODES]);
    expect(Object.keys(catalogs.vi.allergen)).toEqual([...ALLERGEN_CODES]);
  });

  it('test_FR_PRD_07_allergen_names_international — tên chất giống nhau ở hai ngôn ngữ', () => {
    expect(catalogs.en.allergen).toEqual(catalogs.vi.allergen);
  });
});
