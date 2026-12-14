import type { LoginRequest } from '@scentstation/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { api, refreshSession, revokeSession, unwrap } from '@/shared/api';
import { AuthContext, type AuthContextValue } from './context';
import { sessionStore } from './session';

/**
 * Trạng thái đăng nhập của cả app. Mở trang (hoặc F5) thì thử khôi phục phiên bằng refresh token
 * đã lưu; trong lúc đó `status = 'restoring'` để guard không đá người dùng về trang đăng nhập.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const session = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const [restoring, setRestoring] = useState(() => sessionStore.savedRefreshToken() !== null);
  const [signedOutElsewhere, setSignedOutElsewhere] = useState(
    () => sessionStore.savedRefreshToken() !== null && sessionStore.isSuperseded(),
  );

  useEffect(() => {
    if (!restoring) return;
    void refreshSession().finally(() => setRestoring(false));
  }, [restoring]);

  // Một trình duyệt một lần đăng nhập: tab khác đăng nhập thì tab này thoát ngay (ADR-0060).
  useEffect(
    () =>
      sessionStore.onLoginElsewhere(() => {
        const accessToken = sessionStore.get()?.accessToken;
        // Tab đang ở trang đăng nhập thì không có gì để thoát.
        if (!accessToken && sessionStore.savedRefreshToken() === null) return;
        sessionStore.clear();
        queryClient.clear();
        setSignedOutElsewhere(true);
        if (accessToken) void revokeSession(accessToken);
      }),
    [queryClient],
  );

  const login = useCallback(async (credentials: LoginRequest) => {
    const pair = await unwrap(api.POST('/auth/login', { body: credentials }));
    sessionStore.claimLogin();
    sessionStore.set(pair);
    setSignedOutElsewhere(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await unwrap(api.POST('/auth/logout'));
    } catch {
      // Máy chủ không nhận lệnh đăng xuất thì phía client vẫn phải xóa phiên.
    }
    sessionStore.clear();
    // Dữ liệu đã cache thuộc về người vừa đăng xuất; người đăng nhập sau không được thấy nó.
    queryClient.clear();
  }, [queryClient]);

  const reloadUser = useCallback(async () => {
    if (!sessionStore.get()) return;
    sessionStore.updateUser(await unwrap(api.GET('/auth/me')));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status: session ? 'authenticated' : restoring ? 'restoring' : 'anonymous',
      user: session?.user ?? null,
      signedOutElsewhere,
      login,
      logout,
      reloadUser,
    }),
    [session, restoring, signedOutElsewhere, login, logout, reloadUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
