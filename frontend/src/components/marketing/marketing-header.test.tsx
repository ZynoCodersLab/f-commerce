import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { clearAuth, setAuth } from '@/lib/auth-client';
import { MarketingHeader } from './marketing-header';
import { MarketingFooter } from './marketing-footer';

let currentPathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a data-next-link="true" href={href} {...props}>
      {children}
    </a>
  ),
}));

describe('MarketingHeader and MarketingFooter', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAuth();
    currentPathname = '/';
  });

  it('renders Sign in and Start free in SSR output even when storage has no server state (AC-3)', () => {
    const html = renderToStaticMarkup(
      <ThemeBoundary>
        <MarketingHeader />
      </ThemeBoundary>,
    );

    expect(html).toContain('Sign in');
    expect(html).toContain('Start free');
    expect(html).not.toContain('Go to dashboard');
  });

  it('swaps header actions to Go to dashboard when signed in and updates across tabs (AC-3, AC-4)', () => {
    setAuth({ accessToken: 'tok-1', businessId: 'biz-1' });

    render(
      <ThemeBoundary>
        <MarketingHeader />
      </ThemeBoundary>,
    );

    const dashboardLink = screen.getByRole('link', { name: /^go to dashboard$/i });
    expect(dashboardLink).toHaveAttribute('href', '/dashboard');
    expect(dashboardLink).not.toHaveAttribute('data-next-link');
    expect(screen.queryByRole('link', { name: /^sign in$/i })).toBeNull();

    // Cross-tab sign out removes storage and fires a storage event.
    act(() => {
      window.localStorage.removeItem('accessToken');
      window.localStorage.removeItem('businessId');
      window.dispatchEvent(new StorageEvent('storage', { key: 'accessToken', newValue: null }));
    });

    const signInLink = screen.getByRole('link', { name: /^sign in$/i });
    const startFreeLink = screen.getByRole('link', { name: /^start free$/i });
    expect(signInLink).toHaveAttribute('href', '/login');
    expect(signInLink).not.toHaveAttribute('data-next-link');
    expect(startFreeLink).toHaveAttribute('href', '/login?mode=register');
    expect(startFreeLink).not.toHaveAttribute('data-next-link');
  });

  it('marks the active route with aria-current="page" and uses plain anchor for /contact (AC-2, AC-4)', () => {
    currentPathname = '/pricing';

    render(
      <ThemeBoundary>
        <MarketingHeader />
        <MarketingFooter />
      </ThemeBoundary>,
    );

    const pricingLinks = screen.getAllByRole('link', { name: /^pricing$/i });
    expect(pricingLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of pricingLinks) {
      expect(link).toHaveAttribute('aria-current', 'page');
      expect(link).toHaveAttribute('data-next-link', 'true');
    }

    const contactLink = screen.getByRole('link', { name: /^contact$/i });
    expect(contactLink).toHaveAttribute('href', '/contact');
    expect(contactLink).not.toHaveAttribute('data-next-link');
  });

  it('opens mobile navigation disclosure, closes on Escape, and returns focus to the toggle button (AC-2)', async () => {
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <MarketingHeader />
      </ThemeBoundary>,
    );

    const toggle = screen.getByRole('button', { name: /open menu/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panelId = toggle.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(panelId!)).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(panelId!)).toBeNull();
    expect(toggle).toHaveFocus();
  });
});
