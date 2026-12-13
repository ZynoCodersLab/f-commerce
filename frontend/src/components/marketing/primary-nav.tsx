'use client';

import { usePathname } from 'next/navigation';
import { HEADER_NAV_ROUTES } from '@/lib/marketing-routes';
import { SITE_CONTENT } from '@/content/marketing/site';
import { MarketingLink } from './hard-nav-link';

/** Single client island for desktop primary nav so `aria-current="page"` shares one hook. */
export function PrimaryNav() {
  const pathname = usePathname();

  return (
    <nav aria-label={SITE_CONTENT.navAriaLabel} className="hidden md:block">
      <ul className="flex items-center gap-0.5 lg:gap-1">
        {HEADER_NAV_ROUTES.map((route) => {
          const isCurrent = pathname === route.href;
          return (
            <li key={route.href}>
              <MarketingLink
                href={route.href}
                aria-current={isCurrent ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky lg:px-3 ${
                  isCurrent
                    ? 'bg-sky-soft font-semibold text-sky-strong underline decoration-2 underline-offset-4'
                    : 'text-body hover:bg-surface-muted hover:text-ink'
                }`}
              >
                {route.label}
              </MarketingLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
