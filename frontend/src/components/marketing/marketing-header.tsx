import { HEADER_NAV_ROUTES } from '@/lib/marketing-routes';
import { SITE_CONTENT } from '@/content/marketing/site';
import { ThemeToggle } from '@/components/theme/theme';
import { ActiveMarketingLink } from './active-marketing-link';
import { BrandMark } from './brand-mark';
import { HeaderAuthActions } from './header-auth-actions';
import { MobileNav } from './mobile-nav';

/**
 * Shared public marketing header (AC-2, AC-3, AC-4).
 * Below `md`, shows only the logo, ThemeToggle, and mobile menu button so
 * nothing overflows at 320px.
 */
export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
        <ActiveMarketingLink
          href="/"
          className="inline-flex min-h-11 shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          <BrandMark compact />
        </ActiveMarketingLink>

        <nav aria-label={SITE_CONTENT.navAriaLabel} className="hidden md:block">
          <ul className="flex items-center gap-1">
            {HEADER_NAV_ROUTES.map((route) => (
              <li key={route.href}>
                <ActiveMarketingLink
                  href={route.href}
                  className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  activeClassName="bg-sky-soft font-semibold text-sky-strong underline decoration-2 underline-offset-4"
                  inactiveClassName="text-body hover:bg-surface-muted hover:text-ink"
                >
                  {route.label}
                </ActiveMarketingLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          <div className="hidden md:block">
            <HeaderAuthActions />
          </div>
          <MobileNav />
        </div>
      </div>
    </header>
  );
}
