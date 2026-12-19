import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { SITE_CONTENT } from '@/content/marketing/site';
import { clearAuth, setAuth } from '@/lib/auth-client';
import { requiresHardNavigation } from './hard-nav-link';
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
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => {
    void _prefetch;
    return (
      <a data-next-link="true" href={href} {...props}>
        {children}
      </a>
    );
  },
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

  it('updates header actions on cross-tab sign-in, closes mobile panel on outside mousedown or link click, and swaps mobile auth actions (AC-2, AC-3, AC-4)', async () => {
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <MarketingHeader />
      </ThemeBoundary>,
    );

    expect(screen.getByRole('link', { name: /^sign in$/i })).toBeInTheDocument();

    // Cross-tab sign-in updates desktop header without reload.
    act(() => {
      window.localStorage.setItem('accessToken', 'tok-tab-2');
      window.localStorage.setItem('businessId', 'biz-tab-2');
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'accessToken', newValue: 'tok-tab-2' }),
      );
    });
    expect(screen.getByRole('link', { name: /^go to dashboard$/i })).toHaveAttribute(
      'href',
      '/dashboard',
    );

    // Mobile panel opens, toggles aria-label, shows stacked Go to dashboard, and closes on outside mousedown.
    currentPathname = '/features';
    const openBtn = screen.getByRole('button', { name: 'Open menu' });
    await user.click(openBtn);
    const closeBtn = screen.getByRole('button', { name: 'Close menu' });
    expect(closeBtn).toHaveAttribute('aria-expanded', 'true');
    const panelId = closeBtn.getAttribute('aria-controls')!;
    const panel = document.getElementById(panelId)!;
    expect(panel.querySelector('a[aria-current="page"]')).toHaveAttribute('href', '/features');
    expect(panel.querySelector('a[href="/dashboard"]')).not.toBeNull();

    fireEvent.mouseDown(document.body);
    expect(document.getElementById(panelId)).toBeNull();

    // Reopen and choose a link -> closes panel and returns focus to the toggle button.
    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const mobilePanel = document.getElementById(
      screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-controls')!,
    )!;
    const pricingMobileLink = mobilePanel.querySelector('a[href="/pricing"]') as HTMLAnchorElement;
    await user.click(pricingMobileLink);
    expect(document.getElementById(panelId)).toBeNull();
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus();
  });

  it('renders MarketingFooter columns, the external Facebook link, copyright line, and requiresHardNavigation boundaries (AC-2, AC-4)', () => {
    render(
      <ThemeBoundary>
        <MarketingFooter />
      </ThemeBoundary>,
    );

    expect(screen.getByRole('heading', { name: 'Product' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Company' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Legal' })).toBeInTheDocument();

    for (const softHref of [
      '/features',
      '/pricing',
      '/customer-stories',
      '/faq',
      '/about',
      '/privacy',
      '/terms',
    ]) {
      const link = document.querySelector(`footer a[href="${softHref}"]`);
      expect(link).toHaveAttribute('data-next-link', 'true');
    }
    const contactLink = document.querySelector('footer a[href="/contact"]');
    expect(contactLink).not.toHaveAttribute('data-next-link');

    const facebookLink = screen.getByRole('link', { name: /^facebook$/i });
    expect(facebookLink).toHaveAttribute('href', SITE_CONTENT.facebookUrl);
    expect(facebookLink).toHaveAttribute('target', '_blank');
    expect(facebookLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: /^whatsapp$/i })).not.toBeInTheDocument();

    const year = new Date().getFullYear();
    expect(screen.getByText(`© ${year} F Commerce Order Desk`)).toBeInTheDocument();

    expect(requiresHardNavigation('/contact')).toBe(true);
    expect(requiresHardNavigation('/contact?topic=SALES')).toBe(true);
    expect(requiresHardNavigation('/contact#form')).toBe(true);
    expect(requiresHardNavigation('/login')).toBe(true);
    expect(requiresHardNavigation('/login?mode=register')).toBe(true);
    expect(requiresHardNavigation('/login#top')).toBe(true);
    expect(requiresHardNavigation('/dashboard')).toBe(true);
    expect(requiresHardNavigation('/dashboard/orders')).toBe(true);
    expect(requiresHardNavigation('/dashboard?range=today')).toBe(true);
    expect(requiresHardNavigation('/')).toBe(false);
    expect(requiresHardNavigation('/pricing')).toBe(false);
    expect(requiresHardNavigation('/features#orders')).toBe(false);
  });
});
