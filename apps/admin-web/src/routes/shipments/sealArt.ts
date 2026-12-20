/**
 * Hình in trên tem niêm phong chai do brand tự chiết (ADR-0061): hoa văn mờ vắt qua đường cắt giữa cuống
 * và dải dán chai, và dải sóng quanh mép nắp. Mọi hình đều sinh từ mã tem nên in lại ra đúng hình cũ, và hai
 * tem khác mã thì khác hình — khi brand ướm cuống vào dải trên chai trả về, hoa văn lệch là sai chai.
 *
 * Toạ độ tính bằng mm theo chiều dài dải (trục x, từ đầu cuống) và chiều rộng dải (trục y).
 */

/** Kích thước theo chai nền tảng thật: cao 230 mm, nắp Ø50 cao ~30 mm, mặt phẳng nắp 25 mm. */
export const BOTTLE_SEAL = {
  width: 20,
  length: 123,
  /** Đường cắt giữa cuống (brand giữ) và dải dán chai. */
  cut: 28,
  /** Mép vai chai: vùng thân 28–73, vùng cổ vắt chéo 73–93. */
  shoulder: 73,
  /** Đáy nắp: vùng nắp 93–123, đầu dải nằm ở đỉnh nắp. */
  capEdge: 93,
} as const;

export const BOX_SEAL = { width: 100, height: 45 } as const;

export interface SealStroke {
  readonly d: string;
  readonly stroke: string;
  readonly width: number;
}

/** FNV-1a 32 bit. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: dãy số giả ngẫu nhiên lặp lại được từ một hạt giống. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const fmt = (n: number) => n.toFixed(2);

/** Hạt giống không phụ thuộc cách viết mã: `ab3k7-9xq2m` và `AB3K79XQ2M` ra cùng một hình. */
function seedOf(code: string, salt: string): number {
  return hash(code.replace(/[\s-]/g, '').toUpperCase() + salt);
}

/**
 * Hoa văn tâm trên đường cắt: 2 lớp đường tròn lượn (hypotrochoid), 3 vòng tròn đậm có chỗ đứt, và 1 vòng
 * sóng ngoài. Bán kính, chỗ đứt và dáng lượn đều lấy từ mã tem.
 */
export function sealEmblem(
  code: string,
  cx: number = BOTTLE_SEAL.cut,
  cy: number = BOTTLE_SEAL.width / 2,
): SealStroke[] {
  const r = random(seedOf(code, '#emb'));
  const strokes: SealStroke[] = [];

  const rosette = (radius: number, stroke: string, width: number) => {
    const big = 5 + Math.floor(r() * 7);
    const small = 2 + Math.floor(r() * Math.min(5, big - 2));
    const pen = 0.6 + r() * 1.6;
    const rot = r() * 2 * Math.PI;
    const turns = small / gcd(big, small);
    const steps = Math.max(400, turns * 260);
    const k = radius / (big - small + pen * small);
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 2 * Math.PI * turns;
      const x = (big - small) * Math.cos(t) + pen * small * Math.cos(((big - small) / small) * t);
      const y = (big - small) * Math.sin(t) - pen * small * Math.sin(((big - small) / small) * t);
      const px = cx + k * (x * Math.cos(rot) - y * Math.sin(rot));
      const py = cy + k * (x * Math.sin(rot) + y * Math.cos(rot));
      d += `${d ? 'L' : 'M'}${fmt(px)},${fmt(py)}`;
    }
    strokes.push({ d, stroke, width });
  };
  rosette(9.2, '#a6a6a6', 0.14);
  rosette(5.8, '#bcbcbc', 0.13);

  const radii: number[] = [];
  while (radii.length < 3) {
    const v = 2.4 + r() * 6.8;
    if (radii.every((o) => Math.abs(o - v) > 1.2)) radii.push(v);
  }
  const point = (radius: number, a: number) =>
    `${fmt(cx + radius * Math.cos(a))},${fmt(cy + radius * Math.sin(a))}`;
  for (const radius of radii) {
    const [g0, g1] = [r() * 2 * Math.PI, r() * 2 * Math.PI].sort((a, b) => a - b) as [
      number,
      number,
    ];
    const gap = 0.35 + r() * 0.5;
    for (const [a0, a1] of [
      [g0 + gap, g1],
      [g1 + gap, g0 + 2 * Math.PI],
    ] as const) {
      if (a1 <= a0) continue;
      strokes.push({
        d: `M${point(radius, a0)} A${fmt(radius)},${fmt(radius)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${point(radius, a1)}`,
        stroke: '#7a7a7a',
        width: 0.34,
      });
    }
  }

  const lobes = 9 + Math.floor(r() * 9);
  const amp = 0.35 + r() * 0.45;
  const phase = r() * 2 * Math.PI;
  let ring = '';
  for (let i = 0; i <= 360; i++) {
    const t = (i / 360) * 2 * Math.PI;
    const rr = 9.6 + amp * Math.sin(lobes * t + phase);
    ring += `${ring ? 'L' : 'M'}${fmt(cx + rr * Math.cos(t))},${fmt(cy + rr * Math.sin(t))}`;
  }
  strokes.push({ d: ring, stroke: '#bdbdbd', width: 0.14 });
  return strokes;
}

/** Dải sóng chạy ngang qua mép nắp: bóc tem ra dán lại thì sóng gãy lệch tại khe nắp. */
export function sealWaves(
  code: string,
  from: number = BOTTLE_SEAL.capEdge - 6,
  to: number = BOTTLE_SEAL.capEdge + 6,
): string[] {
  const r = random(seedOf(code, '#wave'));
  const paths: string[] = [];
  for (let i = 0; i < 7; i++) {
    const y0 = 1.5 + i * 2.8;
    const amp = 0.45 + r() * 0.5;
    const phase = r() * 2 * Math.PI;
    const freq = 0.9 + r() * 0.5;
    let d = '';
    for (let x = from; x <= to + 1e-9; x += 0.25) {
      d += `${d ? 'L' : 'M'}${fmt(x)},${fmt(y0 + amp * Math.sin(freq * (x - from) + phase))}`;
    }
    paths.push(d);
  }
  return paths;
}

/** `AB3K79XQ2M` → `AB3K7-9XQ2M`; mã đã có gạch hoặc khác độ dài thì giữ nguyên. */
export function displaySealCode(code: string): string {
  return /^[0-9A-Z]{10}$/i.test(code) ? `${code.slice(0, 5)}-${code.slice(5)}` : code;
}

/** Cắt chuỗi còn tối đa `max` ký tự, thêm "…" khi bị cắt. */
export function clip(text: string, max: number): string {
  const s = text.trim();
  return s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Xuống dòng theo từ, mỗi dòng tối đa `perLine` ký tự; quá `lines` dòng thì dòng cuối kết thúc bằng "…". */
export function wrapLines(text: string, perLine: number, lines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = '';
  let i = 0;
  for (; i < words.length; i++) {
    const word = words[i]!;
    const next = current ? `${current} ${word}` : word;
    if (next.length <= perLine) {
      current = next;
      continue;
    }
    if (current) out.push(current);
    current = word;
    if (out.length === lines) break;
  }
  if (current && out.length < lines) out.push(current);
  const truncated = i < words.length;
  const result = out.slice(0, lines).map((line) => clip(line, perLine));
  if (truncated && result.length > 0) {
    const last = result[result.length - 1]!;
    result[result.length - 1] = last.endsWith('…') ? last : clip(`${last}…`, perLine);
  }
  return result;
}

/** Chia danh sách thành các trang `size` phần tử. */
export function paginate<T>(items: readonly T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}
