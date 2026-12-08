import { describe, expect, it } from 'vitest';
import { skuSuffix, suggestSku } from './sku';

describe('suggestSku', () => {
  it('bỏ dấu, viết hoa, nối bằng gạch và thêm đuôi', () => {
    expect(suggestSku('Hương Đêm Sài Gòn', 'AB23')).toBe('HUONG-DEM-SAI-GON-AB23');
  });

  it('dừng ở ranh giới từ khi tên dài', () => {
    expect(suggestSku('Aurore Soir Eau de Parfum Intense', 'AB23')).toBe('AURORE-SOIR-EAU-DE-AB23');
  });

  it('một từ quá dài thì cắt bớt', () => {
    expect(suggestSku('Supercalifragilisticexpialidocious', 'AB23')).toBe(
      'SUPERCALIFRAGILISTIC-AB23',
    );
  });

  it('tên không có chữ Latin hay số thì dùng tiền tố SP', () => {
    expect(suggestSku('★ ★', 'AB23')).toBe('SP-AB23');
  });
});

describe('skuSuffix', () => {
  it('4 ký tự, không có 0/O/1/I/L', () => {
    expect(skuSuffix(() => 0)).toBe('2222');
    expect(skuSuffix(() => 0.999)).toBe('ZZZZ');
    for (let i = 0; i < 50; i++) expect(skuSuffix()).toMatch(/^[2-9A-HJKMNP-Z]{4}$/);
  });
});
