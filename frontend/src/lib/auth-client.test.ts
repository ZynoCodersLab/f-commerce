import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  apiFetch,
  clearAuth,
  getAuth,
  getAuthHeaders,
  getAuthSessionGeneration,
  getUserIdFromToken,
  isTimeoutError,
  logout,
  setAuth,
  subscribeToAuth,
} from '@/lib/auth-client';
import {
  businessSettingsCacheKey,
  writeBusinessSettingsCache,
} from '@/lib/business-settings-cache';

const TOKEN_KEY = 'accessToken';
const BUSINESS_ID_KEY = 'businessId';

describe('auth-client', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('setAuth / getAuth', () => {
    it('stores the token and business id, returns them on getAuth', () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });

      expect(getAuth()).toEqual({ accessToken: 'tok', businessId: 'biz-1' });
    });

    it('returns null when the token is missing', () => {
      window.localStorage.setItem(BUSINESS_ID_KEY, 'biz-1');
      expect(getAuth()).toBeNull();
    });

    it('returns null when the business id is missing', () => {
      window.localStorage.setItem(TOKEN_KEY, 'tok');
      expect(getAuth()).toBeNull();
    });

    it('returns null when nothing is stored', () => {
      expect(getAuth()).toBeNull();
    });

    it('clearAuth removes both keys', () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      clearAuth();
      expect(getAuth()).toBeNull();
    });
  });

  describe('logout', () => {
    it('revokes the refresh cookie and clears the local session', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      writeBusinessSettingsCache('biz-1', { currency: 'USD', timezone: 'America/New_York' });

      await logout();

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/logout',
        expect.objectContaining({ method: 'POST', credentials: 'include' }),
      );
      expect(getAuth()).toBeNull();
      expect(window.localStorage.getItem(businessSettingsCacheKey('biz-1'))).toBeNull();
    });

    it('clears the local session even when the API is unreachable', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });

      await logout();

      expect(getAuth()).toBeNull();
    });
  });

  // covers AC-7: the shared settings provider reloads when the active auth changes.
  describe('subscribeToAuth', () => {
    it('notifies listeners on setAuth and clearAuth', () => {
      const listener = vi.fn();
      const unsubscribe = subscribeToAuth(listener);

      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      expect(listener).toHaveBeenCalledTimes(1);

      clearAuth();
      expect(listener).toHaveBeenCalledTimes(2);

      unsubscribe();
    });

    it('stops notifying after the listener unsubscribes', () => {
      const listener = vi.fn();
      subscribeToAuth(listener)();

      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      clearAuth();

      expect(listener).not.toHaveBeenCalled();
    });

    it('removes only the active business cache on clearAuth', () => {
      writeBusinessSettingsCache('biz-1', { currency: 'USD', timezone: 'America/New_York' });
      writeBusinessSettingsCache('biz-2', { currency: 'EUR', timezone: 'Europe/Paris' });
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });

      clearAuth();

      expect(window.localStorage.getItem(businessSettingsCacheKey('biz-1'))).toBeNull();
      expect(window.localStorage.getItem(businessSettingsCacheKey('biz-2'))).not.toBeNull();
    });
  });

  describe('getAuthHeaders', () => {
    it('returns the bearer token and business id header when authed', () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      expect(getAuthHeaders()).toEqual({
        Authorization: 'Bearer tok',
        'x-business-id': 'biz-1',
      });
    });

    it('returns an empty object when unauthenticated', () => {
      expect(getAuthHeaders()).toEqual({});
    });
  });

  describe('getUserIdFromToken', () => {
    // A JWT segment is base64url and usually unpadded, which bare atob rejects.
    function tokenFor(payload: object): string {
      const segment = btoa(JSON.stringify(payload))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      return `header.${segment}.signature`;
    }

    it('reads the user id from an unpadded base64url payload', () => {
      expect(getUserIdFromToken(tokenFor({ userId: 'user-42' }))).toBe('user-42');
    });

    it('returns null when the token has no user id', () => {
      expect(getUserIdFromToken(tokenFor({ memberships: [] }))).toBeNull();
    });

    it('returns null for a token that cannot be decoded', () => {
      expect(getUserIdFromToken('not-a-jwt')).toBeNull();
      expect(getUserIdFromToken(null)).toBeNull();
    });
  });

  describe('apiFetch', () => {
    it('passes relative paths through to fetch for the Next.js rewrite to handle', async () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await apiFetch('/api/business/me', { method: 'GET' });

      expect(fetchMock).toHaveBeenCalledWith('/api/business/me', expect.anything());
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      const headers = init.headers as Headers;
      expect(headers.get('Authorization')).toBe('Bearer tok');
      expect(headers.get('x-business-id')).toBe('biz-1');
    });

    it('leaves the headers empty when there is no session', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await apiFetch('/api/business/me', { method: 'GET' });

      expect(fetchMock).toHaveBeenCalledWith('/api/business/me', expect.anything());
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      const headers = init.headers as Headers;
      expect(headers.get('Authorization')).toBeNull();
      expect(headers.get('x-business-id')).toBeNull();
    });

    it('preserves caller-provided headers and only adds auth ones', async () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await apiFetch('/api/business/logo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const init = fetchMock.mock.calls[0][1] as RequestInit;
      const headers = init.headers as Headers;
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(headers.get('Authorization')).toBe('Bearer tok');
    });

    it('passes through the response from fetch', async () => {
      const fake = new Response('done', { status: 200 });
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fake));

      const res = await apiFetch('/api/business/me');

      expect(res).toBe(fake);
    });

    it('passes through already-absolute URLs unchanged', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
      vi.stubGlobal('fetch', fetchMock);

      await apiFetch('https://example.com/path');

      expect(fetchMock).toHaveBeenCalledWith('https://example.com/path', expect.anything());
    });

    it('refreshes an expired access token and replays the request once', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('expired', { status: 401 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ accessToken: 'fresh' }), { status: 200 }),
        )
        .mockResolvedValueOnce(new Response('ok', { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/orders');

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('ok');
      expect(fetchMock).toHaveBeenCalledTimes(3);

      const refreshCall = fetchMock.mock.calls[1];
      expect(refreshCall[0]).toBe('/api/auth/refresh');
      expect(refreshCall[1]).toMatchObject({ method: 'POST', credentials: 'include' });

      const retryHeaders = (fetchMock.mock.calls[2][1] as RequestInit).headers as Headers;
      expect(retryHeaders.get('Authorization')).toBe('Bearer fresh');
      expect(retryHeaders.get('x-business-id')).toBe('biz-1');
      expect(getAuth()).toEqual({ accessToken: 'fresh', businessId: 'biz-1' });
    });

    it('shares one refresh across concurrent 401 responses', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });

      let resolveRefresh: (response: Response) => void = () => {};
      const refreshResponse = new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
      let refreshCalls = 0;

      const fetchMock = vi.fn((input: RequestInfo, init?: RequestInit) => {
        if (input === '/api/auth/refresh') {
          refreshCalls += 1;
          return refreshResponse;
        }

        const headers = init?.headers as Headers;
        const authorized = headers.get('Authorization') === 'Bearer fresh';
        return Promise.resolve(
          authorized
            ? new Response('ok', { status: 200 })
            : new Response('expired', { status: 401 }),
        );
      });
      vi.stubGlobal('fetch', fetchMock);

      const first = apiFetch('/api/orders');
      const second = apiFetch('/api/customers');

      await vi.waitFor(() => expect(refreshCalls).toBe(1));
      resolveRefresh(new Response(JSON.stringify({ accessToken: 'fresh' }), { status: 200 }));

      const [firstResponse, secondResponse] = await Promise.all([first, second]);

      expect(firstResponse.status).toBe(200);
      expect(secondResponse.status).toBe(200);
      expect(refreshCalls).toBe(1);
    });

    it('clears the session when the refresh is rejected', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('expired', { status: 401 }))
        .mockResolvedValueOnce(new Response('no refresh token', { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/orders');

      expect(response.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(getAuth()).toBeNull();
    });

    it('keeps the session when the refresh cannot reach the API', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('expired', { status: 401 }))
        .mockRejectedValueOnce(new Error('network down'));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/orders');

      expect(response.status).toBe(401);
      expect(getAuth()).toEqual({ accessToken: 'expired', businessId: 'biz-1' });
    });

    it('does not refresh an auth route', async () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      const fetchMock = vi.fn().mockResolvedValue(new Response('bad credentials', { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/auth/login', { method: 'POST' });

      expect(response.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getAuth()).toEqual({ accessToken: 'tok', businessId: 'biz-1' });
    });

    // covers spec 0013 AC-11: PATCH /api/auth/me/name refreshes on 401 and clears auth when refresh is rejected
    it('refreshes an expired token on PATCH /api/auth/me/name without bumping session generation', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });
      const generationBefore = getAuthSessionGeneration();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('expired', { status: 401 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ accessToken: 'fresh' }), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ name: 'Farhana', nameConfirmedAt: '2026-12-04T10:00:00.000Z' }),
            { status: 200 },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/auth/me/name', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Farhana' }),
      });

      expect(response.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[1][0]).toBe('/api/auth/refresh');
      expect(getAuth()).toEqual({ accessToken: 'fresh', businessId: 'biz-1' });
      expect(getAuthSessionGeneration()).toBe(generationBefore);
    });

    it('clears the session when refresh is rejected for PATCH /api/auth/me/name', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });
      const generationBefore = getAuthSessionGeneration();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('expired', { status: 401 }))
        .mockResolvedValueOnce(new Response('expired refresh', { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/auth/me/name', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Farhana' }),
      });

      expect(response.status).toBe(401);
      expect(getAuth()).toBeNull();
      expect(getAuthSessionGeneration()).toBeGreaterThan(generationBefore);
    });

    it('does not refresh when there is no session', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response('denied', { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/business/me');

      expect(response.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('replays only once when the refreshed token is still rejected', async () => {
      setAuth({ accessToken: 'expired', businessId: 'biz-1' });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('expired', { status: 401 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ accessToken: 'fresh' }), { status: 200 }),
        )
        .mockResolvedValueOnce(new Response('still expired', { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await apiFetch('/api/orders');

      expect(response.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(getAuth()?.accessToken).toBe('fresh');
    });

    // covers AC-15: a removed member loses the session on the next business request.
    it('clears the session when the API denies access by membership', async () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      const listener = vi.fn();
      const unsubscribe = subscribeToAuth(listener);
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            new Response(JSON.stringify({ error: 'BUSINESS_ACCESS_DENIED' }), { status: 403 }),
          ),
      );

      const response = await apiFetch('/api/orders');

      // The caller still gets the untouched response to report.
      expect(response.status).toBe(403);
      expect(getAuth()).toBeNull();
      expect(listener).toHaveBeenCalledTimes(1);
      unsubscribe();
    });

    it('keeps the session for another 403', async () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(new Response(JSON.stringify({ error: 'FORBIDDEN' }), { status: 403 })),
      );

      await apiFetch('/api/orders');

      expect(getAuth()).toEqual({ accessToken: 'tok', businessId: 'biz-1' });
    });

    it('keeps the session when a 403 body is not JSON', async () => {
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('denied', { status: 403 })));

      await apiFetch('/api/orders');

      expect(getAuth()).toEqual({ accessToken: 'tok', businessId: 'biz-1' });
    });
  });

  describe('request timeout', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('aborts the request after the timeout window', async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn(
        (_input: RequestInfo, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const pending = apiFetch('/api/business/me');
      const rejection = expect(pending).rejects.toSatisfy(isTimeoutError);
      await vi.advanceTimersByTimeAsync(10_000);

      await rejection;
    });

    it('clears the timeout once a request settles', async () => {
      vi.useFakeTimers();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('ok')));

      await apiFetch('/api/business/me');

      expect(vi.getTimerCount()).toBe(0);
    });

    it('recognises only timeout errors', () => {
      expect(isTimeoutError(new DOMException('late', 'TimeoutError'))).toBe(true);
      expect(isTimeoutError(new DOMException('cancelled', 'AbortError'))).toBe(false);
      expect(isTimeoutError(new Error('network down'))).toBe(false);
    });
  });

  describe('security', () => {
    it('does not leak the token into the business id header', () => {
      const secret = 'secret-token-value';
      setAuth({ accessToken: secret, businessId: 'biz-1' });
      const headers = getAuthHeaders();
      expect(headers['x-business-id']).not.toContain(secret);
      expect(headers.Authorization).toBe(`Bearer ${secret}`);
    });
  });
});
