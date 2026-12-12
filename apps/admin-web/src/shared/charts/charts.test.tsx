import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RankedBars, StackedShareBars, TimeSeriesChart, niceTicks, spreadIndexes } from '.';

afterEach(cleanup);

describe('niceTicks / spreadIndexes', () => {
  it('chia trục tung thành số tròn, nấc trên cùng phủ được giá trị lớn nhất', () => {
    expect(niceTicks(144_000)).toEqual([0, 50_000, 100_000, 150_000]);
    expect(niceTicks(8)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it('nhãn trục hoành luôn gồm điểm đầu và điểm cuối', () => {
    expect(spreadIndexes(3, 5)).toEqual([0, 1, 2]);
    expect(spreadIndexes(30, 4)).toEqual([0, 10, 20, 29]);
    expect(spreadIndexes(30, 12)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29]);
  });
});

describe('TimeSeriesChart', () => {
  const data = [
    { key: 'a', label: '01/11', value: 1000 },
    { key: 'b', label: '02/11', value: 0 },
    { key: 'c', label: '03/11', value: 2500 },
  ];

  it('đọc được bằng bàn phím: chọn biểu đồ hiện mốc cuối, mũi tên trái lùi một mốc', () => {
    render(
      <TimeSeriesChart
        data={data}
        seriesName="Doanh thu"
        formatValue={(v) => `${v} VND`}
        formatTick={String}
        ariaLabel="Doanh thu theo ngày"
      />,
    );
    const svg = screen.getByLabelText('Doanh thu theo ngày');
    fireEvent.focus(svg);
    expect(screen.getByRole('status').textContent).toContain('2500 VND');
    expect(screen.getByRole('status').textContent).toContain('Doanh thu · 03/11');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toContain('0 VND');
    fireEvent.blur(svg);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('RankedBars', () => {
  it('xếp lớn trước, in số ở đầu thanh', () => {
    render(
      <RankedBars
        data={[
          { key: 'x', label: 'Thất bại', value: 2 },
          { key: 'y', label: 'Đã xịt', value: 9 },
        ]}
        formatValue={String}
        ariaLabel="Đơn theo trạng thái"
      />,
    );
    const labels = [...document.querySelectorAll('.ranked-bar-label')].map((n) => n.textContent);
    expect(labels).toEqual(['Đã xịt', 'Thất bại']);
    expect(screen.getByText('9')).toBeTruthy();
  });
});

describe('StackedShareBars', () => {
  it('mỗi đoạn có tên, số và tỷ lệ; dòng không có đơn ghi rõ thay vì thanh rỗng', () => {
    render(
      <StackedShareBars
        series={[
          { key: 'ok', label: 'Thành công', color: '#008a17' },
          { key: 'fail', label: 'Lỗi', color: '#ec4647' },
        ]}
        rows={[
          { key: 'm1', label: 'Máy 1', values: { ok: 3, fail: 1 }, endLabel: '75%' },
          { key: 'm2', label: 'Máy 2', values: { ok: 0, fail: 0 }, endLabel: '0%' },
        ]}
        formatCount={String}
        formatShare={(r) => `${r * 100}%`}
        emptyLabel="Chưa có đơn"
        ariaLabel="Kết quả"
      />,
    );
    expect(screen.getByLabelText('Thành công: 3 (75%)')).toBeTruthy();
    expect(screen.getByLabelText('Lỗi: 1 (25%)')).toBeTruthy();
    expect(screen.getByText('Chưa có đơn')).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });
});
