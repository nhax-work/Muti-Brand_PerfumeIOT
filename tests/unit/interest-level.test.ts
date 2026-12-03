/** Chia mức quan tâm của slot (FR-SLT-62, ADR-0037 mục 7). */

import { describe, expect, it } from 'vitest';
import { agreementMajor, interestLevels } from '../../apps/api/src/modules/mch/interest-level.js';

/** Mức của từng slot theo thứ tự truyền vào; `-` là chưa có dữ liệu. */
function levels(orders: readonly number[], min = 3): string[] {
  const result = interestLevels(
    orders.map((n, i) => ({ slotId: `s${i}`, orders: n })),
    min,
  );
  return orders.map((_, i) => result.get(`s${i}`) ?? '-');
}

describe('test_FR_SLT_62_interest_levels', () => {
  it('chia ba nhóm theo vị trí ⌈N/3⌉ và ⌈2N/3⌉, không phụ thuộc thứ tự đầu vào', () => {
    expect(levels([1, 2, 3])).toEqual(['LOW', 'MEDIUM', 'HIGH']);
    expect(levels([50, 10, 30, 20, 40])).toEqual(['HIGH', 'LOW', 'MEDIUM', 'LOW', 'MEDIUM']);
    expect(levels([1, 2, 3, 4])).toEqual(['LOW', 'LOW', 'MEDIUM', 'HIGH']);
  });

  it('các slot bằng số đơn luôn cùng mức', () => {
    expect(levels([5, 5, 5, 5])).toEqual(['LOW', 'LOW', 'LOW', 'LOW']);
    expect(levels([1, 1, 1, 9])).toEqual(['LOW', 'LOW', 'LOW', 'HIGH']);
    // Mốc 1 là giá trị ở vị trí ⌈4/3⌉ = 2, tức 9, nên mọi slot đều không quá mốc 1.
    expect(levels([1, 9, 9, 9])).toEqual(['LOW', 'LOW', 'LOW', 'LOW']);
    expect(levels([1, 2, 9, 9, 9, 9])).toEqual([
      'LOW',
      'LOW',
      'MEDIUM',
      'MEDIUM',
      'MEDIUM',
      'MEDIUM',
    ]);
  });

  it('slot chưa có đơn không được xếp và không tính vào N', () => {
    expect(levels([0, 1, 2, 3, 0])).toEqual(['-', 'LOW', 'MEDIUM', 'HIGH', '-']);
    expect(levels([0, 0, 5, 6])).toEqual(['-', '-', '-', '-']);
    expect(levels([])).toEqual([]);
  });
});

describe('test_FR_SLT_62_agreement_version', () => {
  it('đọc số chính của phiên bản; chuỗi lạ là 0', () => {
    expect(['v2.0', '2.1', 'V10', 'v1.0', '2'].map(agreementMajor)).toEqual([2, 2, 10, 1, 2]);
    expect(['test-abc', '', 'v', '2026-10', 'v2beta', null].map(agreementMajor)).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
  });
});
