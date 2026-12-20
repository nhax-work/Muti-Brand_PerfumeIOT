import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canReloadForNewBuild,
  installStaleBuildReload,
  isStaleBuildError,
  RELOAD_COOLDOWN_MS,
  reloadForNewBuild,
} from './stale-build';

const reload = vi.fn();

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => vi.unstubAllGlobals());

describe('stale-build — tự tải lại khi chunk của bản deploy trước không còn', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://admin.x/assets/RevenuePage-abc.js',
    'error loading dynamically imported module: https://admin.x/assets/a.js',
    'Importing a module script failed.',
    "'text/html' is not a valid JavaScript MIME type.",
    'Unable to preload CSS for /assets/RevenuePage-abc.css',
  ])('nhận ra lỗi tải chunk: %s', (message) => {
    expect(isStaleBuildError(new TypeError(message))).toBe(true);
  });

  it('lỗi khác không phải lỗi bản build cũ', () => {
    expect(isStaleBuildError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleBuildError(null)).toBe(false);
  });

  it('tải lại một lần, rồi không tải lại nữa trong thời gian chờ để không lặp vô hạn', () => {
    expect(reloadForNewBuild(1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(canReloadForNewBuild(1_000_000 + RELOAD_COOLDOWN_MS - 1)).toBe(false);
    expect(reloadForNewBuild(1_000_000 + RELOAD_COOLDOWN_MS - 1)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(reloadForNewBuild(1_000_000 + RELOAD_COOLDOWN_MS)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('không ghi được mốc thời gian thì không tự tải lại', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(reloadForNewBuild()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('vite:preloadError tải lại trang và chặn lỗi đi tiếp', () => {
    installStaleBuildReload();
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });
});
