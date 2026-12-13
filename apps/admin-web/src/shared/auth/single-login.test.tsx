import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshSession } from '@/shared/api';
import { AuthProvider } from './AuthProvider';
import { sessionStore } from './session';
import { useAuth } from './useAuth';

// `new Request()` của Node không nhận địa chỉ tương đối `/api/v1`.
vi.mock('@/shared/config', () => ({ config: { apiBaseUrl: 'http://localhost/api/v1' } }));

const LATEST = 'scentstation.admin.latestLoginId';
const REFRESH = 'scentstation.admin.refreshToken';

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
let queryClient: QueryClient;

function pair(name: string) {
  return {
    accessToken: `access-${name}`,
    refreshToken: `refresh-${name}`,
    user: { id: name, email: `${name}@scent.vn`, roles: [], permissions: [] },
  };
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const urlOf = (input: RequestInfo | URL) => (input instanceof Request ? input.url : String(input));
const callsTo = (path: string) => fetchMock.mock.calls.filter(([i]) => urlOf(i).endsWith(path));

/** Tab khác đăng nhập: trình duyệt ghi `localStorage` chung rồi báo `storage` cho tab này. */
function loginInOtherTab() {
  localStorage.setItem(LATEST, 'tab-khac');
  window.dispatchEvent(new StorageEvent('storage', { key: LATEST, newValue: 'tab-khac' }));
}

function Probe() {
  const auth = useAuth();
  return (
    <>
      <div>
        {auth.status}|{auth.user?.id ?? '-'}|{String(auth.signedOutElsewhere)}
      </div>
      <button onClick={() => void auth.login({ email: 'a@scent.vn', password: 'x' })}>login</button>
    </>
  );
}
function mount() {
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  queryClient = new QueryClient();
  fetchMock.mockReset();
  fetchMock.mockImplementation((input) => {
    const url = urlOf(input);
    if (url.endsWith('/auth/login')) return Promise.resolve(json(pair('a')));
    if (url.endsWith('/auth/refresh')) return Promise.resolve(json(pair('a2')));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  sessionStore.clear();
  vi.unstubAllGlobals();
});

async function login() {
  fireEvent.click(screen.getByRole('button', { name: 'login' }));
  await screen.findByText('authenticated|a|false');
}

describe('Một trình duyệt một lần đăng nhập (ADR-0060)', () => {
  it('test_FR_AUTH_04_login_in_other_tab_signs_this_tab_out', async () => {
    mount();
    await login();
    queryClient.setQueryData(['orders'], ['dữ liệu của a']);
    expect(screen.getByText('authenticated|a|false')).toBeTruthy();

    act(loginInOtherTab);

    expect(screen.getByText('anonymous|-|true')).toBeTruthy();
    expect(sessionStorage.getItem(REFRESH)).toBeNull();
    expect(queryClient.getQueryData(['orders'])).toBeUndefined();
    const [logout] = callsTo('/auth/logout');
    expect(logout?.[1]?.headers).toEqual({ Authorization: 'Bearer access-a' });
  });

  it('tab này đăng nhập lại thì lấy lại quyền và hết lời báo', async () => {
    mount();
    await login();
    act(loginInOtherTab);
    await login();
    expect(screen.getByText('authenticated|a|false')).toBeTruthy();
    expect(localStorage.getItem(LATEST)).not.toBe('tab-khac');
  });

  it('tab đang ở trang đăng nhập không báo đã bị đăng xuất', () => {
    mount();
    act(loginInOtherTab);
    expect(screen.getByText('anonymous|-|false')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('thay đổi localStorage khác (ngôn ngữ, menu) không làm mất phiên', async () => {
    mount();
    await login();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'scentstation.admin.locale' }));
    });
    expect(screen.getByText('authenticated|a|false')).toBeTruthy();
  });

  it('F5 vẫn giữ phiên khi không tab nào đăng nhập sau', async () => {
    mount();
    await login();
    const saved = sessionStorage.getItem(REFRESH)!;
    cleanup();
    sessionStore.clear();
    sessionStorage.setItem(REFRESH, saved);
    mount();
    expect(await screen.findByText('authenticated|a2|false')).toBeTruthy();
  });

  it('phiên có từ trước khi cập nhật web không bị đá ra', async () => {
    sessionStorage.setItem(REFRESH, 'refresh-cu');
    mount();
    expect(await screen.findByText('authenticated|a2|false')).toBeTruthy();
  });

  it('tab lỡ tin báo không mở lại được phiên khi tải lại trang', async () => {
    mount();
    await login();
    cleanup();
    localStorage.setItem(LATEST, 'tab-khac');
    mount();
    await waitFor(() => expect(screen.getByText('anonymous|-|true')).toBeTruthy());
    expect(callsTo('/auth/refresh')).toHaveLength(0);
    expect(sessionStorage.getItem(REFRESH)).toBeNull();
  });

  it('refresh đang chờ khi tab khác đăng nhập không làm phiên cũ sống lại', async () => {
    mount();
    await login();
    let answer!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const pending = refreshSession();
    act(loginInOtherTab);
    await act(async () => {
      answer(json(pair('a2')));
      expect(await pending).toBe(false);
    });
    expect(screen.getByText('anonymous|-|true')).toBeTruthy();
    expect(sessionStorage.getItem(REFRESH)).toBeNull();
  });
});
