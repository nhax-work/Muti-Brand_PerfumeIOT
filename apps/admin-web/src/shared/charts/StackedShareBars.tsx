import { Tooltip } from 'antd';
import type { ReactNode } from 'react';

export interface StackedSeries<K extends string> {
  readonly key: K;
  readonly label: string;
  /** Màu đã kiểm bằng công cụ kiểm bảng màu (xem `CHART_OUTCOME_COLORS`). */
  readonly color: string;
}

export interface StackedRow<K extends string> {
  readonly key: string;
  readonly label: ReactNode;
  readonly sublabel?: ReactNode;
  readonly values: Record<K, number>;
  /** Một con số ở cuối thanh (ví dụ tỷ lệ thành công); số chi tiết nằm ở chú thích khi rê chuột. */
  readonly endLabel: ReactNode;
}

/**
 * Nhiều tổng trên cùng một thang 100%: mỗi dòng một thanh chia đoạn theo tỷ lệ, đoạn cách nhau 2px.
 * Có chú giải tên các đoạn ở trên; rê chuột hoặc Tab vào một đoạn hiện tên, số lượng và tỷ lệ.
 */
export function StackedShareBars<K extends string>({
  series,
  rows,
  formatCount,
  formatShare,
  emptyLabel,
  ariaLabel,
}: {
  series: readonly StackedSeries<K>[];
  rows: readonly StackedRow<K>[];
  formatCount: (value: number) => string;
  formatShare: (ratio: number) => string;
  emptyLabel: string;
  ariaLabel: string;
}) {
  return (
    <div className="stacked-bars" role="group" aria-label={ariaLabel}>
      <ul className="chart-legend">
        {series.map((s) => (
          <li key={s.key}>
            <i className="chart-swatch" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <ul className="stacked-rows">
        {rows.map((row) => {
          const total = series.reduce((sum, s) => sum + row.values[s.key], 0);
          return (
            <li key={row.key} className="stacked-row">
              <span className="stacked-row-label">
                {row.label}
                {row.sublabel && <span className="stacked-row-sublabel">{row.sublabel}</span>}
              </span>
              {total === 0 ? (
                <span className="stacked-row-empty">{emptyLabel}</span>
              ) : (
                <span className="stacked-track">
                  {series
                    .filter((s) => row.values[s.key] > 0)
                    .map((s) => {
                      const count = row.values[s.key];
                      const text = `${s.label}: ${formatCount(count)} (${formatShare(count / total)})`;
                      return (
                        <Tooltip key={s.key} title={text}>
                          <span
                            className="stacked-segment"
                            style={{ flexGrow: count, background: s.color }}
                            tabIndex={0}
                            aria-label={text}
                          />
                        </Tooltip>
                      );
                    })}
                </span>
              )}
              <span className="stacked-row-end">{total === 0 ? '—' : row.endLabel}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
