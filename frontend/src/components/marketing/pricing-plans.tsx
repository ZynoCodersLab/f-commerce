'use client';

import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { APP_REGISTER_HREF } from '@/lib/marketing-routes';
import {
  PRICING_CONTENT,
  PRICING_CURRENCIES,
  formatPlanPrice,
  type PricingCurrency,
} from '@/content/marketing/pricing';
import { HardNavLink } from './hard-nav-link';

export type PreformattedPlanPrices = Readonly<
  Record<string, Readonly<Record<PricingCurrency, string>>>
>;

interface PricingPlansProps {
  /** Preformatted server prices from `formatPlanPrice` to avoid browser ICU init on mount. */
  formattedPrices?: PreformattedPlanPrices;
}

/**
 * Interactive Pricing tier grid with client-side USD / BDT switch (AC-8).
 * Currency selection lives in React state only (default USD, never persisted)
 * and formats stored amounts via `Intl.NumberFormat('en-US', { style: 'currency', currency })`.
 */
export function PricingPlans({ formattedPrices }: PricingPlansProps = {}) {
  const [currency, setCurrency] = useState<PricingCurrency>('USD');

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <span id="pricing-currency-label" className="text-sm font-semibold text-ink">
            {PRICING_CONTENT.currencyLabel}
          </span>
          <div
            role="group"
            aria-labelledby="pricing-currency-label"
            className="inline-flex rounded-lg border border-border bg-surface p-1"
          >
            {PRICING_CURRENCIES.map((item) => {
              const selected = currency === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCurrency(item.code)}
                  className={`inline-flex min-h-11 min-w-20 items-center justify-center rounded-md px-3.5 font-mono text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky ${
                    selected
                      ? 'bg-sky text-on-sky'
                      : 'text-body hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="max-w-md text-sm leading-relaxed text-muted">
          {PRICING_CONTENT.paidPlansNote}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {PRICING_CONTENT.plans.map((plan) => {
          const formattedAmount =
            formattedPrices?.[plan.id]?.[currency] ??
            formatPlanPrice(plan.prices[currency], currency);
          const isHighlighted = plan.id === 'free';

          return (
            <article
              key={plan.id}
              className={`flex flex-col justify-between rounded-xl border bg-surface p-6 shadow-card sm:p-8 ${
                isHighlighted ? 'border-sky ring-1 ring-sky/25' : 'border-border'
              }`}
            >
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold text-ink">{plan.name}</h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-body">{plan.tagline}</p>
                  </div>
                  {plan.badge && (
                    <span className="inline-flex min-h-7 shrink-0 items-center rounded-full border border-sky/30 bg-sky-soft px-2.5 text-xs font-semibold text-sky-strong">
                      {plan.badge}
                    </span>
                  )}
                </div>

                <div className="border-y border-border py-5">
                  <p className="flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                      {formattedAmount}
                    </span>
                    <span className="text-sm font-medium text-muted">{plan.billingPeriod}</span>
                  </p>
                </div>

                <ul className="space-y-3 text-sm text-body">
                  {plan.limits.map((limit) => (
                    <li key={limit} className="flex items-start gap-2.5">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-sky-strong"
                        size={16}
                      />
                      <span>{limit}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 pt-2">
                <HardNavLink
                  href={APP_REGISTER_HREF}
                  className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky ${
                    isHighlighted
                      ? 'bg-sky text-on-sky hover:bg-sky-strong'
                      : 'border border-border bg-canvas text-ink hover:border-sky'
                  }`}
                >
                  <span>{plan.ctaLabel}</span>
                  <ArrowRight aria-hidden="true" size={16} />
                </HardNavLink>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
