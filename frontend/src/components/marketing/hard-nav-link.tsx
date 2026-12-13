import type { AnchorHTMLAttributes, ReactNode } from 'react';
import NextLink from 'next/link';

/**
 * Routes that require a full document navigation from marketing pages so the
 * browser adopts the target route's Content Security Policy (AC-4, AC-19):
 * - `/contact` adds Cloudflare Turnstile to `script-src` and `frame-src`.
 * - App routes (`/login`, `/dashboard`, etc.) keep `frame-src 'none'` to
 *   protect the localStorage access token.
 */
export function requiresHardNavigation(href: string): boolean {
  return (
    href === '/contact' ||
    href.startsWith('/contact?') ||
    href.startsWith('/contact#') ||
    href === '/login' ||
    href.startsWith('/login?') ||
    href.startsWith('/login#') ||
    href === '/dashboard' ||
    href.startsWith('/dashboard/') ||
    href.startsWith('/dashboard?')
  );
}

type HardNavLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  children: ReactNode;
};

/**
 * Plain anchor enforcing a full browser document load for CSP boundaries
 * (AC-4). Keeping the single lint suppression here ensures app and `/contact`
 * links never silently become client-side navigations.
 */
export function HardNavLink({ href, children, ...props }: HardNavLinkProps) {
  return (
    <a href={href} {...props}>
      {children}
    </a>
  );
}

type MarketingLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  children: ReactNode;
};

/**
 * Uses a full document load for `/contact` and app routes (AC-4), and
 * `next/link` for client-side navigation between all other marketing pages.
 */
export function MarketingLink({ href, children, ...props }: MarketingLinkProps) {
  if (requiresHardNavigation(href)) {
    return (
      <HardNavLink href={href} {...props}>
        {children}
      </HardNavLink>
    );
  }

  return (
    <NextLink href={href} prefetch={false} {...props}>
      {children}
    </NextLink>
  );
}
