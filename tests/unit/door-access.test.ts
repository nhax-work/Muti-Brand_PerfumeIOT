import { describe, expect, it } from 'vitest';
import { DoorAccessStore } from '../../apps/api/src/shared/device/door-access.js';

describe('Quyền mở cửa tạm', () => {
  it('tách máy, hết hạn đúng hạn và khởi động lại không phục hồi quyền', () => {
    let time = 1000;
    const clock = { now: () => new Date(time) };
    const access = new DoorAccessStore(clock);
    access.set('A', 120);
    expect(access.until('A')).toBe(121000);
    expect(access.until('B')).toBeNull();
    time = 120999;
    expect(access.until('A')).toBe(121000);
    expect(new DoorAccessStore(clock).until('A')).toBeNull();
    time = 121000;
    expect(access.until('A')).toBeNull();
  });
  it('thu hồi ngay và chặn thời gian sai', () => {
    const access = new DoorAccessStore({ now: () => new Date(0) });
    access.set('A', 600);
    access.set('A', 0);
    expect(access.until('A')).toBeNull();
    for (const n of [-1, 601, 1.5, Infinity, NaN]) expect(() => access.set('A', n)).toThrow();
  });
});
