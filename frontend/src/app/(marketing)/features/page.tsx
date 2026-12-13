import type { Metadata } from 'next';
import {
  Check,
  Globe,
  LayoutDashboard,
  Package,
  ShoppingBag,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { FEATURES_CONTENT, type FeatureIconName } from '@/content/marketing/features';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { CtaBand } from '@/components/marketing/cta-band';
import { ScreenshotFrame } from '@/components/marketing/screenshot-frame';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/features',
  title: FEATURES_CONTENT.metaTitle,
  description: FEATURES_CONTENT.metaDescription,
});

function FeatureIcon({ icon }: { icon: FeatureIconName }) {
  if (icon === 'shopping-bag') return <ShoppingBag aria-hidden="true" size={20} />;
  if (icon === 'users') return <Users aria-hidden="true" size={20} />;
  if (icon === 'package') return <Package aria-hidden="true" size={20} />;
  if (icon === 'wallet') return <Wallet aria-hidden="true" size={20} />;
  if (icon === 'layout-dashboard') return <LayoutDashboard aria-hidden="true" size={20} />;
  if (icon === 'user-plus') return <UserPlus aria-hidden="true" size={20} />;
  return <Globe aria-hidden="true" size={20} />;
}

export default function FeaturesPage() {
  const { eyebrow, heading, intro, jumpNavLabel, includedLabel, capabilities, roadmap, ctaBand } =
    FEATURES_CONTENT;

  return (
    <>
      <Section tone="canvas" className="pb-12 pt-12 sm:pb-16 sm:pt-16">
        <div className="max-w-3xl space-y-4">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-4xl">
            {heading}
          </h1>
          <p className="text-base leading-relaxed text-body sm:text-lg">{intro}</p>
        </div>

        <nav aria-label={jumpNavLabel} className="mt-8">
          <ul className="flex flex-wrap gap-2">
            {capabilities.map((cap) => (
              <li key={cap.id}>
                <a
                  href={`#${cap.id}`}
                  className="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                >
                  {cap.eyebrow}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Section>

      {capabilities.map((capability, index) => {
        const tone = index % 2 === 0 ? 'surface' : 'canvas';
        const reverse = Boolean(capability.screenshot) && index % 2 === 1;

        return (
          <Section key={capability.id} id={capability.id} tone={tone}>
            <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
              <div
                className={`space-y-5 ${
                  capability.screenshot
                    ? reverse
                      ? 'lg:order-2 lg:col-span-5'
                      : 'lg:col-span-5'
                    : 'lg:col-span-7'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-sky-soft text-sky-strong">
                    <FeatureIcon icon={capability.icon} />
                  </span>
                  <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
                    {capability.eyebrow}
                  </p>
                </div>

                <h2 className="text-2xl font-semibold leading-snug tracking-tight text-ink sm:text-3xl">
                  {capability.heading}
                </h2>
                <p className="text-base leading-relaxed text-body">{capability.summary}</p>

                <ul className="space-y-2.5 pt-1 text-sm text-body">
                  {capability.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-2.5">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-sky-strong"
                        size={16}
                      />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {capability.screenshot ? (
                <div className={reverse ? 'lg:order-1 lg:col-span-7' : 'lg:col-span-7'}>
                  <ScreenshotFrame
                    asset={capability.screenshot}
                    loading={index === 0 ? 'eager' : 'lazy'}
                  />
                </div>
              ) : (
                <div className="lg:col-span-5">
                  <div className="rounded-xl border border-border bg-canvas p-6 shadow-card sm:p-8">
                    <span className="inline-flex size-12 items-center justify-center rounded-lg bg-sky-soft text-sky-strong">
                      <FeatureIcon icon={capability.icon} />
                    </span>
                    <p className="mt-4 font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted">
                      {includedLabel}
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-body">{capability.summary}</p>
                  </div>
                </div>
              )}
            </div>
          </Section>
        );
      })}

      <Section id="roadmap" tone="muted">
        <div className="max-w-2xl space-y-3">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {roadmap.eyebrow}
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {roadmap.heading}
          </h2>
          <p className="text-base leading-relaxed text-body">{roadmap.description}</p>
        </div>

        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {roadmap.items.map((item) => (
            <li
              key={item.title}
              className="rounded-xl border border-border bg-surface p-5 shadow-card"
            >
              <h3 className="text-base font-semibold text-ink">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-body">{item.summary}</p>
            </li>
          ))}
        </ul>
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
