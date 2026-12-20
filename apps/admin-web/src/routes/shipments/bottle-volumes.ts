/** Tiện ích cho ô dung tích từng chai (ADR-0065 mục 8). */

export type BottleVolumes = readonly (number | null)[];

/** Đưa mảng về đúng `count` phần tử: thêm ô trống hoặc bỏ bớt ô cuối. */
export function resizeVolumes(value: BottleVolumes | undefined, count: number): (number | null)[] {
  const next = [...(value ?? [])].slice(0, Math.max(0, count));
  while (next.length < count) next.push(null);
  return next;
}

/** Số trong đoạn dán: cách nhau bởi dấu phẩy, chấm phẩy, khoảng trắng hoặc xuống dòng. */
export function parseVolumeList(text: string): number[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n));
}
