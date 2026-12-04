import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAuth, setAuth } from '@/lib/auth-client';
import {
  businessSettingsCacheKey,
  writeBusinessSettingsCache,
} from '@/lib/business-settings-cache';
import { BusinessSettingsProvider, useBusinessSettings } from './business-settings-provider';

function Consumer() {
  const { currency, timezone, mounted } = useBusinessSettings();
  return <p data-testid="settings">{`${currency}|${timezone}|${mounted}`}</p>;
}

function RoleConsumer() {
  const { role, currency } = useBusinessSettings();
  return <p data-testid="role-state">{`${role ?? 'none'}|${currency}`}</p>;
}

function IdentityConsumer() {
  const { name, logoUrl } = useBusinessSettings();
  return <p data-testid="identity">{`${name}|${logoUrl ?? ''}`}</p>;
}

function SettingsWriter({
  next,
  businessId,
}: {
  next: { currency: string; timezone: string };
  businessId: string;
}) {
  const { updateSettings } = useBusinessSettings();
  return (
    <button type="button" onClick={() => updateSettings(next, businessId)}>
      write settings
    </button>
  );
}

function renderProvider() {
  return render(
    <BusinessSettingsProvider>
      <Consumer />
    </BusinessSettingsProvider>,
  );
}

function profileResponse(
  currency: string,
  timezone: string,
  name = 'Maya Traders',
  logoUrl: string | null = null,
): Response {
  return {
    ok: true,
    json: async () => ({ success: true, data: { name, logoUrl, currency, timezone } }),
  } as Response;
}

/** Let the provider's fetch promise chain settle inside act. */
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('BusinessSettingsProvider', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearAuth();
  });

  it('uses the fallback without auth and does not fetch', () => {
    renderProvider();

    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('applies a cached entry before the profile request resolves', () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-cache' });
    writeBusinessSettingsCache('biz-cache', { currency: 'USD', timezone: 'Europe/Berlin' });

    renderProvider();

    expect(screen.getByTestId('settings')).toHaveTextContent('USD|Europe/Berlin|true');
  });

  it('loads the profile once and writes the cache', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-fetch' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => profileResponse('EUR', 'Europe/Paris')),
    );

    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('EUR|Europe/Paris|true'),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-fetch'))).toBe(
      JSON.stringify({
        currency: 'EUR',
        timezone: 'Europe/Paris',
        name: 'Maya Traders',
        logoUrl: null,
      }),
    );
  });

  it('loads the business name and logo for the sidebar', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-identity' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        profileResponse(
          'USD',
          'America/New_York',
          'Acme Supply',
          'https://res.cloudinary.com/demo/logo.png',
        ),
      ),
    );

    render(
      <BusinessSettingsProvider>
        <IdentityConsumer />
      </BusinessSettingsProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('identity')).toHaveTextContent(
        'Acme Supply|https://res.cloudinary.com/demo/logo.png',
      ),
    );
  });

  it('keeps the cache when the profile request fails', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-fail' });
    writeBusinessSettingsCache('biz-fail', { currency: 'GBP', timezone: 'Europe/London' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false }) as Response),
    );

    renderProvider();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('settings')).toHaveTextContent('GBP|Europe/London|true');
  });

  it('removes a malformed cache entry and uses the fallback', () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-bad-cache' });
    window.localStorage.setItem(
      businessSettingsCacheKey('biz-bad-cache'),
      JSON.stringify({ currency: 'BDT', timezone: 'Mars/Olympus' }),
    );

    renderProvider();

    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-bad-cache'))).toBeNull();
  });

  it('falls back to Asia/Dhaka when the profile timezone is invalid', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-bad-profile' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => profileResponse('BDT', 'Mars/Olympus')),
    );

    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('BDT|Asia/Dhaka|true'),
    );
  });

  it('clears to the fallback and removes the cache on sign out', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-signout' });
    writeBusinessSettingsCache('biz-signout', { currency: 'USD', timezone: 'America/New_York' });

    renderProvider();
    expect(screen.getByTestId('settings')).toHaveTextContent('USD|America/New_York|true');

    act(() => clearAuth());

    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-signout'))).toBeNull();
  });

  it('loads a business after setAuth without remounting', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => profileResponse('USD', 'America/Chicago')),
    );

    renderProvider();
    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');

    act(() => setAuth({ accessToken: 'tok', businessId: 'biz-late' }));

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('USD|America/Chicago|true'),
    );
  });

  it('never reads another business cache', () => {
    writeBusinessSettingsCache('biz-other', { currency: 'EUR', timezone: 'Europe/Paris' });
    setAuth({ accessToken: 'tok', businessId: 'biz-mine' });

    renderProvider();

    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-other'))).not.toBeNull();
  });

  it('keeps the last valid currency when a caller writes an invalid one', () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-bad-write' });
    writeBusinessSettingsCache('biz-bad-write', { currency: 'USD', timezone: 'Europe/Berlin' });

    render(
      <BusinessSettingsProvider>
        <Consumer />
        <SettingsWriter
          next={{ currency: '', timezone: 'America/New_York' }}
          businessId="biz-bad-write"
        />
      </BusinessSettingsProvider>,
    );

    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });

    // The bad currency is ignored, and the valid zone from the same write lands.
    expect(screen.getByTestId('settings')).toHaveTextContent('USD|America/New_York|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-bad-write'))).toBe(
      JSON.stringify({
        currency: 'USD',
        timezone: 'America/New_York',
        name: '',
        logoUrl: null,
      }),
    );
  });

  it('keeps the last valid timezone when a caller writes an invalid one', () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-bad-zone-write' });
    writeBusinessSettingsCache('biz-bad-zone-write', {
      currency: 'USD',
      timezone: 'Europe/Berlin',
    });

    render(
      <BusinessSettingsProvider>
        <Consumer />
        <SettingsWriter
          next={{ currency: 'EUR', timezone: 'Mars/Olympus' }}
          businessId="biz-bad-zone-write"
        />
      </BusinessSettingsProvider>,
    );

    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });

    // The valid currency lands and the bad zone leaves the cached zone intact.
    expect(screen.getByTestId('settings')).toHaveTextContent('EUR|Europe/Berlin|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-bad-zone-write'))).toBe(
      JSON.stringify({
        currency: 'EUR',
        timezone: 'Europe/Berlin',
        name: '',
        logoUrl: null,
      }),
    );
  });

  it('writes both fields and the cache when a caller sends a valid pair', () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-good-write' });
    writeBusinessSettingsCache('biz-good-write', { currency: 'USD', timezone: 'Europe/Berlin' });

    render(
      <BusinessSettingsProvider>
        <Consumer />
        <SettingsWriter
          next={{ currency: 'GBP', timezone: 'America/New_York' }}
          businessId="biz-good-write"
        />
      </BusinessSettingsProvider>,
    );

    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });

    expect(screen.getByTestId('settings')).toHaveTextContent('GBP|America/New_York|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-good-write'))).toBe(
      JSON.stringify({
        currency: 'GBP',
        timezone: 'America/New_York',
        name: '',
        logoUrl: null,
      }),
    );
  });

  it('drops a save that lands after the active business changed', () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-save-a' });
    writeBusinessSettingsCache('biz-save-a', { currency: 'USD', timezone: 'Europe/Berlin' });
    writeBusinessSettingsCache('biz-save-b', { currency: 'EUR', timezone: 'Europe/Paris' });

    render(
      <BusinessSettingsProvider>
        <Consumer />
        <SettingsWriter
          next={{ currency: 'GBP', timezone: 'America/New_York' }}
          businessId="biz-save-a"
        />
      </BusinessSettingsProvider>,
    );

    act(() => setAuth({ accessToken: 'tok', businessId: 'biz-save-b' }));

    expect(screen.getByTestId('settings')).toHaveTextContent('EUR|Europe/Paris|true');

    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });

    // The save belonged to biz-save-a, so it must not touch biz-save-b or its cache.
    expect(screen.getByTestId('settings')).toHaveTextContent('EUR|Europe/Paris|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-save-a'))).toBe(
      JSON.stringify({ currency: 'USD', timezone: 'Europe/Berlin' }),
    );
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-save-b'))).toBe(
      JSON.stringify({ currency: 'EUR', timezone: 'Europe/Paris' }),
    );
  });

  it('ignores a settings write when there is no active business', () => {
    render(
      <BusinessSettingsProvider>
        <Consumer />
        <SettingsWriter
          next={{ currency: 'USD', timezone: 'America/New_York' }}
          businessId="biz-none"
        />
      </BusinessSettingsProvider>,
    );

    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });

    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');
    expect(window.localStorage.length).toBe(0);
  });

  it('refetches when the token changes for the same business', async () => {
    setAuth({ accessToken: 'tok-1', businessId: 'biz-token' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(profileResponse('USD', 'America/Chicago'))
      .mockResolvedValueOnce(profileResponse('EUR', 'Europe/Paris'));
    vi.stubGlobal('fetch', fetchMock);

    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('USD|America/Chicago|true'),
    );

    act(() => setAuth({ accessToken: 'tok-2', businessId: 'biz-token' }));

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('EUR|Europe/Paris|true'),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('makes one profile request when the business changes', async () => {
    setAuth({ accessToken: 'tok-a', businessId: 'biz-switch-a' });
    const fetchMock = vi.fn(async () => profileResponse('EUR', 'Europe/Paris'));
    fetchMock.mockResolvedValueOnce(profileResponse('USD', 'America/Chicago'));
    vi.stubGlobal('fetch', fetchMock);

    renderProvider();

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('USD|America/Chicago|true'),
    );

    act(() => setAuth({ accessToken: 'tok-b', businessId: 'biz-switch-b' }));

    await waitFor(() =>
      expect(screen.getByTestId('settings')).toHaveTextContent('EUR|Europe/Paris|true'),
    );
    // One request on mount and one for the new business. The old effect's
    // listener must not send a duplicate before its cleanup runs.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the cache when the profile request rejects', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-rejected' });
    writeBusinessSettingsCache('biz-rejected', { currency: 'GBP', timezone: 'Europe/London' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down');
      }),
    );

    renderProvider();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await flush();

    expect(screen.getByTestId('settings')).toHaveTextContent('GBP|Europe/London|true');
  });

  it('drops a profile response that resolves after sign out', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-late-signout' });
    let resolveFetch: (value: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );

    renderProvider();
    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');

    act(() => clearAuth());

    await act(async () => {
      resolveFetch(profileResponse('USD', 'America/New_York'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByTestId('settings')).toHaveTextContent('|Asia/Dhaka|true');
    expect(window.localStorage.getItem(businessSettingsCacheKey('biz-late-signout'))).toBeNull();
  });

  // covers AC-16: live role comes only from /api/business/me, never from localStorage.
  it('exposes live role in memory without writing it to localStorage, preserves it across settings saves, and clears it on switch or sign out', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-role-a' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            name: 'Role Biz A',
            logoUrl: null,
            currency: 'BDT',
            timezone: 'Asia/Dhaka',
            role: 'OWNER',
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            name: 'Role Biz B',
            logoUrl: null,
            currency: 'USD',
            timezone: 'America/New_York',
            role: 'STAFF',
          },
        }),
      } as Response);
    vi.stubGlobal('fetch', fetchMock);

    render(
      <BusinessSettingsProvider>
        <RoleConsumer />
        <SettingsWriter
          next={{ currency: 'EUR', timezone: 'Europe/Paris' }}
          businessId="biz-role-a"
        />
      </BusinessSettingsProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('role-state')).toHaveTextContent('OWNER|BDT'));
    const cached = window.localStorage.getItem(businessSettingsCacheKey('biz-role-a'));
    expect(cached).not.toBeNull();
    expect(cached).not.toContain('role');
    expect(cached).not.toContain('OWNER');

    // Settings update preserves the live role.
    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });
    expect(screen.getByTestId('role-state')).toHaveTextContent('OWNER|EUR');

    // Switching business resets role until the new profile responds.
    act(() => setAuth({ accessToken: 'tok', businessId: 'biz-role-b' }));
    await waitFor(() => expect(screen.getByTestId('role-state')).toHaveTextContent('STAFF|USD'));

    // Sign out clears role to null.
    act(() => clearAuth());
    expect(screen.getByTestId('role-state')).toHaveTextContent('none|');
  });

  it('tracks signed in userName and userEmail in memory only, preserves them across settings updates, and clears on sign out', async () => {
    function UserIdentityConsumer() {
      const { userName, userEmail, currency } = useBusinessSettings();
      return <p data-testid="user-identity">{`${userName}|${userEmail}|${currency}`}</p>;
    }

    setAuth({ accessToken: 'tok', businessId: 'biz-user-1' });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          ({
            ok: true,
            json: async () => ({
              success: true,
              data: {
                name: 'Dhaka Loom',
                logoUrl: null,
                currency: 'BDT',
                timezone: 'Asia/Dhaka',
                role: 'OWNER',
                userName: '  Ziaus Rahman  ',
                userEmail: 'ziaus@example.com',
              },
            }),
          }) as Response,
      ),
    );

    render(
      <BusinessSettingsProvider>
        <UserIdentityConsumer />
        <SettingsWriter
          next={{ currency: 'USD', timezone: 'America/New_York' }}
          businessId="biz-user-1"
        />
      </BusinessSettingsProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('user-identity')).toHaveTextContent(
        'Ziaus Rahman|ziaus@example.com|BDT',
      ),
    );

    const cached = window.localStorage.getItem(businessSettingsCacheKey('biz-user-1'));
    expect(cached).not.toBeNull();
    expect(cached).not.toContain('Ziaus');
    expect(cached).not.toContain('ziaus@example.com');

    act(() => {
      screen.getByRole('button', { name: /write settings/i }).click();
    });
    expect(screen.getByTestId('user-identity')).toHaveTextContent(
      'Ziaus Rahman|ziaus@example.com|USD',
    );

    act(() => clearAuth());
    expect(screen.getByTestId('user-identity')).toHaveTextContent('||');
  });

  // covers spec 0013 AC-11: in-memory needsNameConfirmation, requestSeq ordering, session/user guards, and cross-business reconciliation
  describe('needsNameConfirmation and confirmActorName (spec 0013 AC-11)', () => {
    function jwtFor(userId: string): string {
      const segment = btoa(JSON.stringify({ userId }))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      return `header.${segment}.sig`;
    }

    function profileResponse(overrides: Record<string, unknown> = {}): Response {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            name: 'Maya Traders',
            logoUrl: null,
            currency: 'BDT',
            timezone: 'Asia/Dhaka',
            role: 'OWNER',
            userName: 'maya',
            userEmail: 'maya@shop.com',
            needsNameConfirmation: true,
            ...overrides,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    it('keeps needsNameConfirmation in memory only, defaults to false when omitted or malformed, and clears immediately on switch or sign out', async () => {
      function ConfirmationConsumer() {
        const { userName, needsNameConfirmation } = useBusinessSettings();
        return <p data-testid="confirm-state">{`${userName}|${String(needsNameConfirmation)}`}</p>;
      }

      let resolveFirst: (response: Response) => void = () => {};
      let resolveSecond: (response: Response) => void = () => {};
      const fetchMock = vi
        .fn()
        .mockImplementationOnce(() => new Promise<Response>((resolve) => (resolveFirst = resolve)))
        .mockImplementationOnce(
          () => new Promise<Response>((resolve) => (resolveSecond = resolve)),
        );
      vi.stubGlobal('fetch', fetchMock);

      setAuth({ accessToken: jwtFor('user-1'), businessId: 'biz-conf-1' });

      render(
        <BusinessSettingsProvider>
          <ConfirmationConsumer />
        </BusinessSettingsProvider>,
      );

      // Defaults to false while loading
      expect(screen.getByTestId('confirm-state')).toHaveTextContent('|false');

      act(() => resolveFirst(profileResponse({ needsNameConfirmation: true })));
      await waitFor(() =>
        expect(screen.getByTestId('confirm-state')).toHaveTextContent('maya|true'),
      );

      // Never persisted to localStorage
      const cached = window.localStorage.getItem(businessSettingsCacheKey('biz-conf-1'));
      expect(cached).not.toBeNull();
      expect(cached).not.toContain('needsNameConfirmation');

      // Switching business resets needsNameConfirmation to false immediately before fetch settles
      act(() => setAuth({ accessToken: jwtFor('user-1'), businessId: 'biz-conf-2' }));
      expect(screen.getByTestId('confirm-state')).toHaveTextContent('|false');

      // Non-boolean / omitted value parses defensively as false
      act(() => resolveSecond(profileResponse({ needsNameConfirmation: 'yes' })));
      await waitFor(() =>
        expect(screen.getByTestId('confirm-state')).toHaveTextContent('maya|false'),
      );

      act(() => clearAuth());
      expect(screen.getByTestId('confirm-state')).toHaveTextContent('|false');
    });

    it('updates userName immediately on confirmActorName and rejects older out-of-order GET /api/business/me responses', async () => {
      const confirmHolder: {
        current: ((name: string, userId: string | null, bizId: string) => void) | null;
      } = { current: null };

      function OrderConsumer() {
        const { userName, needsNameConfirmation, confirmActorName } = useBusinessSettings();
        useEffect(() => {
          confirmHolder.current = confirmActorName;
        }, [confirmActorName]);
        return <p data-testid="confirm-order">{`${userName}|${String(needsNameConfirmation)}`}</p>;
      }

      let resolveStaleRead: (response: Response) => void = () => {};
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(profileResponse({ userName: 'maya', needsNameConfirmation: true }))
        .mockImplementationOnce(
          () => new Promise<Response>((resolve) => (resolveStaleRead = resolve)),
        );
      vi.stubGlobal('fetch', fetchMock);

      const token = jwtFor('user-a');
      setAuth({ accessToken: token, businessId: 'biz-order-1' });

      render(
        <BusinessSettingsProvider>
          <OrderConsumer />
        </BusinessSettingsProvider>,
      );

      await waitFor(() =>
        expect(screen.getByTestId('confirm-order')).toHaveTextContent('maya|true'),
      );

      act(() => clearAuth());
      setAuth({ accessToken: token, businessId: 'biz-order-1' });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      fetchMock.mockResolvedValueOnce(
        profileResponse({ userName: 'Farhana Rahman', needsNameConfirmation: false }),
      );
      act(() => {
        confirmHolder.current!('Farhana Rahman', 'user-a', 'biz-order-1');
      });

      await waitFor(() =>
        expect(screen.getByTestId('confirm-order')).toHaveTextContent('Farhana Rahman|false'),
      );

      // Now the older fetch (which had needsNameConfirmation: true) resolves late: must be dropped!
      await act(async () => {
        resolveStaleRead(profileResponse({ userName: 'maya', needsNameConfirmation: true }));
        await Promise.resolve();
      });

      expect(screen.getByTestId('confirm-order')).toHaveTextContent('Farhana Rahman|false');
    });

    it('drops confirmActorName when a different user signs into the same business (JWT and non-JWT)', async () => {
      const capturedForA: {
        current: ((name: string, userId: string | null, bizId: string) => void) | null;
      } = { current: null };

      function SwitchGuardConsumer() {
        const { userName, needsNameConfirmation, confirmActorName } = useBusinessSettings();
        useEffect(() => {
          if (!capturedForA.current) {
            capturedForA.current = confirmActorName;
          }
        }, [confirmActorName]);
        return <p data-testid="switch-guard">{`${userName}|${String(needsNameConfirmation)}`}</p>;
      }

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(profileResponse({ userName: 'usera', needsNameConfirmation: true }))
        .mockResolvedValueOnce(profileResponse({ userName: 'userb', needsNameConfirmation: true }))
        .mockResolvedValueOnce(
          profileResponse({ userName: 'nonjwta', needsNameConfirmation: true }),
        )
        .mockResolvedValueOnce(
          profileResponse({ userName: 'nonjwtb', needsNameConfirmation: true }),
        );
      vi.stubGlobal('fetch', fetchMock);

      // 1. JWT user A signs in, then user B signs into the same business
      setAuth({ accessToken: jwtFor('user-a'), businessId: 'biz-shared' });

      const { unmount } = render(
        <BusinessSettingsProvider>
          <SwitchGuardConsumer />
        </BusinessSettingsProvider>,
      );

      await waitFor(() =>
        expect(screen.getByTestId('switch-guard')).toHaveTextContent('usera|true'),
      );

      act(() => {
        clearAuth();
        setAuth({ accessToken: jwtFor('user-b'), businessId: 'biz-shared' });
      });

      await waitFor(() =>
        expect(screen.getByTestId('switch-guard')).toHaveTextContent('userb|true'),
      );

      // User A's late PATCH commit must be dropped
      act(() => {
        capturedForA.current!('User A Real Name', 'user-a', 'biz-shared');
      });
      expect(screen.getByTestId('switch-guard')).toHaveTextContent('userb|true');

      unmount();

      // 2. Non-JWT token (targetUserId === null) uses authSessionGeneration fallback
      capturedForA.current = null;
      setAuth({ accessToken: 'opaque-token-a', businessId: 'biz-shared' });
      render(
        <BusinessSettingsProvider>
          <SwitchGuardConsumer />
        </BusinessSettingsProvider>,
      );

      await waitFor(() =>
        expect(screen.getByTestId('switch-guard')).toHaveTextContent('nonjwta|true'),
      );
      const confirmFromGenA = capturedForA.current!;

      act(() => {
        clearAuth();
        setAuth({ accessToken: 'opaque-token-b', businessId: 'biz-shared' });
      });

      await waitFor(() =>
        expect(screen.getByTestId('switch-guard')).toHaveTextContent('nonjwtb|true'),
      );

      act(() => {
        confirmFromGenA('Opaque A Name', null, 'biz-shared');
      });
      expect(screen.getByTestId('switch-guard')).toHaveTextContent('nonjwtb|true');
    });

    it('updates immediately or refreshes cleanly when the same user switches businesses while PATCH is in flight', async () => {
      const confirmHolder: {
        current: ((name: string, userId: string | null, bizId: string) => void) | null;
      } = { current: null };

      function CrossBizConsumer() {
        const { businessId, userName, needsNameConfirmation, confirmActorName } =
          useBusinessSettings();
        useEffect(() => {
          confirmHolder.current = confirmActorName;
        }, [confirmActorName]);
        return (
          <p data-testid="cross-biz">{`${businessId}|${userName}|${String(needsNameConfirmation)}`}</p>
        );
      }

      let resolveBiz2Pending: (response: Response) => void = () => {};
      const fetchMock = vi
        .fn()
        // 1: biz-1 initial load
        .mockResolvedValueOnce(profileResponse({ userName: 'maya', needsNameConfirmation: true }))
        // 2: biz-2 already-loaded case
        .mockResolvedValueOnce(
          profileResponse({ name: 'Second Shop', userName: 'maya', needsNameConfirmation: true }),
        )
        // 3: biz-3 pending initial load (will be superseded by confirmActorName)
        .mockImplementationOnce(
          () => new Promise<Response>((resolve) => (resolveBiz2Pending = resolve)),
        )
        // 4: biz-3 fresh fetch triggered by confirmActorName
        .mockResolvedValueOnce(
          profileResponse({
            name: 'Third Shop',
            userName: 'Farhana Rahman',
            needsNameConfirmation: false,
          }),
        );
      vi.stubGlobal('fetch', fetchMock);

      const userToken = jwtFor('user-multi');
      setAuth({ accessToken: userToken, businessId: 'biz-1' });

      render(
        <BusinessSettingsProvider>
          <CrossBizConsumer />
        </BusinessSettingsProvider>,
      );

      await waitFor(() =>
        expect(screen.getByTestId('cross-biz')).toHaveTextContent('biz-1|maya|true'),
      );

      // Case A: same user switches to biz-2 whose liveSnapshot loads before PATCH returns
      act(() => setAuth({ accessToken: userToken, businessId: 'biz-2' }));
      await waitFor(() =>
        expect(screen.getByTestId('cross-biz')).toHaveTextContent('biz-2|maya|true'),
      );

      act(() => {
        confirmHolder.current!('Farhana Rahman', 'user-multi', 'biz-1');
      });
      expect(screen.getByTestId('cross-biz')).toHaveTextContent('biz-2|Farhana Rahman|false');

      // Case B: same user switches to biz-3 whose liveSnapshot has NOT loaded yet
      act(() => setAuth({ accessToken: userToken, businessId: 'biz-3' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
      expect(screen.getByTestId('cross-biz')).toHaveTextContent('biz-3||false');

      act(() => {
        confirmHolder.current!('Farhana Rahman', 'user-multi', 'biz-2');
      });

      await waitFor(() =>
        expect(screen.getByTestId('cross-biz')).toHaveTextContent('biz-3|Farhana Rahman|false'),
      );

      // Late stale biz-3 response resolving afterwards must be dropped
      await act(async () => {
        resolveBiz2Pending(profileResponse({ userName: 'maya', needsNameConfirmation: true }));
        await Promise.resolve();
      });
      expect(screen.getByTestId('cross-biz')).toHaveTextContent('biz-3|Farhana Rahman|false');
    });
  });
});
