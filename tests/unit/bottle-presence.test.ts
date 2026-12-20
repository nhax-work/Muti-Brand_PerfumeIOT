/**
 * Quy tắc tin số đo công tắc bình (ADR-0062 mục 1, 2): khóa slot và đóng phiếu nạp chỉ dựa vào bản tin
 * mới của máy đang ONLINE.
 */

import { describe, expect, it } from 'vitest';
import { presenceOf } from '../../apps/api/src/shared/device/bottle-presence.js';

const now = new Date('2026-12-20T10:00:00Z');
const rule = { online: true, now, maxAgeMs: 90_000 };
const at = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000);

describe('presenceOf', () => {
  it('test_FR_INV_43_fresh_reading_of_online_machine_is_trusted', () => {
    expect(presenceOf({ value: '1', receivedAt: at(5) }, rule)).toBe('PRESENT');
    expect(presenceOf({ value: 0, receivedAt: at(90) }, rule)).toBe('ABSENT');
  });

  it('test_FR_MCH_21_stale_offline_or_unknown_reading_is_unknown', () => {
    expect(presenceOf({ value: 0, receivedAt: at(91) }, rule)).toBe('UNKNOWN');
    expect(presenceOf({ value: 0, receivedAt: at(5) }, { ...rule, online: false })).toBe('UNKNOWN');
    expect(presenceOf({ value: null, receivedAt: at(5) }, rule)).toBe('UNKNOWN');
    expect(presenceOf(null, rule)).toBe('UNKNOWN');
    // Bản tin "từ tương lai" (đồng hồ lệch) không được tin.
    expect(presenceOf({ value: 0, receivedAt: at(-5) }, rule)).toBe('UNKNOWN');
  });
});
