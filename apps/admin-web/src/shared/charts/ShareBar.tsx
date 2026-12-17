import { Tooltip } from 'antd';

export interface ShareSeries<K extends string> {
  readonly key: K;
  readonly label: string;
  /** Màu đã kiểm bằng công cụ kiểm bảng màu (xem `CHART_OUTCOME_COLORS`). */
  readonly color: string;
}

/** Tên các đoạn của thanh; đặt một lần trên bảng thay vì lặp ở từng dòng. */
export function ShareLegend<K extends string>({ series }: { series: readonly ShareSeries<K>[] }) {
  return (
    <ul className="chart-legend">
      {series.map((s) => (
        <li key={s.key}>
          <i className="chart-swatch" style={{ background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Một tổng chia 100% thành các đoạn theo tỷ lệ, cách nhau 2px. Rê chuột hoặc Tab vào một đoạn hiện tên,
 * số lượng và tỷ lệ. Tổng bằng 0 thì ghi chữ, không vẽ thanh rỗng.
 */
export function ShareBar<K extends string>({
  series,
  values,
  formatCount,
  formatShare,
  emptyLabel,
  tall = false,
}: {
  series: readonly ShareSeries<K>[];
  values: Record<K, number>;
  formatCount: (value: number) => string;
  formatShare: (ratio: number) => string;
  emptyLabel: string;
  tall?: boolean;
}) {
  const total = series.reduce((sum, s) => sum + values[s.key], 0);
  if (total === 0) return <span className="share-empty">{emptyLabel}</span>;
  return (
    <span className={tall ? 'share-bar is-tall' : 'share-bar'}>
      {series
        .filter((s) => values[s.key] > 0)
        .map((s) => {
          const count = values[s.key];
          const text = `${s.label}: ${formatCount(count)} (${formatShare(count / total)})`;
          return (
            <Tooltip key={s.key} title={text}>
              <span
                className="share-segment"
                style={{ flexGrow: count, background: s.color }}
                role="img"
                tabIndex={0}
                aria-label={text}
              />
            </Tooltip>
          );
        })}
    </span>
  );
}
