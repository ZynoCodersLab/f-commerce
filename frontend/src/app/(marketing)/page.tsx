import type { Metadata } from 'next';
import {
  ArrowRight,
  Camera,
  Check,
  LayoutDashboard,
  MessageCircle,
  MessagesSquare,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import { APP_REGISTER_HREF } from '@/lib/marketing-routes';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { getSiteOrigin } from '@/lib/site-env';
import { FAQ_ITEMS } from '@/content/marketing/faq';
import {
  HOME_CONTENT,
  type ChannelItem,
  type HomeFeatureHighlight,
} from '@/content/marketing/home';
import { PRICING_CONTENT, formatPlanPrice } from '@/content/marketing/pricing';
import { SITE_CONTENT } from '@/content/marketing/site';
import { STORIES_CONTENT } from '@/content/marketing/stories';
import { CtaBand } from '@/components/marketing/cta-band';
import { HardNavLink, MarketingLink } from '@/components/marketing/hard-nav-link';
import { JsonLd } from '@/components/marketing/json-ld';
import { ScreenshotFrame } from '@/components/marketing/screenshot-frame';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/',
  title: HOME_CONTENT.metaTitle,
  description: HOME_CONTENT.metaDescription,
  isHome: true,
});

function ChannelIcon({ id }: { id: ChannelItem['id'] }) {
  if (id === 'facebook') return <MessagesSquare aria-hidden="true" size={18} />;
  if (id === 'whatsapp') return <MessageCircle aria-hidden="true" size={18} />;
  return <Camera aria-hidden="true" size={18} />;
}

function HighlightIcon({ id }: { id: HomeFeatureHighlight['id'] }) {
  if (id === 'orders') return <ShoppingBag aria-hidden="true" size={18} />;
  if (id === 'customers') return <Users aria-hidden="true" size={18} />;
  if (id === 'payments') return <Wallet aria-hidden="true" size={18} />;
  return <LayoutDashboard aria-hidden="true" size={18} />;
}

export default function MarketingHomePage() {
  const {
    hero,
    channelStrip,
    painToSolution,
    featureHighlights,
    howItWorks,
    storiesTeaser,
    pricingTeaser,
    faqTeaser,
    finalCta,
  } = HOME_CONTENT;

  const previewFaqs = faqTeaser.previewIds
    .map((id) => FAQ_ITEMS.find((item) => item.id === id))
    .filter((item): item is (typeof FAQ_ITEMS)[number] => item !== undefined);

  const freePlan = PRICING_CONTENT.plans[0];
  const freeUsdPrice = formatPlanPrice(freePlan.prices.USD, 'USD');
  const siteOrigin = getSiteOrigin();

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_CONTENT.productName,
      url: `${siteOrigin}/`,
      logo: `${siteOrigin}/logo-light.png`,
      sameAs: [SITE_CONTENT.facebookUrl],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_CONTENT.productName,
      url: `${siteOrigin}/`,
      description: HOME_CONTENT.metaDescription,
    },
  ];

  return (
    <>
      <JsonLd data={structuredData} />
      {/* 1. Hero */}
      <section className="relative overflow-hidden bg-canvas pb-16 pt-12 sm:pb-24 sm:pt-16 lg:pt-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="space-y-6 lg:col-span-6">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
                {hero.eyebrow}
              </p>
              <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl">
                {hero.headline}
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-body sm:text-lg">
                {hero.subline}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <HardNavLink
                  href={APP_REGISTER_HREF}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-sky px-5 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                >
                  <span>{hero.primaryCtaLabel}</span>
                  <ArrowRight aria-hidden="true" size={16} />
                </HardNavLink>
                <MarketingLink
                  href={hero.secondaryCtaHref}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                >
                  {hero.secondaryCtaLabel}
                </MarketingLink>
              </div>

              <ul className="grid gap-2 pt-2 text-sm text-body">
                {hero.trustNotes.map((note) => (
                  <li key={note} className="flex items-start gap-2.5">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-sky-strong"
                      size={16}
                    />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-6">
              <ScreenshotFrame
                asset={hero.screenshot}
                loading="eager"
                sizes="(max-width: 640px) 360px, (max-width: 1024px) 640px, 560px"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Channel strip */}
      <section className="border-y border-border bg-surface py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-muted">
            {channelStrip.label}
          </p>
          <ul className="grid gap-3 sm:grid-cols-3 lg:gap-4">
            {channelStrip.channels.map((channel) => (
              <li
                key={channel.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-canvas px-4 py-3"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-sky-soft text-sky-strong">
                  <ChannelIcon id={channel.id} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{channel.name}</span>
                  <span className="block text-xs text-muted">{channel.note}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 3. Pain to solution */}
      <Section tone="canvas" deferRender>
        <div className="max-w-2xl space-y-3">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {painToSolution.eyebrow}
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {painToSolution.heading}
          </h2>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {painToSolution.items.map((item) => (
            <article
              key={item.problem}
              className="flex flex-col justify-between rounded-xl border border-border bg-surface p-6 shadow-card"
            >
              <div className="space-y-4">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-muted">
                  {painToSolution.problemLabel}
                </p>
                <h3 className="text-lg font-semibold leading-snug text-ink">{item.problem}</h3>
                <div className="border-t border-border pt-4">
                  <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-sky-strong">
                    {painToSolution.solutionLabel}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-body">{item.solution}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </Section>

      {/* 4. Feature highlights */}
      <Section tone="surface" deferRender>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
              {featureHighlights.eyebrow}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {featureHighlights.heading}
            </h2>
            <p className="text-base leading-relaxed text-body">{featureHighlights.description}</p>
          </div>
          <MarketingLink
            href="/features"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-sky underline-offset-4 hover:text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            <span>{featureHighlights.allFeaturesLabel}</span>
            <ArrowRight aria-hidden="true" size={16} />
          </MarketingLink>
        </div>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {featureHighlights.items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-canvas p-6"
            >
              <div className="space-y-3">
                <span className="inline-flex size-10 items-center justify-center rounded-md bg-sky-soft text-sky-strong">
                  <HighlightIcon id={item.id} />
                </span>
                <h3 className="text-lg font-semibold text-ink">{item.title}</h3>
                <p className="text-sm leading-relaxed text-body">{item.description}</p>
              </div>
              <div className="mt-5 pt-2">
                <MarketingLink
                  href={item.href}
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-sky underline-offset-4 hover:text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                >
                  <span>{item.linkLabel}</span>
                  <ArrowRight aria-hidden="true" size={16} />
                </MarketingLink>
              </div>
            </article>
          ))}
        </div>
      </Section>

      {/* 5. How it works */}
      <Section tone="canvas" deferRender>
        <div className="max-w-2xl space-y-3">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {howItWorks.eyebrow}
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {howItWorks.heading}
          </h2>
        </div>

        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {howItWorks.steps.map((item) => (
            <li
              key={item.step}
              className="rounded-xl border border-border bg-surface p-6 shadow-card"
            >
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-sky-strong">
                {howItWorks.stepPrefix} {item.step}
              </p>
              <h3 className="mt-3 text-lg font-semibold text-ink">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-body">{item.description}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* 6. Stories teaser */}
      <Section tone="surface" deferRender>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
              {storiesTeaser.eyebrow}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {storiesTeaser.heading}
            </h2>
            <p className="text-base leading-relaxed text-body">{storiesTeaser.description}</p>
          </div>
          <MarketingLink
            href="/customer-stories"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-sky underline-offset-4 hover:text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            <span>{storiesTeaser.linkLabel}</span>
            <ArrowRight aria-hidden="true" size={16} />
          </MarketingLink>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {STORIES_CONTENT.stories.map((story) => (
            <article
              key={story.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-canvas p-6"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-xs font-medium uppercase tracking-widest text-muted">
                    {story.businessType}
                  </p>
                  {story.isSample && (
                    <span className="inline-flex min-h-6 items-center rounded-full border border-border bg-surface px-2.5 text-xs font-semibold text-muted">
                      {STORIES_CONTENT.sampleLabel}
                    </span>
                  )}
                </div>
                <blockquote className="text-sm leading-relaxed text-ink">
                  &ldquo;{story.quote}&rdquo;
                </blockquote>
              </div>
              <p className="mt-5 border-t border-border pt-4 text-xs font-medium text-muted">
                {story.narrator} · {story.shopName}
              </p>
            </article>
          ))}
        </div>
      </Section>

      {/* 7. Pricing teaser */}
      <Section tone="canvas" deferRender>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
              {pricingTeaser.eyebrow}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {pricingTeaser.heading}
            </h2>
            <p className="text-base leading-relaxed text-body">{pricingTeaser.description}</p>
          </div>
          <MarketingLink
            href="/pricing"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-sky underline-offset-4 hover:text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            <span>{pricingTeaser.linkLabel}</span>
            <ArrowRight aria-hidden="true" size={16} />
          </MarketingLink>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {PRICING_CONTENT.plans.map((plan) => (
            <article
              key={plan.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-surface p-6 shadow-card"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold text-ink">{plan.name}</h3>
                  {plan.badge && (
                    <span className="inline-flex min-h-6 items-center rounded-full border border-sky/30 bg-sky-soft px-2.5 text-xs font-semibold text-sky-strong">
                      {plan.badge}
                    </span>
                  )}
                </div>
                <p className="text-sm leading-relaxed text-body">{plan.tagline}</p>
              </div>
              <div className="mt-5 border-t border-border pt-4">
                {plan.id === 'free' ? (
                  <p className="font-mono text-xl font-semibold text-ink">
                    {freeUsdPrice}
                    <span className="ml-1 font-sans text-xs font-medium text-muted">
                      {plan.billingPeriod}
                    </span>
                  </p>
                ) : (
                  <p className="font-mono text-sm font-medium text-muted">
                    {pricingTeaser.comingSoonPriceLabel}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      </Section>

      {/* 8. FAQ teaser */}
      <Section tone="surface" deferRender>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
              {faqTeaser.eyebrow}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {faqTeaser.heading}
            </h2>
          </div>
          <MarketingLink
            href="/faq"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-sky underline-offset-4 hover:text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            <span>{faqTeaser.linkLabel}</span>
            <ArrowRight aria-hidden="true" size={16} />
          </MarketingLink>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {previewFaqs.map((item) => (
            <article key={item.id} className="rounded-xl border border-border bg-canvas p-6">
              <h3 className="text-base font-semibold leading-snug text-ink">{item.question}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-body">{item.answer}</p>
            </article>
          ))}
        </div>
      </Section>

      {/* 9. Final call to action band */}
      <CtaBand
        eyebrow={finalCta.eyebrow}
        heading={finalCta.heading}
        description={finalCta.description}
        primaryLabel={finalCta.primaryLabel}
      />
    </>
  );
}
