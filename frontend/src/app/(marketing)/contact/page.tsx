import type { Metadata } from 'next';
import { Clock, Globe, Mail, MessageCircle } from 'lucide-react';
import { CONTACT_CONTENT } from '@/content/marketing/contact';
import { SITE_CONTENT, getSupportMailtoUrl, getWhatsAppUrl } from '@/content/marketing/site';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { getTurnstileSiteKey } from '@/lib/site-env';
import { ContactForm } from '@/components/marketing/contact-form';
import { Section } from '@/components/marketing/section';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/contact',
  title: CONTACT_CONTENT.metaTitle,
  description: CONTACT_CONTENT.metaDescription,
});

export default function ContactPage() {
  const siteKey = getTurnstileSiteKey();

  return (
    <>
      <Section tone="canvas" className="pb-16 pt-12 sm:pb-24 sm:pt-16">
        <div className="max-w-2xl space-y-4">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
            {CONTACT_CONTENT.eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-4xl">
            {CONTACT_CONTENT.heading}
          </h1>
          <p className="text-base leading-relaxed text-body sm:text-lg">{CONTACT_CONTENT.intro}</p>
        </div>

        <noscript>
          <div className="mt-8 rounded-lg border border-warning/40 bg-warning-soft p-5 text-sm text-warning">
            <p className="font-semibold">{CONTACT_CONTENT.noScriptNotice}</p>
            <ul className="mt-3 space-y-1 text-ink">
              <li>
                <a
                  className="inline-flex min-h-11 min-w-11 max-w-full flex-wrap items-center underline underline-offset-4"
                  href={getSupportMailtoUrl()}
                >
                  {SITE_CONTENT.supportEmail}
                </a>
              </li>
              <li>
                <a
                  className="inline-flex min-h-11 min-w-11 max-w-full flex-wrap items-center underline underline-offset-4"
                  href={getWhatsAppUrl()}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {CONTACT_CONTENT.directWhatsAppLabel}: {SITE_CONTENT.whatsappDisplay}
                </a>
              </li>
              <li>
                <a
                  className="inline-flex min-h-11 min-w-11 max-w-full flex-wrap items-center underline underline-offset-4"
                  href={SITE_CONTENT.facebookUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {CONTACT_CONTENT.directFacebookLabel}
                </a>
              </li>
            </ul>
          </div>
        </noscript>

        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          <div className="min-w-0 rounded-xl border border-border bg-surface p-4 shadow-card sm:p-8 lg:col-span-7">
            <ContactForm siteKey={siteKey} />
          </div>

          <aside
            aria-label={CONTACT_CONTENT.directHeading}
            className="min-w-0 space-y-6 lg:col-span-5"
          >
            <div className="rounded-xl border border-border bg-surface p-4 shadow-card sm:p-6">
              <h2 className="text-lg font-semibold text-ink">{CONTACT_CONTENT.directHeading}</h2>
              <p className="mt-2 text-sm leading-relaxed text-body">
                {CONTACT_CONTENT.directIntro}
              </p>

              <ul className="mt-5 space-y-3">
                <li>
                  <a
                    href={getSupportMailtoUrl()}
                    className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-canvas px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  >
                    <Mail aria-hidden="true" className="shrink-0 text-sky-strong" size={18} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">
                        {CONTACT_CONTENT.directEmailLabel}
                      </span>
                      <span className="block truncate text-muted">{SITE_CONTENT.supportEmail}</span>
                    </span>
                  </a>
                </li>

                <li>
                  <a
                    href={getWhatsAppUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-canvas px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  >
                    <MessageCircle
                      aria-hidden="true"
                      className="shrink-0 text-sky-strong"
                      size={18}
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">
                        {CONTACT_CONTENT.directWhatsAppLabel}
                      </span>
                      <span className="block font-mono text-xs text-muted">
                        {SITE_CONTENT.whatsappDisplay}
                      </span>
                    </span>
                  </a>
                </li>

                <li>
                  <a
                    href={SITE_CONTENT.facebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-canvas px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  >
                    <Globe aria-hidden="true" className="shrink-0 text-sky-strong" size={18} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">
                        {CONTACT_CONTENT.directFacebookLabel}
                      </span>
                      <span className="block truncate text-muted">{SITE_CONTENT.productName}</span>
                    </span>
                  </a>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-border bg-surface p-4 sm:p-6">
              <div className="flex items-start gap-3">
                <Clock aria-hidden="true" className="mt-0.5 shrink-0 text-sky-strong" size={18} />
                <div>
                  <h2 className="text-base font-semibold text-ink">
                    {CONTACT_CONTENT.responseTimeHeading}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-body">
                    {CONTACT_CONTENT.responseTimeBody}
                  </p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </Section>
    </>
  );
}
