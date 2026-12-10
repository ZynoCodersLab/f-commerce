import type { Metadata } from 'next';
import { ArrowRight, Check } from 'lucide-react';
import { APP_REGISTER_HREF } from '@/lib/marketing-routes';
import { HOME_CONTENT } from '@/content/marketing/home';
import { CtaBand } from '@/components/marketing/cta-band';
import { HardNavLink, MarketingLink } from '@/components/marketing/hard-nav-link';
import { ScreenshotFrame } from '@/components/marketing/screenshot-frame';

export const metadata: Metadata = {
  title: { absolute: HOME_CONTENT.metaTitle },
  description: HOME_CONTENT.metaDescription,
};

export default function MarketingHomePage() {
  const { hero, finalCta } = HOME_CONTENT;

  return (
    <>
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
              <ScreenshotFrame asset={hero.screenshot} priority />
            </div>
          </div>
        </div>
      </section>

      <CtaBand
        eyebrow={finalCta.eyebrow}
        heading={finalCta.heading}
        description={finalCta.description}
        primaryLabel={finalCta.primaryLabel}
      />
    </>
  );
}
