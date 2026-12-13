import NextLink from 'next/link';
import { ThemeToggle } from '@/components/theme/theme';
import { BrandMark } from './brand-mark';
import { HeaderAuthActions } from './header-auth-actions';
import { MobileNav } from './mobile-nav';
import { PrimaryNav } from './primary-nav';

/**
 * Shared public marketing header (AC-2, AC-3, AC-4).
 * Below `md`, shows only the logo, ThemeToggle, and mobile menu button so
 * nothing overflows at 320px.
 */
export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 py-2.5 lg:gap-3 lg:px-8">
        <NextLink
          href="/"
          prefetch={false}
          className="inline-flex min-h-11 shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          <BrandMark compact />
        </NextLink>

        <PrimaryNav />

        <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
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
