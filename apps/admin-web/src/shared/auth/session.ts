import type { CurrentUser, TokenPair } from '@scentstation/contracts';

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: CurrentUser;
}

/**
 * Kho phiên đăng nhập, sống ngoài React để API client đọc được mà không cần hook.
 *
 * Access token chỉ giữ trong bộ nhớ. Refresh token giữ ở `sessionStorage` để F5 không bắt đăng
 * nhập lại — đổi lại nó đọc được bằng JavaScript, nên một lỗ XSS lấy được refresh token. Contract
 * trả refresh token trong thân phản hồi (`TokenPair`), không qua cookie httpOnly; muốn chặt hơn thì
 * phải đổi contract qua ADR. `sessionStorage` (không phải `localStorage`) để đóng tab là hết phiên.
 */
const REFRESH_KEY = 'scentstation.admin.refreshToken';

/**
 * Mỗi trình duyệt chỉ giữ một lần đăng nhập (ADR-0060). Mỗi lần đăng nhập sinh một mã: tab giữ mã của
 * mình ở `sessionStorage`, còn `localStorage` (chung cho mọi tab) giữ mã của lần đăng nhập mới nhất.
 * Hai mã lệch nhau nghĩa là tab khác đã đăng nhập sau. Mã chỉ để so sánh, không phải bí mật.
 */
const TAB_LOGIN_KEY = 'scentstation.admin.loginId';
const LATEST_LOGIN_KEY = 'scentstation.admin.latestLoginId';

let current: Session | null = null;
let tabLoginId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export const sessionStore = {
  get(): Session | null {
    return current;
  },

  savedRefreshToken(): string | null {
    try {
      return sessionStorage.getItem(REFRESH_KEY);
    } catch {
      return null;
    }
  },

  /** Ghi nhận tab này vừa đăng nhập; các tab khác của trình duyệt nhận sự kiện `storage` và tự thoát. */
  claimLogin(): void {
    // Không dùng `crypto.randomUUID`: nó không có khi mở web qua http bằng địa chỉ IP trong mạng nội bộ.
    tabLoginId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      sessionStorage.setItem(TAB_LOGIN_KEY, tabLoginId);
      localStorage.setItem(LATEST_LOGIN_KEY, tabLoginId);
    } catch {
      // Trình duyệt chặn bộ nhớ thì các tab không báo được cho nhau, đăng nhập vẫn chạy.
    }
  },

  /** Tab khác đã đăng nhập sau tab này. Phiên có từ trước ADR-0060 chưa có mã nào thì vẫn giữ. */
  isSuperseded(): boolean {
    try {
      const latest = localStorage.getItem(LATEST_LOGIN_KEY);
      return latest !== null && latest !== (tabLoginId ?? sessionStorage.getItem(TAB_LOGIN_KEY));
    } catch {
      return false;
    }
  },

  /** Gọi `listener` khi một tab khác đăng nhập. */
  onLoginElsewhere(listener: () => void): () => void {
    const handle = (event: StorageEvent) => {
      if (event.key === LATEST_LOGIN_KEY && sessionStore.isSuperseded()) listener();
    };
    window.addEventListener('storage', handle);
    return () => window.removeEventListener('storage', handle);
  },

  set(pair: TokenPair): void {
    current = { accessToken: pair.accessToken, refreshToken: pair.refreshToken, user: pair.user };
    try {
      sessionStorage.setItem(REFRESH_KEY, pair.refreshToken);
    } catch {
      // Không lưu được thì chỉ mất khả năng giữ phiên qua F5.
    }
    emit();
  },

  /** Thay hồ sơ người dùng của phiên đang mở (ví dụ sau khi xác minh email), giữ nguyên token. */
  updateUser(user: CurrentUser): void {
    if (!current) return;
    current = { ...current, user };
    emit();
  },

  clear(): void {
    current = null;
    try {
      sessionStorage.removeItem(REFRESH_KEY);
    } catch {
      // như trên
    }
    emit();
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
