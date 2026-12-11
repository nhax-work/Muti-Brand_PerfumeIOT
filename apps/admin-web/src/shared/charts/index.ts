export { RankedBars, type RankedBarDatum } from './RankedBars';
export { StackedShareBars, type StackedRow, type StackedSeries } from './StackedShareBars';
export { TimeSeriesChart, type TimeSeriesDatum } from './TimeSeriesChart';
export { niceTicks, spreadIndexes } from './scale';

/**
 * Màu kết quả xịt: thành công / khách bỏ lượt / lỗi kỹ thuật. Bộ ba đã chạy công cụ kiểm bảng màu
 * (dataviz `validate_palette.js`, nền trắng): đạt dải sáng, độ bão hòa, tách biệt khi mù màu (ΔE ≥ 15)
 * và với mắt thường. Màu vàng dưới 3:1 so với nền nên biểu đồ luôn kèm chú giải chữ và dạng bảng.
 */
export const CHART_OUTCOME_COLORS = {
  success: '#008a17',
  forfeited: '#f2a600',
  failure: '#ec4647',
} as const;
