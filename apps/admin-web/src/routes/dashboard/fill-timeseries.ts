import dayjs from 'dayjs';
import type { TimeSeriesPoint } from './api';

export type Granularity = 'DAY' | 'WEEK' | 'MONTH';

/**
 * Máy chủ chỉ trả về các mốc có đơn. Nối thẳng các mốc đó sẽ vẽ một đường dốc đều qua những ngày
 * không bán được gì, nên biểu đồ điền số 0 vào mốc trống. Theo ngày thì trải hết khoảng đang lọc;
 * theo tuần/tháng thì đi từ mốc đầu đến mốc cuối, bước đúng một tuần/tháng nên khớp mốc của máy chủ.
 */
export function fillTimeseries(
  points: readonly TimeSeriesPoint[],
  granularity: Granularity,
  from?: string,
  to?: string,
): TimeSeriesPoint[] {
  if (points.length === 0) return [];
  const unit = granularity === 'DAY' ? 'day' : granularity === 'WEEK' ? 'week' : 'month';
  const byDay = new Map(points.map((p) => [dayjs(p.bucket).format('YYYY-MM-DD'), p]));
  const days = [...byDay.keys()].sort();
  let start = dayjs(days[0]);
  let end = dayjs(days[days.length - 1]);
  if (granularity === 'DAY') {
    if (from && dayjs(from).isBefore(start)) start = dayjs(from);
    if (to && dayjs(to).isAfter(end)) end = dayjs(to);
  }
  const filled: TimeSeriesPoint[] = [];
  // Chặn trên phòng khoảng lọc quá dài (vài năm theo ngày): khi đó chỉ vẽ các mốc có thật.
  for (let d = start; !d.isAfter(end, 'day') && filled.length <= 400; d = d.add(1, unit)) {
    const key = d.format('YYYY-MM-DD');
    filled.push(byDay.get(key) ?? { bucket: key, orderCount: 0, revenue: '0' });
  }
  return filled.length > 400 ? [...points] : filled;
}
