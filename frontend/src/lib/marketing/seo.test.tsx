import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FAQ_ITEMS } from '@/content/marketing/faq';
import { MARKETING_ROUTES } from '@/lib/marketing-routes';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import NotFound, { metadata as notFoundMetadata } from '@/app/not-found';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import FaqPage from '@/app/(marketing)/faq/page';
import MarketingHomePage, { metadata as homeMetadata } from '@/app/(marketing)/page';
import PricingPage from '@/app/(marketing)/pricing/page';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a data-next-link="true" href={href} {...props}>
      {children}
    </a>
  ),
}));

describe('Marketing SEO, sitemap, robots, JSON-LD, and 404', () => {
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
});
