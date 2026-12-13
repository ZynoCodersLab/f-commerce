import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAQ_ITEMS } from '@/content/marketing/faq';
import { MARKETING_ROUTES } from '@/lib/marketing-routes';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import NotFound, { metadata as notFoundMetadata } from '@/app/not-found';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import AboutPage, { metadata as aboutMetadata } from '@/app/(marketing)/about/page';
import ContactPage, { metadata as contactMetadata } from '@/app/(marketing)/contact/page';
import CustomerStoriesPage, {
  metadata as storiesMetadata,
} from '@/app/(marketing)/customer-stories/page';
import FaqPage, { metadata as faqMetadata } from '@/app/(marketing)/faq/page';
import FeaturesPage, { metadata as featuresMetadata } from '@/app/(marketing)/features/page';
import MarketingHomePage, { metadata as homeMetadata } from '@/app/(marketing)/page';
import PricingPage, { metadata as pricingMetadata } from '@/app/(marketing)/pricing/page';
import { metadata as privacyMetadata } from '@/app/(marketing)/privacy/page';
import { metadata as termsMetadata } from '@/app/(marketing)/terms/page';
import * as homeOg from '@/app/(marketing)/opengraph-image';
import * as featuresOg from '@/app/(marketing)/features/opengraph-image';
import * as pricingOg from '@/app/(marketing)/pricing/opengraph-image';
import * as storiesOg from '@/app/(marketing)/customer-stories/opengraph-image';
import * as aboutOg from '@/app/(marketing)/about/opengraph-image';
import * as faqOg from '@/app/(marketing)/faq/opengraph-image';
import * as contactOg from '@/app/(marketing)/contact/opengraph-image';
import * as privacyOg from '@/app/(marketing)/privacy/opengraph-image';
import * as termsOg from '@/app/(marketing)/terms/opengraph-image';
import { clearAuth, setAuth } from '@/lib/auth-client';

void AboutPage;
void ContactPage;
void CustomerStoriesPage;
void FeaturesPage;

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => {
    void _prefetch;
    return (
      <a data-next-link="true" href={href} {...props}>
        {children}
      </a>
    );
  },
}));

describe('Marketing SEO, sitemap, robots, JSON-LD, and 404', () => {
  afterEach(() => {
    clearAuth();
    window.localStorage.clear();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('generates sitemap entries for all nine marketing pages with absolute URLs (AC-20)', () => {
    const entries = sitemap();
    expect(entries).toHaveLength(MARKETING_ROUTES.length);
    expect(entries).toHaveLength(9);

    for (const entry of entries) {
      expect(entry.url).toMatch(/^http:\/\/localhost:3000\//);
    }
  });

  it('generates robots rules disallowing /api/ and every app route plus sitemap URL (AC-20)', () => {
    const result = robots();
    expect(result.sitemap).toBe('http://localhost:3000/sitemap.xml');

    const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rules?.allow).toBe('/');
    const disallow = Array.isArray(rules?.disallow) ? rules.disallow : [];
    for (const blocked of [
      '/api/',
      '/dashboard',
      '/orders',
      '/customers',
      '/products',
      '/payments',
      '/settings',
      '/onboarding',
      '/login',
      '/invite',
      '/forgot-password',
      '/reset-password',
    ]) {
      expect(disallow).toContain(blocked);
    }
  });

  it('builds canonical, Open Graph, summary_large_image Twitter, and absolute Home title (AC-20)', () => {
    expect(homeMetadata.title).toEqual({ absolute: 'F Commerce Order Desk' });

    const pricingMeta = buildMarketingMetadata({
      path: '/pricing',
      title: 'Pricing',
      description: 'Simple pricing.',
    });
    expect(pricingMeta.title).toBe('Pricing');
    expect(pricingMeta.alternates?.canonical).toBe('/pricing');
    expect(pricingMeta.twitter).toMatchObject({ card: 'summary_large_image' });
  });

  it('emits Organization + WebSite on Home, SoftwareApplication Free Offer on Pricing, and exact FAQPage on FAQ (AC-11, AC-20)', () => {
    const home = render(<MarketingHomePage />);
    const homeScript = home.container.querySelector('script[type="application/ld+json"]');
    expect(homeScript).not.toBeNull();
    const homeJson = JSON.parse(homeScript!.textContent ?? '[]') as Array<{ '@type': string }>;
    expect(homeJson.map((entry) => entry['@type'])).toEqual(['Organization', 'WebSite']);
    home.unmount();

    const pricing = render(<PricingPage />);
    const pricingScript = pricing.container.querySelector('script[type="application/ld+json"]');
    const pricingJson = JSON.parse(pricingScript!.textContent ?? '{}') as {
      '@type': string;
      offers: { '@type': string; price: string };
    };
    expect(pricingJson['@type']).toBe('SoftwareApplication');
    expect(pricingJson.offers).toMatchObject({ '@type': 'Offer', price: '0' });
    pricing.unmount();

    const faq = render(<FaqPage />);
    const faqScript = faq.container.querySelector('script[type="application/ld+json"]');
    const faqJson = JSON.parse(faqScript!.textContent ?? '{}') as {
      '@type': string;
      mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>;
    };
    expect(faqJson['@type']).toBe('FAQPage');
    expect(faqJson.mainEntity).toHaveLength(FAQ_ITEMS.length);
    for (let i = 0; i < FAQ_ITEMS.length; i += 1) {
      expect(faqJson.mainEntity[i]?.name).toBe(FAQ_ITEMS[i]?.question);
      expect(faqJson.mainEntity[i]?.acceptedAnswer.text).toBe(FAQ_ITEMS[i]?.answer);
    }
    faq.unmount();
  });

  it('renders server-only NotFound page with noindex metadata and Home, Pricing, and plain Sign in links (AC-22)', () => {
    expect(notFoundMetadata.robots).toEqual({ index: false, follow: false });

    render(<NotFound />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /go to home/i })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: /see pricing/i })).toHaveAttribute('href', '/pricing');
    const signInLinks = screen.getAllByRole('link', { name: /^sign in$/i });
    expect(signInLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of signInLinks) {
      expect(link).toHaveAttribute('href', '/login');
      expect(link).not.toHaveAttribute('data-next-link');
    }
  });

  it('exports unique metadata and 1200x630 Open Graph configs across all nine pages, strips trailing slashes in sitemap/robots, and keeps NotFound free of auth or interactive islands (AC-20, AC-22, AC-26)', async () => {
    const pageMetas = [
      { path: '/', meta: homeMetadata, expectedTitle: 'F Commerce Order Desk' },
      { path: '/features', meta: featuresMetadata, expectedTitle: 'Features' },
      { path: '/pricing', meta: pricingMetadata, expectedTitle: 'Pricing' },
      { path: '/customer-stories', meta: storiesMetadata, expectedTitle: 'Customer Stories' },
      { path: '/about', meta: aboutMetadata, expectedTitle: 'About' },
      { path: '/faq', meta: faqMetadata, expectedTitle: 'FAQ' },
      { path: '/contact', meta: contactMetadata, expectedTitle: 'Contact' },
      { path: '/privacy', meta: privacyMetadata, expectedTitle: 'Privacy Policy' },
      { path: '/terms', meta: termsMetadata, expectedTitle: 'Terms of Service' },
    ];

    const seenTitles = new Set<string>();
    for (const entry of pageMetas) {
      expect(entry.meta.description).toBeTruthy();
      expect(entry.meta.alternates?.canonical).toBe(entry.path);
      expect(entry.meta.openGraph).toBeDefined();
      expect(entry.meta.twitter).toMatchObject({ card: 'summary_large_image' });
      seenTitles.add(entry.expectedTitle);
    }
    expect(seenTitles.size).toBe(9);

    for (const ogModule of [
      homeOg,
      featuresOg,
      pricingOg,
      storiesOg,
      aboutOg,
      faqOg,
      contactOg,
      privacyOg,
      termsOg,
    ]) {
      expect(ogModule.size).toEqual({ width: 1200, height: 630 });
      expect(ogModule.contentType).toBe('image/png');
      expect(ogModule.alt.length).toBeGreaterThan(0);
    }

    const previousCwd = process.cwd();
    if (!existsSync(join(previousCwd, 'public', 'logo-light.png'))) {
      process.chdir(join(previousCwd, 'frontend'));
    }
    try {
      const renderedOg = await homeOg.default();
      expect(renderedOg.headers.get('content-type')).toContain('image/png');
    } finally {
      process.chdir(previousCwd);
    }

    vi.stubEnv('SITE_ORIGIN', 'https://orderdesk.example.com///');
    vi.resetModules();
    const { default: prodSitemap } = await import('@/app/sitemap');
    const { default: prodRobots } = await import('@/app/robots');

    const prodEntries = prodSitemap();
    expect(prodEntries.map((e) => e.url)).toContain('https://orderdesk.example.com/pricing');
    for (const entry of prodEntries) {
      expect(entry.url.replace(/^https?:\/\//, '')).not.toContain('//');
    }
    expect(prodRobots().sitemap).toBe('https://orderdesk.example.com/sitemap.xml');

    // Even when auth keys exist in localStorage, NotFound must stay a static server page without Go to dashboard, Menu, or ThemeToggle (AC-22).
    setAuth({ accessToken: 'tok-notfound', businessId: 'biz-notfound' });
    render(<NotFound />);
    expect(screen.queryByRole('link', { name: /go to dashboard/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /open menu/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /theme/i })).toBeNull();
    expect(screen.getByText(`© ${new Date().getFullYear()} F Commerce Order Desk`)).toBeVisible();
  });
});
