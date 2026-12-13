import type { paths, TokenPair } from '@scentstation/contracts';
import createClient from 'openapi-fetch';
import { sessionStore } from '@/shared/auth/session';
import { config } from '@/shared/config';

/** Các endpoint tự lo xác thực; 401 ở đây là kết quả thật, không phải tín hiệu để refresh. */
const NO_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/reauth'];

let refreshing: Promise<boolean> | null = null;

/**
 * Đổi refresh token lấy cặp token mới. Nhiều request cùng dính 401 thì dùng chung MỘT lần refresh
 * — refresh token bị xoay vòng sau mỗi lần dùng, gọi song song thì lần thứ hai chắc chắn hỏng.
 */
export function refreshSession(): Promise<boolean> {
  const refreshToken = sessionStore.get()?.refreshToken ?? sessionStore.savedRefreshToken();
  if (!refreshToken) return Promise.resolve(false);
  // Tab bị trình duyệt cho ngủ có thể lỡ tin báo: không để nó mở lại phiên đã bị tab khác thay (ADR-0060).
  if (sessionStore.isSuperseded()) {
    sessionStore.clear();
    return Promise.resolve(false);
  }

  refreshing ??= fetch(`${config.apiBaseUrl}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  })
    .then(async (response) => {
      if (!response.ok) {
        sessionStore.clear();
        return false;
      }
      const pair = (await response.json()) as TokenPair;
      // Tab khác đăng nhập đúng lúc đang chờ: ghi cặp token này vào là tab đã thoát sống lại.
      if (sessionStore.isSuperseded()) {
        sessionStore.clear();
        void revokeSession(pair.accessToken);
        return false;
      }
      sessionStore.set(pair);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * Thu hồi trên máy chủ một phiên mà tab này đã bỏ. Gọi thẳng bằng token được đưa vào, không qua `api`,
 * vì kho phiên lúc này đã trống. Hỏng thì thôi: token đã xóa khỏi trình duyệt và tự hết hạn.
 */
export async function revokeSession(accessToken: string): Promise<void> {
  await fetch(`${config.apiBaseUrl}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => undefined);
}

function withBearer(request: Request): Request {
  const token = sessionStore.get()?.accessToken;
  const next = new Request(request);
  if (token) next.headers.set('Authorization', `Bearer ${token}`);
  return next;
}

async function authFetch(request: Request): Promise<Response> {
  const retry = request.clone();
  const response = await fetch(withBearer(request));

  const path = new URL(request.url).pathname;
  if (response.status !== 401 || NO_REFRESH_PATHS.some((p) => path.endsWith(p))) {
    return response;
  }
  return (await refreshSession()) ? fetch(withBearer(retry)) : response;
}

/**
 * Client API duy nhất của web quản trị. Đường dẫn, tham số và kiểu trả về đều suy từ
 * `spec/contracts/openapi.yaml` qua `@scentstation/contracts` — không tự khai báo DTO.
 *
 *   const machines = await unwrap(api.GET('/machines', { params: { query: { page: 1 } } }));
 */
export const api = createClient<paths>({ baseUrl: config.apiBaseUrl, fetch: authFetch });
