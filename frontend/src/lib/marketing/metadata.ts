import type { Metadata } from 'next';
import { SITE_CONTENT } from '@/content/marketing/site';
import type { MarketingRoute } from '@/lib/marketing-routes';

interface MarketingMetadataOptions {
  path: MarketingRoute['href'];
  title: string;
  description: string;
  isHome?: boolean;
}

/**
 * Builds consistent per-page SEO metadata for all nine marketing pages (AC-20):
 * - Home sets `title: { absolute }` so the product name is not repeated.
 * - Interior pages inherit `%s · F Commerce Order Desk` from `(marketing)/layout.tsx`.
 * - Canonical and Open Graph URLs resolve against `metadataBase` (`SITE_ORIGIN`).
 */
export function buildMarketingMetadata({
  path,
  title,
  description,
  isHome = false,
}: MarketingMetadataOptions): Metadata {
  const fullTitle = isHome ? title : `${title} · ${SITE_CONTENT.productName}`;

  return {
    title: isHome ? { absolute: title } : title,
    description,
    alternates: {
      canonical: path,
    },
    openGraph: {
      type: 'website',
      siteName: SITE_CONTENT.productName,
      title: fullTitle,
      description,
      url: path,
    },
    twitter: {
      card: 'summary_large_image',
      title: fullTitle,
      description,
    },
  };
}
