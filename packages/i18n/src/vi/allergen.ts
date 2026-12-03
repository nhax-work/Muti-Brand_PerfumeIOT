/**
 * Tên chất dễ gây dị ứng (ADR-0037 mục 2). Giữ tên quốc tế như trên nhãn mỹ phẩm ở cả hai ngôn ngữ, nên
 * bản tiếng Anh dùng lại đúng đối tượng này. Khóa khớp enum `AllergenCode` của openapi.yaml.
 */
export const allergen = {
  LINALOOL: 'Linalool',
  LIMONENE: 'Limonene',
  CITRONELLOL: 'Citronellol',
  GERANIOL: 'Geraniol',
  CITRAL: 'Citral',
  COUMARIN: 'Coumarin',
  EUGENOL: 'Eugenol',
  CINNAMAL: 'Cinnamal',
  CINNAMYL_ALCOHOL: 'Cinnamyl Alcohol',
  AMYL_CINNAMAL: 'Amyl Cinnamal',
  AMYLCINNAMYL_ALCOHOL: 'Amylcinnamyl Alcohol',
  HEXYL_CINNAMAL: 'Hexyl Cinnamal',
  ISOEUGENOL: 'Isoeugenol',
  HYDROXYCITRONELLAL: 'Hydroxycitronellal',
  FARNESOL: 'Farnesol',
  ALPHA_ISOMETHYL_IONONE: 'Alpha-Isomethyl Ionone',
  BENZYL_ALCOHOL: 'Benzyl Alcohol',
  BENZYL_BENZOATE: 'Benzyl Benzoate',
  BENZYL_CINNAMATE: 'Benzyl Cinnamate',
  BENZYL_SALICYLATE: 'Benzyl Salicylate',
  ANISE_ALCOHOL: 'Anise Alcohol',
  EVERNIA_PRUNASTRI: 'Evernia Prunastri (Oakmoss)',
  EVERNIA_FURFURACEA: 'Evernia Furfuracea (Treemoss)',
  METHYL_2_OCTYNOATE: 'Methyl 2-Octynoate',
  BUTYLPHENYL_METHYLPROPIONAL: 'Butylphenyl Methylpropional (Lilial)',
  HYDROXYISOHEXYL_3_CYCLOHEXENE_CARBOXALDEHYDE:
    'Hydroxyisohexyl 3-Cyclohexene Carboxaldehyde (Lyral)',
} as const;
