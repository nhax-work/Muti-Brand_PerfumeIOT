import { DatePicker } from 'antd';

export type Range = readonly [string, string] | undefined;

/** Khoảng ngày chọn trên lịch → `[from, to)` ISO: từ đầu ngày đầu tới đầu ngày sau ngày cuối. */
export function RangeFilter({ onChange }: { onChange: (range: Range) => void }) {
  return (
    <DatePicker.RangePicker
      onChange={(dates) =>
        onChange(
          dates?.[0] && dates[1]
            ? [
                dates[0].startOf('day').toISOString(),
                dates[1].add(1, 'day').startOf('day').toISOString(),
              ]
            : undefined,
        )
      }
    />
  );
}
