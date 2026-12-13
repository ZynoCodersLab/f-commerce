import type { Metadata } from 'next';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { CONTACT_HREF } from '@/lib/marketing-routes';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { FAQ_CONTENT, FAQ_ITEMS, FAQ_TOPICS } from '@/content/marketing/faq';
import { CtaBand } from '@/components/marketing/cta-band';
import { HardNavLink } from '@/components/marketing/hard-nav-link';
import { JsonLd } from '@/components/marketing/json-ld';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/faq',
  title: FAQ_CONTENT.metaTitle,
  description: FAQ_CONTENT.metaDescription,
});

export default function FaqPage() {
  const {
    eyebrow,
    heading,
    intro,
    stillHaveQuestionsHeading,
    stillHaveQuestionsCopy,
    contactCtaLabel,
    ctaBand,
  } = FAQ_CONTENT;

  const faqPageJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_ITEMS.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };

  return (
    <>
      <JsonLd data={faqPageJsonLd} />
      <Section tone="canvas" className="pb-14 pt-12 sm:pb-20 sm:pt-16">
        <div className="max-w-3xl space-y-4">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-4xl">
            {heading}
          </h1>
          <p className="text-base leading-relaxed text-body sm:text-lg">{intro}</p>
        </div>

        <div className="mt-12 max-w-3xl space-y-10">
          {FAQ_TOPICS.map((topic) => {
            const topicItems = FAQ_ITEMS.filter((item) => item.topicId === topic.id);
            if (topicItems.length === 0) return null;

            return (
              <section
                key={topic.id}
                aria-labelledby={`faq-topic-${topic.id}`}
                className="space-y-4"
              >
                <h2
                  id={`faq-topic-${topic.id}`}
                  className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong"
                >
                  {topic.title}
                </h2>

                <div className="space-y-3">
                  {topicItems.map((item) => (
                    <details
                      key={item.id}
                      className="group rounded-xl border border-border bg-surface shadow-card"
                    >
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-5 py-4 text-base font-semibold text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky [&::-webkit-details-marker]:hidden">
                        <ChevronDown
                          aria-hidden="true"
                          size={18}
                          className="shrink-0 text-sky-strong transition-transform duration-200 group-open:rotate-180"
                        />
                        <span>{item.question}</span>
                      </summary>
                      <div className="border-t border-border px-5 pb-5 pt-4 text-sm leading-relaxed text-body sm:text-base">
                        <p>{item.answer}</p>
                      </div>
                    </details>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <div className="mt-12 max-w-3xl rounded-xl border border-border bg-surface p-6 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-8">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-ink">{stillHaveQuestionsHeading}</h2>
            <p className="text-sm leading-relaxed text-body">{stillHaveQuestionsCopy}</p>
          </div>
          <div className="mt-4 sm:mt-0">
            <HardNavLink
              href={CONTACT_HREF}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-canvas px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              <span>{contactCtaLabel}</span>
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
