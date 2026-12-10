import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { CONTACT_HREF } from '@/lib/marketing-routes';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { ABOUT_CONTENT } from '@/content/marketing/about';
import { CtaBand } from '@/components/marketing/cta-band';
import { HardNavLink } from '@/components/marketing/hard-nav-link';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/about',
  title: ABOUT_CONTENT.metaTitle,
  description: ABOUT_CONTENT.metaDescription,
});

export default function AboutPage() {
  const {
    eyebrow,
    heading,
    intro,
    missionHeading,
    missionParagraphs,
    valuesHeading,
    values,
    team,
    contactPrompt,
    ctaBand,
  } = ABOUT_CONTENT;

  return (
    <>
      <Section tone="canvas" className="pb-14 pt-12 sm:pb-20 sm:pt-16">
        <div className="max-w-3xl space-y-5">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-4xl">
            {heading}
          </h1>
          <p className="text-base leading-relaxed text-body sm:text-lg">{intro}</p>
        </div>
      </Section>

      <Section tone="surface">
        <div className="max-w-3xl space-y-5">
          <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {missionHeading}
          </h2>
          {missionParagraphs.map((paragraph) => (
            <p key={paragraph} className="text-base leading-relaxed text-body">
              {paragraph}
            </p>
          ))}
        </div>
      </Section>

      <Section tone="canvas">
        <div className="max-w-2xl space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {valuesHeading}
          </h2>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {values.map((value, index) => (
            <article
              key={value.title}
              className="rounded-xl border border-border bg-surface p-6 shadow-card"
            >
              <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
                0{index + 1}
              </p>
              <h3 className="mt-3 text-lg font-semibold text-ink">{value.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-body">{value.description}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section tone="surface">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
              {team.eyebrow}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {team.heading}
            </h2>
            <p className="text-base leading-relaxed text-body">{team.description}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {team.roles.map((member) => (
              <article key={member.role} className="rounded-xl border border-border bg-canvas p-6">
                <h3 className="text-base font-semibold text-ink">{member.role}</h3>
                <p className="mt-2 text-sm leading-relaxed text-body">{member.focus}</p>
              </article>
            ))}
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 rounded-xl border border-border bg-canvas p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div className="max-w-xl space-y-1.5">
            <h3 className="text-lg font-semibold text-ink">{contactPrompt.heading}</h3>
            <p className="text-sm leading-relaxed text-body">{contactPrompt.description}</p>
          </div>
          <HardNavLink
            href={CONTACT_HREF}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            <span>{contactPrompt.ctaLabel}</span>
            <ArrowRight aria-hidden="true" size={16} />
          </HardNavLink>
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
