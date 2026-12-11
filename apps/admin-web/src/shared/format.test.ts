import { describe, expect, it } from 'vitest';
import {
  formatCompact,
  formatDate,
  formatDateTime,
  formatMl,
  formatNumber,
  formatPercent,
  formatVnd,
  formatVndInput,
  parseVndInput,
} from './format';

describe('formatDateTime', () => {
  it('ngày đứng trước, giờ 24h đứng sau, đủ hai chữ số', () => {
    const local = new Date(2026, 0, 5, 9, 7, 3);
    expect(formatDateTime(local)).toBe('05/01/2026 09:07');
    expect(formatDateTime(local, { seconds: true })).toBe('05/01/2026 09:07:03');
    expect(formatDate(local)).toBe('05/01/2026');
    expect(formatDateTime('không phải ngày')).toBe('—');
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
  });
});

describe('formatNumber & formatMl', () => {
  it('chấm hàng nghìn, phẩy thập phân', () => {
    expect(formatNumber(1234567)).toBe('1.234.567');
    expect(formatMl(239.6)).toBe('239,6 ml');
    expect(formatMl(47.875)).toBe('47,88 ml');
    expect(formatMl(null)).toBe('—');
  });
});

describe('formatCompact', () => {
  it('rút gọn số lớn cho trục biểu đồ, dấu phẩy thập phân', () => {
    expect(formatCompact(950)).toBe('950');
    expect(formatCompact(1500)).toMatch(/^1,5\sN$/);
    expect(formatCompact(1_300_000)).toMatch(/^1,3\sTr$/);
    expect(formatCompact(Number.NaN)).toBe('—');
  });

  it('giao diện tiếng Anh dùng hậu tố K, M', () => {
    expect(formatCompact(1500, 'en')).toBe('1.5K');
    expect(formatCompact(1_300_000, 'en')).toBe('1.3M');
  });
});

describe('formatPercent', () => {
  it('phần trăm một chữ số thập phân, dấu phẩy', () => {
    expect(formatPercent(0.6)).toBe('60,0%');
    expect(formatPercent(0.9567)).toBe('95,7%');
    expect(formatPercent(null)).toBe('—');
  });
});

describe('formatVnd', () => {
  it('định dạng số tiền VND chuẩn kèm hậu tố VND', () => {
    expect(formatVnd('25000')).toBe('25.000 VND');
    expect(formatVnd('1000000')).toBe('1.000.000 VND');
    expect(formatVnd('0')).toBe('0 VND');
  });

  it('xử lý giá trị rỗng/null/undefined', () => {
    expect(formatVnd(null)).toBe('—');
    expect(formatVnd(undefined)).toBe('—');
  });
});

describe('formatVndInput & parseVndInput', () => {
  it('formatVndInput định dạng phân cách hàng nghìn bằng dấu chấm cho InputNumber', () => {
    expect(formatVndInput(25000)).toBe('25.000');
    expect(formatVndInput('25000')).toBe('25.000');
    expect(formatVndInput(1000000)).toBe('1.000.000');
    expect(formatVndInput('1000')).toBe('1.000');
    expect(formatVndInput(500)).toBe('500');
    expect(formatVndInput(0)).toBe('0');
    expect(formatVndInput('')).toBe('');
    expect(formatVndInput(undefined)).toBe('');
  });

  it('parseVndInput lọc sạch ký tự không phải số thành chuỗi số nguyên', () => {
    expect(parseVndInput('25.000')).toBe('25000');
    expect(parseVndInput('1.000.000')).toBe('1000000');
    expect(parseVndInput('25,000 VND')).toBe('25000');
    expect(parseVndInput('25 000')).toBe('25000');
    expect(parseVndInput('0')).toBe('0');
    expect(parseVndInput('')).toBe('');
    expect(parseVndInput(undefined)).toBe('');
  });
});
