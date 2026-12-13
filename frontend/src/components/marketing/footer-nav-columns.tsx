'use client';

import { usePathname } from 'next/navigation';
import {
  FOOTER_COMPANY_ROUTES,
  FOOTER_LEGAL_ROUTES,
  FOOTER_PRODUCT_ROUTES,
  type MarketingRoute,
} from '@/lib/marketing-routes';
import { SITE_CONTENT } from '@/content/marketing/site';
import { MarketingLink } from './hard-nav-link';

const footerLinkClassName =
  'inline-flex min-h-11 min-w-11 items-center rounded-md text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky';

function FooterColumn({
  heading,
  routes,
  pathname,
}: {
  heading: string;
  routes: readonly MarketingRoute[];
  pathname: string;
}) {
  return (
    <nav aria-label={heading} className="space-y-2">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted">
        {heading}
      </h2>
      <ul className="space-y-1">
        {routes.map((route) => {
          const isCurrent = pathname === route.href;
          return (
            <li key={route.href}>
              <MarketingLink
                href={route.href}
                aria-current={isCurrent ? 'page' : undefined}
                className={`${footerLinkClassName} ${
                  isCurrent
                    ? 'font-semibold text-sky-strong underline decoration-2 underline-offset-4'
                    : 'text-body underline-offset-4 hover:text-ink hover:underline'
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

/** Single client island for all three footer navigation columns. */
export function FooterNavColumns() {
  const pathname = usePathname();

  return (
    <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7">
      <FooterColumn
        heading={SITE_CONTENT.footerColumns.product}
        routes={FOOTER_PRODUCT_ROUTES}
        pathname={pathname}
      />
      <FooterColumn
        heading={SITE_CONTENT.footerColumns.company}
        routes={FOOTER_COMPANY_ROUTES}
        pathname={pathname}
      />
      <FooterColumn
        heading={SITE_CONTENT.footerColumns.legal}
        routes={FOOTER_LEGAL_ROUTES}
        pathname={pathname}
      />
    </div>
  );
}
