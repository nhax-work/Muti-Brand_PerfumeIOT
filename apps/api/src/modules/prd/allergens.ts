/**
 * 26 chất hương liệu dễ gây dị ứng phải ghi nhãn theo danh sách EU ban đầu (ADR-0037 mục 2). Nhóm giữ cả
 * Lilial (`BUTYLPHENYL_METHYLPROPIONAL`) và Lyral (`HYDROXYISOHEXYL_3_CYCLOHEXENE_CARBOXALDEHYDE`) dù EU
 * đã cấm, để thương hiệu khai đúng nếu sản phẩm có. Có trong danh sách không có nghĩa là được phép dùng.
 *
 * Khớp enum `AllergenCode` của openapi.yaml và vùng `allergen` của packages/i18n —
 * `tests/contract/allergens.test.ts` kiểm cả ba.
 */
export const ALLERGEN_CODES = [
  'LINALOOL',
  'LIMONENE',
  'CITRONELLOL',
  'GERANIOL',
  'CITRAL',
  'COUMARIN',
  'EUGENOL',
  'CINNAMAL',
  'CINNAMYL_ALCOHOL',
  'AMYL_CINNAMAL',
  'AMYLCINNAMYL_ALCOHOL',
  'HEXYL_CINNAMAL',
  'ISOEUGENOL',
  'HYDROXYCITRONELLAL',
  'FARNESOL',
  'ALPHA_ISOMETHYL_IONONE',
  'BENZYL_ALCOHOL',
  'BENZYL_BENZOATE',
  'BENZYL_CINNAMATE',
  'BENZYL_SALICYLATE',
  'ANISE_ALCOHOL',
  'EVERNIA_PRUNASTRI',
  'EVERNIA_FURFURACEA',
  'METHYL_2_OCTYNOATE',
  'BUTYLPHENYL_METHYLPROPIONAL',
  'HYDROXYISOHEXYL_3_CYCLOHEXENE_CARBOXALDEHYDE',
] as const;

export type AllergenCode = (typeof ALLERGEN_CODES)[number];

/** `varchar(500)` ở CSDL, `maxLength` ở openapi.yaml. */
export const OTHER_ALLERGENS_MAX_LENGTH = 500;
