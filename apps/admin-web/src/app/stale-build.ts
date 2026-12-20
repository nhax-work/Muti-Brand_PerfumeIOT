/**
 * Tab mở từ trước một lần deploy vẫn chạy bản JS cũ. Bản build mới đổi tên chunk (hash trong tên), nên
 * lúc tab đó nạp lười một màn hình, chunk cũ không còn trên máy chủ (Caddy trả 404) và `import()` lỗi.
 * Khi đó tải lại cả trang là đủ: `index.html` không cache nên trình duyệt lấy bản mới.
 *
 * Chặn vòng lặp: đã tự tải lại trong `RELOAD_COOLDOWN_MS` mà vẫn lỗi (mạng mất, máy chủ hỏng thật) thì
 * không tải lại nữa, để màn hình lỗi hiện nút cho người dùng tự bấm.
 */

const RELOAD_AT_KEY = 'scentstation.staleBuildReloadAt';
export const RELOAD_COOLDOWN_MS = 10_000;

/** Lỗi tải chunk của bản build cũ — chữ khác nhau theo trình duyệt. */
const STALE_CHUNK_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chrome, Edge
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /is not a valid JavaScript MIME type/i, // máy chủ trả HTML thay cho JS
  /Unable to preload CSS/i, // Vite: CSS đi kèm chunk không còn
];

export function isStaleBuildError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
  return message !== undefined && STALE_CHUNK_PATTERNS.some((p) => p.test(message));
}

function lastReloadAt(): number {
  try {
    return Number(sessionStorage.getItem(RELOAD_AT_KEY) ?? 0);
  } catch {
    return 0;
  }
}

/** Chưa tự tải lại trong `RELOAD_COOLDOWN_MS` vừa qua. Không ghi gì nên gọi trong lúc render được. */
export function canReloadForNewBuild(now = Date.now()): boolean {
  return now - lastReloadAt() >= RELOAD_COOLDOWN_MS;
}

/**
 * Tải lại trang để lấy bản mới, trừ khi vừa tự tải lại cách đây chưa tới `RELOAD_COOLDOWN_MS`.
 *
 * @returns true nếu đã gọi tải lại
 */
export function reloadForNewBuild(now = Date.now()): boolean {
  if (!canReloadForNewBuild(now)) return false;
  try {
    sessionStorage.setItem(RELOAD_AT_KEY, String(now));
  } catch {
    // Không ghi được mốc (storage bị chặn) thì không có gì chặn vòng lặp tải lại: để người dùng tự bấm.
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * Vite phát `vite:preloadError` khi `import()` hoặc CSS đi kèm của nó lỗi. Đã tự tải lại thì chặn lỗi đi
 * tiếp (`preventDefault`) để không chớp màn hình lỗi trước khi trang mới lên.
 */
export function installStaleBuildReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewBuild()) event.preventDefault();
  });
}
