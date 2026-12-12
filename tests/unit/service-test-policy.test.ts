import { describe, expect, it } from 'vitest';
import {
  serviceTestAction as command,
  SERVICE_TEST_PRIME_MAX_MS,
} from '../../apps/api/src/shared/device/service-test-policy.js';

describe('Lệnh TEST từ web (ADR-0047)', () => {
  it('REPEAT có thời gian mỗi lượt riêng, thiếu giá trị giữ giao thức dùng thời gian slot', () => {
    expect(command({ action: 'REPEAT', slot: 2, durationMs: 250, runForMs: 10000 })).toEqual({
      wire: 'REPEAT 2 250',
      runForMs: 10000,
    });
    expect(command({ action: 'REPEAT', slot: 2, durationMs: 3499, runForMs: 0 })).toEqual({
      wire: 'REPEAT 2 3499',
      runForMs: 0,
    });
    expect(command({ action: 'REPEAT', slot: 2 }, 300)?.wire).toBe('REPEAT 2');
    expect(command({ action: 'SPRAY', slot: 2 }, 300)?.wire).toBe('SPRAY 2');
  });
  it.each([0, -1, 1.5, 3500, 60000, Number.NaN])(
    'từ chối thời gian mỗi lượt REPEAT sai %s',
    (durationMs) => {
      expect(command({ action: 'REPEAT', slot: 1, durationMs })).toBeNull();
    },
  );
  it('giữ xịt một lượt và nút nhấn theo thời gian từng slot, NULL dùng 100 ms', () => {
    expect(command({ action: 'SPRAY', slot: 3 })).toEqual({ wire: 'SPRAY 3', runForMs: 0 });
    expect(command({ action: 'BUTTON', slot: 3 })).toEqual({ wire: 'CYCLE 3 100', runForMs: 0 });
    expect(command({ action: 'BUTTON', slot: 3 }, 275)?.wire).toBe('CYCLE 3 275');
  });
  it('mồi cho phép 60 giây ON và chạy liên tục dùng thời hạn 0 đến STOP', () => {
    expect(SERVICE_TEST_PRIME_MAX_MS).toBe(60000);
    expect(command({ action: 'PRIME', slot: 1, durationMs: 60000 })?.wire).toBe('PRIME 1 60000');
    expect(command({ action: 'PRIME', slot: 1, durationMs: 60001 })).toBeNull();
    expect(command({ action: 'CONTINUOUS', slot: 5 })).toEqual({
      wire: 'CONTINUOUS 5',
      runForMs: 0,
    });
    expect(command({ action: 'STOP' })).toEqual({ wire: 'STOP', runForMs: 0 });
  });
  it('lặp tối đa 1 giờ hoặc đến STOP; đèn tối đa 3 giây, xịt thường dưới 3,5 giây', () => {
    expect(command({ action: 'REPEAT', slot: 1, durationMs: 100, runForMs: 100 })).toEqual({
      wire: 'REPEAT 1 100',
      runForMs: 100,
    });
    expect(command({ action: 'REPEAT', slot: 1, runForMs: 1 })?.runForMs).toBe(1);
    expect(command({ action: 'REPEAT', slot: 1, runForMs: 3600000 })?.runForMs).toBe(3600000);
    expect(command({ action: 'REPEAT', slot: 1, runForMs: 0 })?.runForMs).toBe(0);
    expect(command({ action: 'REPEAT', slot: 1, runForMs: 3600001 })).toBeNull();
    expect(command({ action: 'LIGHT', slot: 1, durationMs: 3001 })).toBeNull();
    expect(command({ action: 'BUTTON', slot: 1 }, 3500)).toBeNull();
  });
  it.each([0, 6, -1, 1.5, Number.NaN])('từ chối slot sai %s', (slot) => {
    expect(command({ action: 'SPRAY', slot })).toBeNull();
  });
  it.each([0, -1, 1.5, Number.NaN])('từ chối thời gian mồi sai %s', (durationMs) => {
    expect(command({ action: 'PRIME', slot: 1, durationMs })).toBeNull();
  });
});
