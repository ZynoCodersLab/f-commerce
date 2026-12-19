import { describe, expect, it } from 'vitest';
import { formatPlanPrice, PRICING_CONTENT, PRICING_CURRENCIES } from './pricing';
import { getSupportMailtoUrl, getWhatsAppUrl, SITE_CONTENT } from './site';
import {
  FOOTER_COMPANY_ROUTES,
  FOOTER_LEGAL_ROUTES,
  FOOTER_PRODUCT_ROUTES,
  HEADER_NAV_ROUTES,
  MARKETING_ROUTES,
} from '@/lib/marketing-routes';

describe('marketing content and routes (AC-1, AC-2, AC-4, AC-8, AC-13, AC-25)', () => {
  it('formats USD and BDT prices consistently with Intl.NumberFormat and enforces pricing plan invariants (AC-8)', () => {
    expect(PRICING_CURRENCIES.map((c) => c.code)).toEqual(['USD', 'BDT']);

    expect(formatPlanPrice(0, 'USD')).toBe('$0.00');
    expect(formatPlanPrice(19, 'USD')).toBe('$19.00');
    expect(formatPlanPrice(0, 'BDT').replace(/\u00a0/g, ' ')).toBe('BDT 0.00');
    // Cached formatter produces identical output on repeated calls.
    expect(formatPlanPrice(1900, 'BDT').replace(/\u00a0/g, ' ')).toBe('BDT 1,900.00');
    expect(formatPlanPrice(1900, 'BDT').replace(/\u00a0/g, ' ')).toBe('BDT 1,900.00');

    expect(PRICING_CONTENT.plans.map((p) => p.name)).toEqual(['Free', 'Growth', 'Pro']);
    for (const plan of PRICING_CONTENT.plans) {
      expect(plan.billingPeriod).toBe('/month');
      expect(plan.ctaLabel).toBe('Start free');
      if (plan.id === 'free') {
        expect(plan.comingSoon).toBe(false);
        expect(plan.prices).toEqual({ USD: 0, BDT: 0 });
      } else {
        expect(plan.comingSoon).toBe(true);
        expect(plan.badge).toBe('Coming soon');
      }
    }
  });

  it('builds support mailto and WhatsApp links from SITE_CONTENT or overrides (AC-13)', () => {
    expect(SITE_CONTENT.supportEmail).toContain('@');
    expect(SITE_CONTENT.whatsappDigits).toMatch(/^\d+$/);
    expect(getWhatsAppUrl()).toBe(`https://wa.me/${SITE_CONTENT.whatsappDigits}`);
    expect(getWhatsAppUrl('8801700000000')).toBe('https://wa.me/8801700000000');
    expect(getSupportMailtoUrl()).toBe(`mailto:${SITE_CONTENT.supportEmail}`);
    expect(getSupportMailtoUrl('help@example.com')).toBe('mailto:help@example.com');
    expect(SITE_CONTENT.facebookGroupUrl).toBe(
      'https://www.facebook.com/groups/fcommercecommunity',
    );
  });

  it('defines all nine marketing routes, marks /contact as hard navigation, and matches header/footer specs (AC-1, AC-2, AC-4)', () => {
    expect(MARKETING_ROUTES.map((r) => r.href)).toEqual([
      '/',
      '/features',
      '/pricing',
      '/customer-stories',
      '/about',
      '/faq',
      '/contact',
      '/privacy',
      '/terms',
    ]);
    const contactRoute = MARKETING_ROUTES.find((r) => r.href === '/contact');
    expect(contactRoute?.hardNavigation).toBe(true);

    expect(HEADER_NAV_ROUTES.map((r) => r.label)).toEqual([
      'Features',
      'Pricing',
      'Customer Stories',
      'About',
    ]);
    expect(FOOTER_PRODUCT_ROUTES.map((r) => r.label)).toEqual([
      'Features',
      'Pricing',
      'Customer Stories',
      'FAQ',
    ]);
    expect(FOOTER_COMPANY_ROUTES.map((r) => r.label)).toEqual(['About', 'Contact']);
    expect(FOOTER_COMPANY_ROUTES.find((r) => r.href === '/contact')?.hardNavigation).toBe(true);
    expect(FOOTER_LEGAL_ROUTES.map((r) => r.label)).toEqual(['Privacy', 'Terms']);
  });
});
