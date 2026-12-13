import { ArrowRight } from 'lucide-react';
import { APP_REGISTER_HREF } from '@/lib/marketing-routes';
import { SITE_CONTENT } from '@/content/marketing/site';
import { HardNavLink, MarketingLink } from './hard-nav-link';

interface CtaBandProps {
  eyebrow?: string;
  heading: string;
  description: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
}

/**
 * Closing call-to-action band shared across marketing pages. Body CTAs always
 * point to `/login?mode=register` via a full document load (AC-3, AC-4).
 */
export function CtaBand({
  eyebrow = 'Ready when you are',
  heading,
  description,
  primaryLabel = SITE_CONTENT.primaryCtaLabel,
  secondaryLabel,
  secondaryHref,
}: CtaBandProps) {
  return (
    <section className="marketing-deferred-section py-14 sm:py-20">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-border bg-surface px-6 py-10 shadow-card sm:px-10 sm:py-14">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl space-y-3">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
                {eyebrow}
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
                {heading}
              </h2>
              <p className="text-base leading-relaxed text-body">{description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <HardNavLink
                href={APP_REGISTER_HREF}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-sky px-5 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              >
                <span>{primaryLabel}</span>
                <ArrowRight aria-hidden="true" size={16} />
              </HardNavLink>
              {secondaryLabel && secondaryHref && (
                <MarketingLink
                  href={secondaryHref}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                >
                  {secondaryLabel}
                </MarketingLink>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
