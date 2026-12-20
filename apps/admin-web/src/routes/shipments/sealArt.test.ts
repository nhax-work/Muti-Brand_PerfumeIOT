import { describe, expect, it } from 'vitest';
import {
  BOTTLE_SEAL,
  clip,
  displaySealCode,
  paginate,
  sealEmblem,
  sealWaves,
  wrapLines,
} from './sealArt';

describe('sealEmblem — hoa văn đối chiếu cuống/dải (ADR-0061)', () => {
  it('cùng mã thì ra cùng hình, kể cả khi viết có gạch hay chữ thường', () => {
    expect(sealEmblem('AB3K7-9XQ2M')).toEqual(sealEmblem('ab3k79xq2m'));
  });

  it('khác mã thì khác hình', () => {
    expect(sealEmblem('AB3K7-9XQ2M')).not.toEqual(sealEmblem('AB3K7-9XQ2N'));
  });

  it('tâm hoa văn nằm trên đường cắt và không tràn quá chiều rộng tem', () => {
    const coords = sealEmblem('N2PDH-G7ZF9')
      .flatMap((s) => [...s.d.matchAll(/(-?\d+\.\d+),(-?\d+\.\d+)/g)])
      .map((m) => [Number(m[1]), Number(m[2])] as const);
    const xs = coords.map(([x]) => x);
    const ys = coords.map(([, y]) => y);
    expect(Math.min(...xs)).toBeLessThan(BOTTLE_SEAL.cut);
    expect(Math.max(...xs)).toBeGreaterThan(BOTTLE_SEAL.cut);
    expect(Math.min(...ys)).toBeGreaterThan(-0.5);
    expect(Math.max(...ys)).toBeLessThan(BOTTLE_SEAL.width + 0.5);
  });

  it('dải sóng quanh mép nắp cũng theo mã tem', () => {
    expect(sealWaves('AB3K79XQ2M')).toEqual(sealWaves('AB3K7-9XQ2M'));
    expect(sealWaves('AB3K79XQ2M')).not.toEqual(sealWaves('ZZ3K79XQ2M'));
  });
});

describe('định dạng chữ trên tem', () => {
  it('displaySealCode chèn gạch cho mã 10 ký tự, giữ nguyên mã đã có gạch', () => {
    expect(displaySealCode('AB3K79XQ2M')).toBe('AB3K7-9XQ2M');
    expect(displaySealCode('AB3K7-9XQ2M')).toBe('AB3K7-9XQ2M');
  });

  it('clip cắt chuỗi dài và thêm dấu …', () => {
    expect(clip('Maison Lumière', 30)).toBe('Maison Lumière');
    expect(clip('abcdefghij', 5)).toBe('abcd…');
  });

  it('wrapLines xuống dòng theo từ, quá số dòng thì kết thúc bằng …', () => {
    expect(wrapLines('12 Nguyễn Thị Minh Khai, P. Đa Kao, Q.1, TP. Hồ Chí Minh', 36, 2)).toEqual([
      '12 Nguyễn Thị Minh Khai, P. Đa Kao,',
      'Q.1, TP. Hồ Chí Minh',
    ]);
    const lines = wrapLines('một hai ba bốn năm sáu bảy tám chín mười', 10, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith('…')).toBe(true);
    expect(lines.every((l) => l.length <= 10)).toBe(true);
  });

  it('paginate chia 16 tem mỗi trang', () => {
    expect(
      paginate(
        Array.from({ length: 24 }, (_, i) => i),
        16,
      ).map((p) => p.length),
    ).toEqual([16, 8]);
  });
});
