import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { CONTACT_HREF } from '@/lib/marketing-routes';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { getSiteOrigin } from '@/lib/site-env';
import { PRICING_CONTENT, formatPlanPrice } from '@/content/marketing/pricing';
import { SITE_CONTENT } from '@/content/marketing/site';
import { CtaBand } from '@/components/marketing/cta-band';
import { HardNavLink, MarketingLink } from '@/components/marketing/hard-nav-link';
import { JsonLd } from '@/components/marketing/json-ld';
import { PricingPlans, type PreformattedPlanPrices } from '@/components/marketing/pricing-plans';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/pricing',
  title: PRICING_CONTENT.metaTitle,
  description: PRICING_CONTENT.metaDescription,
});

export default function PricingPage() {
  const {
    eyebrow,
    heading,
    intro,
    questionsHeading,
    questionsCopy,
    faqLinkLabel,
    contactLinkLabel,
    ctaBand,
  } = PRICING_CONTENT;

  const siteOrigin = getSiteOrigin();
  const softwareApplicationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_CONTENT.productName,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    url: `${siteOrigin}/pricing`,
    offers: {
      '@type': 'Offer',
      name: PRICING_CONTENT.plans[0].name,
      price: String(PRICING_CONTENT.plans[0].prices.USD),
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  };

  const formattedPrices: PreformattedPlanPrices = Object.fromEntries(
    PRICING_CONTENT.plans.map((plan) => [
      plan.id,
      {
        USD: formatPlanPrice(plan.prices.USD, 'USD'),
        BDT: formatPlanPrice(plan.prices.BDT, 'BDT'),
      },
    ]),
  );

  return (
    <>
      <JsonLd data={softwareApplicationJsonLd} />
      <Section tone="canvas" className="pb-16 pt-12 sm:pb-20 sm:pt-16">
        <div className="max-w-3xl space-y-4">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-4xl">
            {heading}
          </h1>
          <p className="text-base leading-relaxed text-body sm:text-lg">{intro}</p>
        </div>

        <div className="mt-10">
          <PricingPlans formattedPrices={formattedPrices} />
        </div>
      </Section>

      <Section tone="surface" deferRender>
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl space-y-2">
            <h2 className="text-xl font-semibold text-ink">{questionsHeading}</h2>
            <p className="text-base leading-relaxed text-body">{questionsCopy}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <MarketingLink
              href="/faq"
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-canvas px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              <span>{faqLinkLabel}</span>
              <ArrowRight aria-hidden="true" size={16} />
            </MarketingLink>
            <HardNavLink
              href={CONTACT_HREF}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-canvas px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              <span>{contactLinkLabel}</span>
              <ArrowRight aria-hidden="true" size={16} />
            </HardNavLink>
          </div>
        </div>
      </Section>

      <CtaBand
        eyebrow={ctaBand.eyebrow}
        heading={ctaBand.heading}
        description={ctaBand.description}
        primaryLabel={ctaBand.primaryLabel}
      />
    </>
  );
}
