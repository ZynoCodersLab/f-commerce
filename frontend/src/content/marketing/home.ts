import type { ScreenshotAsset } from '@/components/marketing/screenshot-frame';

export interface HomeHeroContent {
  readonly eyebrow: string;
  readonly headline: string;
  readonly subline: string;
  readonly primaryCtaLabel: string;
  readonly secondaryCtaLabel: string;
  readonly secondaryCtaHref: string;
  readonly trustNotes: readonly string[];
  readonly screenshot: ScreenshotAsset;
}

export interface HomeCtaBandContent {
  readonly eyebrow: string;
  readonly heading: string;
  readonly description: string;
  readonly primaryLabel: string;
}

export interface HomeContent {
  readonly metaTitle: string;
  readonly metaDescription: string;
  readonly hero: HomeHeroContent;
  readonly finalCta: HomeCtaBandContent;
}

export const HOME_CONTENT: HomeContent = {
  metaTitle: 'F Commerce Order Desk',
  metaDescription:
    'A calm, structured order desk for Facebook, WhatsApp, and Instagram sellers. Track orders, customers, products, and payments in one place.',
  hero: {
    eyebrow: 'Built for social commerce teams',
    headline: 'Keep every chat order, customer, and payment in one calm desk.',
    subline:
      'Stop losing orders across Facebook comments, WhatsApp threads, and spreadsheets. F Commerce Order Desk turns daily social sales into a clear workflow from New to Delivered.',
    primaryCtaLabel: 'Start free',
    secondaryCtaLabel: 'See pricing',
    secondaryCtaHref: '/pricing',
    trustNotes: [
      'Free to start, no card required',
      'Built for Facebook, WhatsApp, and Instagram sellers',
      'Multi currency and business timezone ready',
    ],
    screenshot: {
      // TODO(launch): replace with captured dashboard light and dark screenshots in public/marketing/
      alt: 'F Commerce Order Desk seller dashboard showing daily sales totals, open orders, and recent order status updates.',
      caption: 'Live daily totals, open orders, and balance status in one workspace.',
      placeholderLabel: 'Seller Dashboard Preview',
      placeholderSummary:
        'Daily order totals, due balances, stock alerts, and quick order entry built for high-volume chat sellers.',
    },
  },
  finalCta: {
    eyebrow: 'Start in two minutes',
    heading: 'Replace scattered chat notes with one reliable order desk.',
    description:
      'Create your free workspace, set your currency and timezone, and log your next social order without spreadsheets.',
    primaryLabel: 'Start free',
  },
};
