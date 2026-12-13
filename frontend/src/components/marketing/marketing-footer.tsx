import NextLink from 'next/link';
import { Globe, MessageCircle } from 'lucide-react';
import { SITE_CONTENT, getWhatsAppUrl } from '@/content/marketing/site';
import { BrandMark } from './brand-mark';
import { FooterNavColumns } from './footer-nav-columns';

const BUILD_YEAR = new Date().getFullYear();

/**
 * Shared public marketing footer (AC-2, AC-4).
 * Uses `FooterNavColumns` so `/contact` always triggers a full document load
 * and the current page carries `aria-current="page"`.
 */
export function MarketingFooter() {
  return (
    <footer className="marketing-deferred-section border-t border-border bg-surface">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <NextLink
              href="/"
              prefetch={false}
              className="inline-flex min-h-11 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              <BrandMark />
            </NextLink>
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
                <span>{SITE_CONTENT.whatsappLabel}</span>
              </a>
            </div>
          </div>

          <FooterNavColumns />
        </div>

        <div className="mt-10 border-t border-border pt-6 text-sm text-muted">
          <p>{`© ${BUILD_YEAR} ${SITE_CONTENT.productName}`}</p>
        </div>
      </div>
    </footer>
  );
}
