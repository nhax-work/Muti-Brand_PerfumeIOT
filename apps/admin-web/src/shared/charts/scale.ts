/**
 * Thang trục tung "tròn số": 0 → max chia 4 nấc bằng bước 1, 2, 2.5 hoặc 5 × 10^n, để vạch đọc được ngay
 * (0 / 50 N / 100 N…) thay vì 0 / 72.000 / 144.000.
 */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw) ??
    10 * magnitude;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/**
 * Chọn tối đa `count` chỉ số để in nhãn trục hoành: cách nhau đúng một bước nguyên (mỗi 3 ngày…) để
 * khoảng giữa các nhãn đều nhau, luôn có điểm đầu và cuối; nhãn áp chót quá sát điểm cuối thì bỏ.
 */
export function spreadIndexes(n: number, count: number): number[] {
  if (n <= count) return Array.from({ length: n }, (_, i) => i);
  const step = Math.ceil((n - 1) / Math.max(1, count - 1));
  const result: number[] = [];
  for (let i = 0; i < n - 1; i += step) result.push(i);
  if (n - 1 - result[result.length - 1]! < step / 2) result.pop();
  result.push(n - 1);
  return result;
}
