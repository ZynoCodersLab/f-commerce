import type { Metadata } from 'next';
import NextLink from 'next/link';
import { ArrowRight } from 'lucide-react';
import { APP_LOGIN_HREF } from '@/lib/marketing-routes';
import { NOT_FOUND_CONTENT } from '@/content/marketing/not-found';
import { SITE_CONTENT } from '@/content/marketing/site';
import { BrandMark } from '@/components/marketing/brand-mark';
import { HardNavLink } from '@/components/marketing/hard-nav-link';

const BUILD_YEAR = new Date().getFullYear();

export const metadata: Metadata = {
  title: NOT_FOUND_CONTENT.metaTitle,
  description: NOT_FOUND_CONTENT.metaDescription,
  robots: { index: false, follow: false },
};

/**
 * Lightweight server-only 404 surface (AC-22).
 * Deliberately mounts no client islands (no HeaderAuthActions, no MobileNav,
 * no ThemeToggle) because Next.js bundles `not-found.tsx` with every route.
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:px-8">
          <NextLink
            href="/"
            className="inline-flex min-h-11 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            <BrandMark compact />
          </NextLink>

          <nav aria-label={SITE_CONTENT.navAriaLabel} className="flex items-center gap-2 sm:gap-4">
            <NextLink
              href="/pricing"
              className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-body transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              {NOT_FOUND_CONTENT.navPricingLabel}
            </NextLink>
            <HardNavLink
              href={APP_LOGIN_HREF}
              className="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-3.5 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              {NOT_FOUND_CONTENT.signInLabel}
            </HardNavLink>
          </nav>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
        <div className="w-full max-w-xl rounded-xl border border-border bg-surface p-8 shadow-card sm:p-10">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-sky-strong">
            {NOT_FOUND_CONTENT.codeLabel}
          </p>
          <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
            {NOT_FOUND_CONTENT.heading}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-body">
            {NOT_FOUND_CONTENT.description}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <NextLink
              href="/"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-sky px-5 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              <span>{NOT_FOUND_CONTENT.homeLabel}</span>
              <ArrowRight aria-hidden="true" size={16} />
            </NextLink>
            <NextLink
              href="/pricing"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-canvas px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              {NOT_FOUND_CONTENT.pricingLabel}
            </NextLink>
            <HardNavLink
              href={APP_LOGIN_HREF}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-canvas px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              {NOT_FOUND_CONTENT.signInLabel}
            </HardNavLink>
          </div>
        </div>
      </main>

      <footer className="border-t border-border bg-surface py-6">
        <div className="mx-auto w-full max-w-6xl px-4 text-sm text-muted sm:px-6 lg:px-8">
          <p>{`© ${BUILD_YEAR} ${SITE_CONTENT.productName}`}</p>
        </div>
      </footer>
    </div>
  );
}
