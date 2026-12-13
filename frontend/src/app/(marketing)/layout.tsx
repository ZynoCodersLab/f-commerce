import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SITE_CONTENT } from '@/content/marketing/site';
import { MarketingFooter } from '@/components/marketing/marketing-footer';
import { MarketingHeader } from '@/components/marketing/marketing-header';

export const metadata: Metadata = {
  title: {
    default: SITE_CONTENT.productName,
    template: `%s · ${SITE_CONTENT.productName}`,
  },
};

export default function MarketingLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-ink focus:px-4 focus:text-sm focus:font-semibold focus:text-on-ink focus:outline-2 focus:outline-offset-2 focus:outline-sky"
      >
        {SITE_CONTENT.skipLinkLabel}
      </a>
      <MarketingHeader />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>
      <MarketingFooter />
    </div>
  );
}
