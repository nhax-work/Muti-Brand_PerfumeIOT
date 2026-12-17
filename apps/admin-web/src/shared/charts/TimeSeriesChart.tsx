import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { niceTicks, spreadIndexes } from './scale';
import { useElementWidth } from './useElementWidth';

export interface TimeSeriesDatum {
  readonly key: string;
  /** Nhãn mốc thời gian đã định dạng (`30/11`, `11/2026`). */
  readonly label: string;
  readonly value: number;
  /** Con số đi kèm, hiện ở dòng cuối của chú thích ("21 đơn"). */
  readonly detail?: string;
}

const HEIGHT = 292;
const PAD = { top: 12, right: 0, bottom: 28, left: 52 };
const MAX_BAR = 28;

/** Cột bo hai góc trên, chân vuông trên trục. */
function barPath(left: number, top: number, width: number, bottom: number): string {
  const r = Math.min(4, width / 2, Math.max(bottom - top, 0));
  return `M${left},${bottom} V${top + r} Q${left},${top} ${left + r},${top} H${left + width - r} Q${left + width},${top} ${left + width},${top + r} V${bottom} Z`;
}

/**
 * Một chuỗi số theo thời gian, mỗi kỳ một cột. Cột cao nhất đậm hơn một nấc. Rê chuột (hoặc dùng phím
 * ←/→ khi đã chọn biểu đồ) hiện giá trị của cột gần nhất. Biểu đồ không phải cách duy nhất để đọc số:
 * màn hình luôn có dạng bảng đi kèm.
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
  const peak = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceTicks(peak);
  const top = ticks[ticks.length - 1]!;
  const slotW = plotW / Math.max(data.length, 1);
  const barW = Math.max(1, Math.min(MAX_BAR, slotW * 0.62));
  const x = (i: number) => PAD.left + (i + 0.5) * slotW;
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const baseline = PAD.top + plotH;
  const peakIndex = peak > 0 ? data.findIndex((d) => d.value === peak) : -1;
  const labelled = spreadIndexes(data.length, Math.max(2, Math.floor(plotW / 90)));

  const nearest = (clientX: number, rect: DOMRect) =>
    Math.min(data.length - 1, Math.max(0, Math.floor((clientX - rect.left - PAD.left) / slotW)));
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
  const tipLeft = active === null ? 0 : Math.min(Math.max(x(active), 90), width - 90);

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
            <text className="chart-tick" x={PAD.left - 12} y={y(tick)} dy="0.32em" textAnchor="end">
              {formatTick(tick)}
            </text>
          </g>
        ))}
        {labelled.map((i) => (
          <text
            key={data[i]!.key}
            className="chart-tick"
            x={x(i)}
            y={baseline + 20}
            textAnchor="middle"
          >
            {data[i]!.label}
          </text>
        ))}
        {data.map((d, i) =>
          d.value > 0 ? (
            <path
              key={d.key}
              className={`chart-bar${i === peakIndex ? ' is-peak' : ''}${
                active !== null && i !== active ? ' is-dim' : ''
              }`}
              d={barPath(x(i) - barW / 2, y(d.value), barW, baseline)}
            />
          ) : null,
        )}
        {/* Vùng bắt chuột phủ cả khung vẽ: người đọc nhắm vào một ngày, không phải vào thân cột. */}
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
          <span className="chart-tooltip-key">
            {seriesName} · {point.label}
          </span>
          <strong>{formatValue(point.value)}</strong>
          {point.detail && <span className="chart-tooltip-key">{point.detail}</span>}
        </div>
      )}
    </div>
  );
}
