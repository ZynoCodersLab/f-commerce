import { AlertTriangle } from 'lucide-react';
import { CONTACT_HREF } from '@/lib/marketing-routes';
import type { LegalSection } from '@/content/marketing/privacy';
import { SITE_CONTENT, getSupportMailtoUrl } from '@/content/marketing/site';
import { HardNavLink } from './hard-nav-link';
import { Section } from './section';

interface LegalDocumentProps {
  eyebrow: string;
  heading: string;
  updatedAt: string;
  draftNotice: string;
  intro: string;
  sections: readonly LegalSection[];
  showDraftNotice?: boolean;
}

/**
 * Shows the review draft notice only in a development build. Production and
 * preview builds (`NODE_ENV=production`) never render it.
 */
function shouldShowDraftNotice(
  env: { readonly NODE_ENV?: string } = { NODE_ENV: process.env.NODE_ENV },
): boolean {
  return env.NODE_ENV === 'development';
}

/**
 * Shared legal document view for `/privacy` and `/terms` (AC-12).
 * Shows the review draft notice in development builds only.
 */
export function LegalDocument({
  eyebrow,
  heading,
  updatedAt,
  draftNotice,
  intro,
  sections,
  showDraftNotice = shouldShowDraftNotice(),
}: LegalDocumentProps) {
  return (
    <Section tone="canvas" className="pb-20 pt-12 sm:pb-24 sm:pt-16">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-4 border-b border-border pb-8">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-4xl">
            {heading}
          </h1>
          <p className="font-mono text-xs text-muted">
            {SITE_CONTENT.legal.lastUpdatedPrefix} <time dateTime={updatedAt}>{updatedAt}</time>
          </p>
          <p className="text-base leading-relaxed text-body">{intro}</p>

          {showDraftNotice && (
            <div
              role="note"
              className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm font-medium text-warning"
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
              <span>{draftNotice}</span>
            </div>
          )}
        </header>

        <div className="space-y-10">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-24 space-y-3">
              <h2 className="text-xl font-semibold text-ink">{section.heading}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="text-base leading-relaxed text-body">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed text-body">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <div className="rounded-xl border border-border bg-surface p-6">
          <p className="text-sm leading-relaxed text-body">
            {SITE_CONTENT.legal.questionsPrefix}{' '}
            <a
              href={getSupportMailtoUrl()}
              className="inline-flex min-h-11 min-w-11 items-center font-semibold text-sky underline underline-offset-4 hover:text-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              {SITE_CONTENT.supportEmail}
            </a>{' '}
            {SITE_CONTENT.legal.questionsOrLabel}{' '}
            <HardNavLink
              href={CONTACT_HREF}
              className="inline-flex min-h-11 min-w-11 items-center font-semibold text-sky underline underline-offset-4 hover:text-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            >
              {SITE_CONTENT.legal.contactPageLabel}
            </HardNavLink>
            .
          </p>
        </div>
      </div>
    </Section>
  );
}
