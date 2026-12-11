export interface RankedBarDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number;
}

/**
 * So sánh các phần của một tổng (đơn theo trạng thái…): thanh ngang một màu, lớn nhất ở trên, số ở
 * đầu thanh. Phần bằng 0 vẫn có dòng để người đọc thấy trạng thái đó không có đơn.
 */
export function RankedBars({
  data,
  formatValue,
  ariaLabel,
}: {
  data: readonly RankedBarDatum[];
  formatValue: (value: number) => string;
  ariaLabel: string;
}) {
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...sorted.map((d) => d.value));
  return (
    <ul className="ranked-bars" aria-label={ariaLabel}>
      {sorted.map((d) => (
        <li key={d.key} className="ranked-bar-row">
          <span className="ranked-bar-label">{d.label}</span>
          <span className="ranked-bar-track">
            {d.value > 0 && (
              <span className="ranked-bar" style={{ width: `${(d.value / max) * 100}%` }} />
            )}
            <span className="ranked-bar-value">{formatValue(d.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
