import type { Metadata } from 'next';
import { Check } from 'lucide-react';
import { STORIES_CONTENT } from '@/content/marketing/stories';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { CtaBand } from '@/components/marketing/cta-band';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/customer-stories',
  title: STORIES_CONTENT.metaTitle,
  description: STORIES_CONTENT.metaDescription,
});

export default function CustomerStoriesPage() {
  const { eyebrow, heading, intro, sampleLabel, outcomesHeading, stories, ctaBand } =
    STORIES_CONTENT;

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

        <div className="mt-12 space-y-8">
          {stories.map((story) => (
            <article
              key={story.id}
              className="rounded-xl border border-border bg-surface p-6 shadow-card sm:p-8 lg:p-10"
            >
              <div className="grid gap-8 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-sky-strong">
                      {story.businessType}
                    </span>
                    <span aria-hidden="true" className="text-border">
                      /
                    </span>
                    <span className="font-mono text-xs text-muted">{story.location}</span>
                    {story.isSample && (
                      <span className="inline-flex min-h-6 items-center rounded-full border border-border bg-surface-muted px-2.5 text-xs font-semibold text-body">
                        {sampleLabel}
                      </span>
                    )}
                  </div>

                  <h2 className="text-2xl font-semibold text-ink">{story.shopName}</h2>

                  <blockquote className="text-base leading-relaxed text-ink sm:text-lg">
                    &ldquo;{story.quote}&rdquo;
                  </blockquote>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <p className="text-sm font-semibold text-ink">{story.narrator}</p>
                    <ul className="flex flex-wrap gap-2">
                      {story.channels.map((channel) => (
                        <li
                          key={channel}
                          className="inline-flex min-h-7 items-center rounded-full bg-surface-muted px-2.5 font-mono text-xs text-body"
                        >
                          {channel}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-canvas p-5 sm:p-6 lg:col-span-5">
                  <h3 className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-muted">
                    {outcomesHeading}
                  </h3>
                  <ul className="mt-4 space-y-3 text-sm leading-relaxed text-body">
                    {story.outcomes.map((outcome) => (
                      <li key={outcome} className="flex items-start gap-2.5">
                        <Check
                          aria-hidden="true"
                          className="mt-0.5 shrink-0 text-sky-strong"
                          size={16}
                        />
                        <span>{outcome}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </article>
          ))}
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
