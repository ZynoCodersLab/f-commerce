import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeBoundary } from '@/components/theme/theme';
import { setAuth } from '@/lib/auth-client';
import { AppShell } from './shell';

// jsdom does not load globals.css, so mirror the app logo rules that decide
// which image is visible. Keep these selectors in sync with globals.css.
const appLogoStyles = document.createElement('style');
appLogoStyles.textContent = `
  .app-logo-dark { display: none; }
  :root[data-theme='dark'] .app-logo-light { display: none; }
  :root[data-theme='dark'] .app-logo-dark { display: block; }
`;
document.head.append(appLogoStyles);

// The shell only reads settings; the provider has its own suite.
const { nav, replaceMock, confirmActorNameMock, settings } = vi.hoisted(() => ({
  nav: { pathname: '/dashboard' },
  replaceMock: vi.fn(),
  confirmActorNameMock: vi.fn(),
  settings: {
    businessId: 'biz-1',
    currency: '',
    timezone: 'Asia/Dhaka',
    name: 'Maya Traders',
    logoUrl: null as string | null,
    role: 'OWNER' as 'OWNER' | 'STAFF' | null,
    userName: 'Ziaus Rahman',
    userEmail: 'ziaus@example.com',
    needsNameConfirmation: false,
    mounted: false,
    confirmActorName: vi.fn(),
  },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock('@/components/business/business-settings-provider', () => ({
  useBusinessSettings: () => settings,
}));

function renderShell() {
  return render(
    <ThemeBoundary>
      <AppShell>
        <p>Page content</p>
      </AppShell>
    </ThemeBoundary>,
  );
}

describe('AppShell business day', () => {
  beforeEach(() => {
    window.localStorage.clear();
    replaceMock.mockClear();
    confirmActorNameMock.mockClear();
    nav.pathname = '/dashboard';
    settings.businessId = 'biz-1';
    settings.currency = '';
    settings.timezone = 'Asia/Dhaka';
    settings.name = 'Maya Traders';
    settings.logoUrl = null;
    settings.role = 'OWNER';
    settings.userName = 'Ziaus Rahman';
    settings.userEmail = 'ziaus@example.com';
    settings.needsNameConfirmation = false;
    settings.mounted = false;
    settings.confirmActorName = confirmActorNameMock;

    // 20:00 UTC is already the next day in Dhaka, so the browser day and the
    // business day disagree at this instant.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-25T20:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the light app logo in light mode beside the product name in the sidebar and mobile header', () => {
    const { container } = renderShell();
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });

    expect(within(sidebar).getByText('F Commerce')).toBeVisible();
    expect(within(sidebar).getByText('Order Desk')).toBeVisible();

    const lightLogos = Array.from(container.querySelectorAll('img[src="/logo-light.png"]'));
    const darkLogos = Array.from(container.querySelectorAll('img[src="/logo-dark.png"]'));
    expect(lightLogos).toHaveLength(2);
    expect(darkLogos).toHaveLength(2);
    expect(sidebar.querySelector('img[src="/logo-light.png"]')).toBeVisible();
    expect(sidebar.querySelector('img[src="/logo-dark.png"]')).not.toBeVisible();
    for (const logo of lightLogos) expect(logo).toBeVisible();
    for (const logo of darkLogos) expect(logo).not.toBeVisible();
  });

  it('switches the app logo to logo-dark in dark mode and back to logo-light in light mode', async () => {
    const user = userEvent.setup();
    const { container } = renderShell();
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });

    await user.click(within(sidebar).getByRole('button', { name: 'Use dark theme' }));

    for (const logo of container.querySelectorAll('img[src="/logo-dark.png"]')) {
      expect(logo).toBeVisible();
    }
    for (const logo of container.querySelectorAll('img[src="/logo-light.png"]')) {
      expect(logo).not.toBeVisible();
    }

    await user.click(within(sidebar).getByRole('button', { name: 'Use light theme' }));

    for (const logo of container.querySelectorAll('img[src="/logo-light.png"]')) {
      expect(logo).toBeVisible();
    }
    for (const logo of container.querySelectorAll('img[src="/logo-dark.png"]')) {
      expect(logo).not.toBeVisible();
    }
  });

  it('uses logo-dark when the system color scheme changes to dark without a stored override', async () => {
    let matches = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation(() => ({
        get matches() {
          return matches;
        },
        addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
      })),
    );

    const { container } = renderShell();
    expect(container.querySelector('img[src="/logo-light.png"]')).toBeVisible();
    expect(container.querySelector('img[src="/logo-dark.png"]')).not.toBeVisible();

    matches = true;
    act(() => {
      for (const listener of listeners) listener();
    });

    await waitFor(() => {
      expect(container.querySelector('img[src="/logo-dark.png"]')).toBeVisible();
      expect(container.querySelector('img[src="/logo-light.png"]')).not.toBeVisible();
    });
  });

  it('shows the uploaded business logo beside the business name', () => {
    settings.logoUrl = 'https://res.cloudinary.com/demo/logo.png';

    renderShell();

    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    expect(within(sidebar).getByText('Maya Traders')).toBeVisible();
    expect(
      sidebar.querySelector('img[src="https://res.cloudinary.com/demo/logo.png"]'),
    ).not.toBeNull();
  });

  it('shows the business initials when no logo is uploaded', () => {
    renderShell();

    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    expect(within(sidebar).getByText('MT')).toBeVisible();
  });

  // covers AC-7: the workspace badge names the business zone and currency.
  it('prints the business timezone and currency in the workspace badge', () => {
    settings.currency = 'EUR';
    settings.timezone = 'Europe/Berlin';
    settings.mounted = true;

    renderShell();

    expect(
      within(screen.getByRole('complementary', { name: 'Sidebar' })).getByText(
        'Europe/Berlin · EUR',
      ),
    ).toBeVisible();
  });

  it('shows the workspace badge in the mobile header', () => {
    settings.currency = 'EUR';
    settings.timezone = 'Europe/Berlin';
    settings.mounted = true;

    renderShell();

    expect(within(screen.getByRole('banner')).getByText('Europe/Berlin · EUR')).toBeVisible();
  });

  it('keeps the badge readable when the currency is unknown', () => {
    settings.timezone = 'America/New_York';
    settings.mounted = true;

    renderShell();

    expect(
      within(screen.getByRole('complementary', { name: 'Sidebar' })).getByText('America/New_York'),
    ).toBeVisible();
  });

  // The mobile top row carries the logo, the day, the theme switcher, and the
  // menu button; the menu still reaches Settings and closes.
  it('opens the More sheet from the header menu button and closes it', async () => {
    settings.currency = 'BDT';
    settings.mounted = true;
    const user = userEvent.setup();

    renderShell();

    const header = screen.getByRole('banner');
    expect(within(header).getByRole('button', { name: /theme/i })).toBeVisible();

    await user.click(within(header).getByRole('button', { name: /open navigation/i }));

    const sheet = screen.getByRole('dialog', { name: /more/i });
    expect(within(sheet).getByRole('link', { name: /settings/i })).toBeVisible();

    await user.click(within(sheet).getByRole('button', { name: /close/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  // The deeper team route lives inside settings, so only the team link is current.
  it('marks only the deepest nav match active on a nested page', async () => {
    nav.pathname = '/settings/team';
    const user = userEvent.setup();

    renderShell();

    await user.click(screen.getByRole('button', { name: /open navigation/i }));

    const sheet = screen.getByRole('dialog', { name: /more/i });
    expect(within(sheet).getByRole('link', { name: /team/i })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(sheet).getByRole('link', { name: /settings/i })).not.toHaveAttribute(
      'aria-current',
    );
  });

  // covers AC-9: the header date follows the business zone, not the browser zone.
  it('shows the business calendar day in the header, not the UTC day', () => {
    settings.timezone = 'Asia/Dhaka';
    settings.mounted = true;

    renderShell();

    const day = screen.getByText('Monday, 26 October');
    expect(day.tagName).toBe('TIME');
    expect(day).toHaveAttribute('dateTime', '2026-10-26');
    expect(screen.queryByText('Sunday, 25 October')).toBeNull();
  });

  // covers AC-7: the day is recomputed at render, so a render after business
  // midnight shows the new day without waiting for a timer.
  it('shows the next business day on the next render after midnight', () => {
    settings.timezone = 'Asia/Dhaka';
    settings.mounted = true;

    const { rerender } = renderShell();
    expect(screen.getByText('Monday, 26 October')).toBeVisible();

    vi.setSystemTime(new Date('2026-10-26T20:00:00.000Z'));
    rerender(
      <ThemeBoundary>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </ThemeBoundary>,
    );

    const day = screen.getByText('Tuesday, 27 October');
    expect(day).toHaveAttribute('dateTime', '2026-10-27');
    expect(screen.queryByText('Monday, 26 October')).toBeNull();
  });

  // covers AC-9: the day waits for the client clock instead of guessing.
  it('shows no day until the client clock is known', () => {
    const { container } = renderShell();

    expect(container.querySelector('time')).toBeNull();
    expect(
      within(screen.getByRole('complementary', { name: 'Sidebar' })).getByText('Asia/Dhaka'),
    ).toBeVisible();
  });

  it('logs out from the sidebar and returns to sign in', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => ({ status: 200 }) as Response);
    vi.stubGlobal('fetch', fetchMock);
    setAuth({ accessToken: 'tok', businessId: 'biz-1' });

    renderShell();

    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    await user.click(within(sidebar).getByRole('button', { name: /log out/i }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/login'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
    expect(window.localStorage.getItem('accessToken')).toBeNull();
    expect(window.localStorage.getItem('businessId')).toBeNull();
  });

  it('offers log out from the More sheet on mobile', async () => {
    const user = userEvent.setup();

    renderShell();

    await user.click(screen.getByRole('button', { name: /open navigation/i }));

    expect(
      within(screen.getByRole('dialog', { name: /more/i })).getByRole('button', {
        name: /log out/i,
      }),
    ).toBeVisible();
  });

  // covers AC-21: Payments appears in desktop sidebar and mobile More sheet while bottom nav stays 5 slots.
  it('places Payments in the desktop sidebar and mobile More sheet while keeping the bottom bar at 5 slots', async () => {
    const user = userEvent.setup();
    renderShell();

    const sidebarNav = within(screen.getByRole('complementary', { name: 'Sidebar' })).getByRole(
      'navigation',
      { name: 'Primary navigation' },
    );
    expect(within(sidebarNav).getByRole('link', { name: 'Payments' })).toHaveAttribute(
      'href',
      '/payments',
    );

    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    const mobileLinks = within(mobileNav).getAllByRole('link');
    const mobileButtons = within(mobileNav).getAllByRole('button');
    expect(mobileLinks.length + mobileButtons.length).toBe(5);
    expect(within(mobileNav).queryByRole('link', { name: 'Payments' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /open navigation/i }));
    const sheet = screen.getByRole('dialog', { name: /more/i });
    expect(within(sheet).getByRole('link', { name: 'Payments' })).toHaveAttribute(
      'href',
      '/payments',
    );
  });

  // covers spec 0012 AC-1
  it('omits the retired /reports link and sample dashboard copy from AppShell (AC-1)', async () => {
    const user = userEvent.setup();
    renderShell();

    expect(screen.queryByRole('link', { name: /reports/i })).toBeNull();
    expect(screen.queryByText(/keep today moving/i)).toBeNull();
    expect(screen.queryByText(/nusrat jahan/i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /open navigation/i }));
    const sheet = screen.getByRole('dialog', { name: /more/i });
    expect(within(sheet).queryByRole('link', { name: /reports/i })).toBeNull();
  });

  // covers spec 0012 AC-1: header greeting uses business timezone hour and signed-in person's name (with email fallback).
  it('greets the signed in user by time of day, falls back to email, and never greets with business name or Maya (AC-1)', () => {
    settings.name = 'Dhaka Loom';
    settings.timezone = 'Asia/Dhaka';
    settings.userName = 'Ziaus Rahman';
    settings.userEmail = 'ziaus@example.com';
    settings.mounted = true;

    // 20:00 UTC is 02:00 in Asia/Dhaka (morning).
    const { rerender } = renderShell();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Good morning, Ziaus Rahman',
    );
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveTextContent('Dhaka Loom');
    expect(screen.queryByText(/maya/i)).toBeNull();

    // 14:00 UTC is 20:00 in Asia/Dhaka (evening).
    vi.setSystemTime(new Date('2026-10-26T14:00:00.000Z'));
    rerender(
      <ThemeBoundary>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </ThemeBoundary>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Good evening, Ziaus Rahman',
    );

    // 08:00 UTC is 14:00 in Asia/Dhaka (afternoon).
    vi.setSystemTime(new Date('2026-10-26T08:00:00.000Z'));
    rerender(
      <ThemeBoundary>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </ThemeBoundary>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Good afternoon, Ziaus Rahman',
    );

    // When the signed-in user has no name, falls back to their email address.
    settings.userName = '   ';
    settings.userEmail = 'seller@example.com';
    rerender(
      <ThemeBoundary>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </ThemeBoundary>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Good afternoon, seller@example.com',
    );

    // When neither name nor email is loaded yet, renders the time greeting without a trailing comma.
    settings.userName = '';
    settings.userEmail = '';
    rerender(
      <ThemeBoundary>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </ThemeBoundary>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Good afternoon');

    // Before mount, falls back to a hydration-safe label without reading the client clock.
    settings.mounted = false;
    rerender(
      <ThemeBoundary>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </ThemeBoundary>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome');
  });

  // covers spec 0010 AC-21: desktop More sheet does not duplicate Payments from the desktop sidebar.
  it('omits Payments from the More sheet when opened from the desktop sidebar while keeping it in mobile More', async () => {
    const user = userEvent.setup();
    renderShell();

    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    await user.click(within(sidebar).getByRole('button', { name: 'More' }));

    const desktopSheet = screen.getByRole('dialog', { name: /more/i });
    expect(within(desktopSheet).queryByRole('link', { name: 'Payments' })).toBeNull();
    expect(within(desktopSheet).getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(within(desktopSheet).getByRole('link', { name: 'Team' })).toHaveAttribute(
      'href',
      '/settings/team',
    );
    expect(within(desktopSheet).getByRole('link', { name: 'Support' })).toHaveAttribute(
      'href',
      '/support',
    );

    await user.click(within(desktopSheet).getByRole('button', { name: /close/i }));

    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    await user.click(within(mobileNav).getByRole('button', { name: 'More' }));
    const mobileSheet = screen.getByRole('dialog', { name: /more/i });
    expect(within(mobileSheet).getByRole('link', { name: 'Payments' })).toHaveAttribute(
      'href',
      '/payments',
    );
    expect(within(mobileSheet).getByRole('link', { name: 'Support' })).toHaveAttribute(
      'href',
      '/support',
    );
  });

  it('shows Staff workspace in the sidebar when the active role is STAFF', () => {
    settings.name = 'Dhaka Loom';
    settings.role = 'STAFF';
    renderShell();

    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    expect(within(sidebar).getByText('Staff workspace')).toBeVisible();
    expect(within(sidebar).queryByText('Owner workspace')).toBeNull();
  });

  // covers spec 0013 AC-11 & AC-12: non-blocking confirmation banner inside AppShell
  describe('owner name confirmation banner', () => {
    it('stays hidden when needsNameConfirmation is false', () => {
      settings.needsNameConfirmation = false;
      renderShell();

      expect(screen.queryByRole('region', { name: 'Confirm your display name' })).toBeNull();
    });

    it('renders the accessible banner with empty input, Save, Keep current name, and no dismiss control', () => {
      settings.userName = 'maya';
      settings.needsNameConfirmation = true;
      renderShell();

      const region = screen.getByRole('region', { name: 'Confirm your display name' });
      expect(region).toBeVisible();
      expect(within(region).getByText('maya')).toBeVisible();

      const input = within(region).getByLabelText('Your name');
      expect(input).toHaveAttribute('id', 'confirm-owner-name');
      expect(input).toHaveAttribute('autocomplete', 'name');
      expect(input).toHaveAttribute('maxlength', '120');
      expect(input).toHaveValue('');

      expect(within(region).getByRole('button', { name: 'Save' })).toHaveAttribute(
        'type',
        'submit',
      );
      expect(within(region).getByRole('button', { name: 'Keep current name' })).toHaveAttribute(
        'type',
        'button',
      );
      expect(within(region).queryByRole('button', { name: /dismiss|close|later/i })).toBeNull();
    });

    it('hides Keep current name when the stored userName is blank or fails PersonNameSchema', () => {
      settings.needsNameConfirmation = true;
      settings.userName = '   ';
      const { rerender } = renderShell();

      const region = screen.getByRole('region', { name: 'Confirm your display name' });
      expect(within(region).queryByRole('button', { name: 'Keep current name' })).toBeNull();

      settings.userName = 'Bad\nName';
      rerender(
        <ThemeBoundary>
          <AppShell>
            <p>Page content</p>
          </AppShell>
        </ThemeBoundary>,
      );
      expect(within(region).queryByRole('button', { name: 'Keep current name' })).toBeNull();
    });

    it('validates Save client-side, disables controls with Saving..., and calls confirmActorName on 200', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const payloadSegment = btoa(JSON.stringify({ userId: 'owner-1' }))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      setAuth({ accessToken: `hdr.${payloadSegment}.sig`, businessId: 'biz-1' });

      let resolvePatch: (response: Response) => void = () => {};
      const fetchMock = vi.fn(() => new Promise<Response>((resolve) => (resolvePatch = resolve)));
      vi.stubGlobal('fetch', fetchMock);

      settings.userName = 'maya';
      settings.needsNameConfirmation = true;
      renderShell();

      const region = screen.getByRole('region', { name: 'Confirm your display name' });
      const input = within(region).getByLabelText('Your name');
      const saveBtn = within(region).getByRole('button', { name: 'Save' });

      // Client validation blocks blank submit and sets aria-invalid + aria-describedby + alert
      await user.click(saveBtn);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAttribute('aria-describedby', 'confirm-owner-name-error');
      expect(within(region).getByRole('alert')).toHaveTextContent('Name is required');
      expect(input).toHaveFocus();

      // Valid padded Bengali name submits trimmed value and shows busy Saving... state
      await user.type(input, '  ফারহানা রহমান  ');
      await user.click(saveBtn);

      expect(input).toBeDisabled();
      expect(within(region).getByRole('button', { name: 'Saving...' })).toBeDisabled();
      expect(within(region).getByRole('button', { name: 'Keep current name' })).toBeDisabled();

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/me/name',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ name: 'ফারহানা রহমান' }),
        }),
      );

      await act(async () => {
        resolvePatch(
          new Response(
            JSON.stringify({
              name: 'ফারহানা রহমান',
              nameConfirmedAt: '2026-12-04T10:00:00.000Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      });

      await waitFor(() => {
        expect(confirmActorNameMock).toHaveBeenCalledWith('ফারহানা রহমান', 'owner-1', 'biz-1');
      });
    });

    it('submits trimmed current name with Keeping... busy label when Keep current name is clicked', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      setAuth({ accessToken: 'opaque-tok', businessId: 'biz-1' });

      let resolvePatch: (response: Response) => void = () => {};
      const fetchMock = vi.fn(() => new Promise<Response>((resolve) => (resolvePatch = resolve)));
      vi.stubGlobal('fetch', fetchMock);

      settings.userName = '  maya  ';
      settings.needsNameConfirmation = true;
      renderShell();

      const region = screen.getByRole('region', { name: 'Confirm your display name' });
      await user.click(within(region).getByRole('button', { name: 'Keep current name' }));

      expect(within(region).getByRole('button', { name: 'Keeping...' })).toBeDisabled();
      expect(within(region).getByRole('button', { name: 'Save' })).toBeDisabled();
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/me/name',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ name: 'maya' }),
        }),
      );

      await act(async () => {
        resolvePatch(
          new Response(
            JSON.stringify({ name: 'maya', nameConfirmedAt: '2026-12-04T10:00:00.000Z' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      });

      await waitFor(() => {
        expect(confirmActorNameMock).toHaveBeenCalledWith('maya', null, 'biz-1');
      });
    });

    it('re-enables controls, keeps typed text, and announces exact errors for 400, 401, 404, 429, 500, unexpected status, and network failure', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      setAuth({ accessToken: 'tok', businessId: 'biz-1' });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ error: 'VALIDATION_ERROR', message: 'Server invalid name' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        // 401 triggers refresh -> refresh unavailable (500) -> 401 returned to banner
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
        )
        .mockResolvedValueOnce(new Response('refresh down', { status: 503 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'NOT_FOUND', message: 'User not found' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: 'RATE_LIMITED',
              message: 'Too many requests. Please try again later.',
            }),
            { status: 429, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'INTERNAL_ERROR', message: 'boom' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockRejectedValueOnce(new Error('network down'));
      vi.stubGlobal('fetch', fetchMock);

      settings.userName = 'maya';
      settings.needsNameConfirmation = true;
      renderShell();

      const region = screen.getByRole('region', { name: 'Confirm your display name' });
      const input = within(region).getByLabelText('Your name');
      const saveBtn = within(region).getByRole('button', { name: 'Save' });

      await user.type(input, 'Farhana Rahman');

      const expectedMessages = [
        'Server invalid name',
        'Your session expired. Sign in again to save your name.',
        'User not found',
        'Too many requests. Please try again later.',
        'Could not save your name. Please try again.',
        'Could not save your name. Please try again.',
        'Could not save your name. Please try again.',
      ];

      for (const expected of expectedMessages) {
        await user.click(saveBtn);
        expect(await within(region).findByRole('alert')).toHaveTextContent(expected);
        expect(input).toHaveValue('Farhana Rahman');
        expect(input).toBeEnabled();
        expect(saveBtn).toBeEnabled();
      }
      expect(confirmActorNameMock).not.toHaveBeenCalled();
    });
  });
});
