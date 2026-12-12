import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { niceTicks, spreadIndexes } from './scale';
import { useElementWidth } from './useElementWidth';

export interface TimeSeriesDatum {
  readonly key: string;
  /** Nhãn mốc thời gian đã định dạng (`30/11`, `11/2026`). */
  readonly label: string;
  readonly value: number;
}

const HEIGHT = 240;
const PAD = { top: 16, right: 16, bottom: 28, left: 64 };

/**
 * Một chuỗi số theo thời gian: đường 2px trên nền mờ, lưới ngang mảnh. Rê chuột (hoặc dùng phím ←/→
 * khi đã chọn biểu đồ) hiện vạch dọc ở mốc gần nhất kèm giá trị. Biểu đồ không phải cách duy nhất để
 * đọc số: màn hình luôn có dạng bảng đi kèm.
 */
export function TimeSeriesChart({
  data,
  seriesName,
  formatValue,
  formatTick,
  ariaLabel,
}: {
  data: readonly TimeSeriesDatum[];
  seriesName: string;
  formatValue: (value: number) => string;
  formatTick: (value: number) => string;
  ariaLabel: string;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const plotW = Math.max(width - PAD.left - PAD.right, 40);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const ticks = niceTicks(Math.max(0, ...data.map((d) => d.value)));
  const top = ticks[ticks.length - 1]!;
  const x = (i: number) =>
    PAD.left + (data.length === 1 ? plotW / 2 : (i * plotW) / (data.length - 1));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const baseline = PAD.top + plotH;

  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(d.value)}`).join(' ');
  const area =
    data.length > 1 ? `${line} L${x(data.length - 1)},${baseline} L${x(0)},${baseline} Z` : '';
  // Ít mốc thì chấm từng điểm cho dễ thấy; nhiều mốc chỉ chấm điểm cuối.
  const dotted = data.length <= 12 ? data.map((_, i) => i) : [data.length - 1];
  const labelled = spreadIndexes(data.length, Math.max(2, Math.floor(plotW / 90)));

  const nearest = (clientX: number, rect: DOMRect) => {
    if (data.length <= 1) return 0;
    const ratio = (clientX - rect.left - PAD.left) / plotW;
    return Math.min(data.length - 1, Math.max(0, Math.round(ratio * (data.length - 1))));
  };
  const onMove = (e: PointerEvent<SVGRectElement>) =>
    setActive(nearest(e.clientX, e.currentTarget.ownerSVGElement!.getBoundingClientRect()));
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowLeft' ? -1 : 1;
    setActive((current) =>
      Math.min(data.length - 1, Math.max(0, (current ?? data.length - 1) + step)),
    );
  };

  const point = active === null ? null : data[active];
  const tipLeft = active === null ? 0 : Math.min(Math.max(x(active), 80), width - 80);

  return (
    <div ref={ref} className="chart">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={onKey}
        onFocus={() => setActive((current) => current ?? data.length - 1)}
        onBlur={() => setActive(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              className={tick === 0 ? 'chart-baseline' : 'chart-grid'}
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text className="chart-tick" x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
              {formatTick(tick)}
            </text>
          </g>
        ))}
        {labelled.map((i) => (
          <text
            key={data[i]!.key}
            className="chart-tick"
            x={x(i)}
            y={baseline + 18}
            textAnchor={
              data.length === 1
                ? 'middle'
                : i === 0
                  ? 'start'
                  : i === data.length - 1
                    ? 'end'
                    : 'middle'
            }
          >
            {data[i]!.label}
          </text>
        ))}
        {area && <path className="chart-area" d={area} />}
        <path className="chart-line" d={line} />
        {point && active !== null && (
          <line
            className="chart-crosshair"
            x1={x(active)}
            x2={x(active)}
            y1={PAD.top}
            y2={baseline}
          />
        )}
        {dotted.map((i) => (
          <circle key={data[i]!.key} className="chart-dot" cx={x(i)} cy={y(data[i]!.value)} r={4} />
        ))}
        {point && active !== null && (
          <circle className="chart-dot chart-dot-active" cx={x(active)} cy={y(point.value)} r={5} />
        )}
        {/* Vùng bắt chuột phủ cả khung vẽ: người đọc nhắm vào một ngày, không phải vào đường 2px. */}
        <rect
          className="chart-hit"
          x={PAD.left}
          y={PAD.top}
          width={plotW}
          height={plotH}
          onPointerMove={onMove}
          onPointerLeave={() => setActive(null)}
        />
      </svg>
      {point && (
        <div className="chart-tooltip" style={{ left: tipLeft }} role="status">
          <strong>{formatValue(point.value)}</strong>
          <span className="chart-tooltip-key">
            <i className="chart-line-key" />
            {seriesName} · {point.label}
          </span>
        </div>
      )}
    </div>
  );
}
