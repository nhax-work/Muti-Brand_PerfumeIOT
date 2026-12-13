import type { CurrentUser, LoginRequest } from '@scentstation/contracts';
import { createContext } from 'react';

export type AuthStatus = 'restoring' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  status: AuthStatus;
  user: CurrentUser | null;
  /** Tab này vừa bị đăng xuất vì một tab khác của trình duyệt đăng nhập sau (ADR-0060). */
  signedOutElsewhere: boolean;
  login: (credentials: LoginRequest) => Promise<void>;
  logout: () => Promise<void>;
  /** Đọc lại `GET /auth/me` cho phiên đang mở; không có phiên thì không làm gì. */
  reloadUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
