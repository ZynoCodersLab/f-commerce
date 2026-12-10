import { MessageCircle, Globe } from 'lucide-react';
import {
  FOOTER_COMPANY_ROUTES,
  FOOTER_LEGAL_ROUTES,
  FOOTER_PRODUCT_ROUTES,
} from '@/lib/marketing-routes';
import { SITE_CONTENT, getWhatsAppUrl } from '@/content/marketing/site';
import { ActiveMarketingLink } from './active-marketing-link';
import { BrandMark } from './brand-mark';

const BUILD_YEAR = new Date().getFullYear();

const footerLinkClassName =
  'inline-flex min-h-11 items-center rounded-md text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky';

/**
 * Shared public marketing footer (AC-2, AC-4).
 * Uses `ActiveMarketingLink` so `/contact` always triggers a full document load
 * and the current page carries `aria-current="page"`.
 */
export function MarketingFooter() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <ActiveMarketingLink
              href="/"
              className="inline-flex min-h-11 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              <BrandMark />
            </ActiveMarketingLink>
            <p className="max-w-sm text-sm leading-relaxed text-body">
              {SITE_CONTENT.footerSummary}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href={SITE_CONTENT.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-canvas px-3.5 text-sm font-medium text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              >
                <Globe aria-hidden="true" size={16} />
                <span>{SITE_CONTENT.facebookLabel}</span>
              </a>
              <a
                href={getWhatsAppUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-canvas px-3.5 text-sm font-medium text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              >
                <MessageCircle aria-hidden="true" size={16} />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7">
            <nav aria-label={SITE_CONTENT.footerColumns.product} className="space-y-2">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted">
                {SITE_CONTENT.footerColumns.product}
              </h2>
              <ul className="space-y-1">
                {FOOTER_PRODUCT_ROUTES.map((route) => (
                  <li key={route.href}>
                    <ActiveMarketingLink
                      href={route.href}
                      className={footerLinkClassName}
                      activeClassName="font-semibold text-sky-strong underline decoration-2 underline-offset-4"
                      inactiveClassName="text-body hover:text-ink hover:underline underline-offset-4"
                    >
                      {route.label}
                    </ActiveMarketingLink>
                  </li>
                ))}
              </ul>
            </nav>

            <nav aria-label={SITE_CONTENT.footerColumns.company} className="space-y-2">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted">
                {SITE_CONTENT.footerColumns.company}
              </h2>
              <ul className="space-y-1">
                {FOOTER_COMPANY_ROUTES.map((route) => (
                  <li key={route.href}>
                    <ActiveMarketingLink
                      href={route.href}
                      className={footerLinkClassName}
                      activeClassName="font-semibold text-sky-strong underline decoration-2 underline-offset-4"
                      inactiveClassName="text-body hover:text-ink hover:underline underline-offset-4"
                    >
                      {route.label}
                    </ActiveMarketingLink>
                  </li>
                ))}
              </ul>
            </nav>

            <nav aria-label={SITE_CONTENT.footerColumns.legal} className="space-y-2">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted">
                {SITE_CONTENT.footerColumns.legal}
              </h2>
              <ul className="space-y-1">
                {FOOTER_LEGAL_ROUTES.map((route) => (
                  <li key={route.href}>
                    <ActiveMarketingLink
                      href={route.href}
                      className={footerLinkClassName}
                      activeClassName="font-semibold text-sky-strong underline decoration-2 underline-offset-4"
                      inactiveClassName="text-body hover:text-ink hover:underline underline-offset-4"
                    >
                      {route.label}
                    </ActiveMarketingLink>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>

        <div className="mt-10 border-t border-border pt-6 text-sm text-muted">
          <p>{`© ${BUILD_YEAR} ${SITE_CONTENT.productName}`}</p>
        </div>
      </div>
    </footer>
  );
}
