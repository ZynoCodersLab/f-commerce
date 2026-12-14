export type PricingCurrency = 'USD' | 'BDT';

export interface PricingPlan {
  readonly id: 'free' | 'growth' | 'pro';
  readonly name: string;
  readonly tagline: string;
  readonly badge?: string;
  readonly comingSoon: boolean;
  readonly prices: Readonly<Record<PricingCurrency, number>>;
  readonly billingPeriod: string;
  readonly limits: readonly string[];
  readonly ctaLabel: string;
}

export const PRICING_CURRENCIES: readonly {
  readonly code: PricingCurrency;
  readonly label: string;
}[] = [
  { code: 'USD', label: 'USD' },
  { code: 'BDT', label: 'BDT' },
] as const;

export const PRICING_CONTENT = {
  metaTitle: 'Pricing',
  metaDescription:
    'Simple pricing for social commerce teams. Start on the Free plan today; Growth and Pro plans are coming soon.',
  eyebrow: 'Pricing',
  heading: 'Start free today. Upgrade only when your team grows.',
  intro:
    'Everyone begins on the Free plan with full core order desk workflows. Paid plans are coming soon as we launch inventory, shipping, and reporting.',
  currencyLabel: 'Display currency',
  paidPlansNote:
    'Paid plans are coming soon and billing is not enabled yet. Everyone starts on the Free plan with no credit card required.',
  plans: [
    {
      id: 'free',
      name: 'Free',
      tagline: 'For solo social sellers replacing notebooks and spreadsheets.',
      comingSoon: false,
      // TODO(launch): replace placeholder Free plan limits if launch limits change
      prices: { USD: 0, BDT: 0 },
      billingPeriod: '/month',
      limits: [
        'Up to 60 orders per month',
        '1 owner + 1 staff seat',
        'Orders, customers, products & variants',
        'Payments ledger & daily dashboard',
        'Multi-currency & business timezone',
      ],
      ctaLabel: 'Start free',
    },
    {
      id: 'growth',
      name: 'Growth',
      tagline: 'For busy shops with daily packing teams and higher order volume.',
      badge: 'Coming soon',
      comingSoon: true,
      // TODO(launch): replace placeholder Growth plan prices and limits before enabling billing
      prices: { USD: 4.99, BDT: 499 },
      billingPeriod: '/month',
      limits: [
        'Up to 500 orders per month',
        'Up to 5 team seats with Owner & Staff roles',
        'Everything in Free',
        'Priority email & WhatsApp support',
        'Early access to inventory & courier tracking',
      ],
      ctaLabel: 'Start free',
    },
    {
      id: 'pro',
      name: 'Pro',
      tagline: 'For established multi-moderator brands scaling across channels.',
      badge: 'Coming soon',
      comingSoon: true,
      // TODO(launch): replace placeholder Pro plan prices and limits before enabling billing
      prices: { USD: 14.99, BDT: 1499 },
      billingPeriod: '/month',
      limits: [
        'Unlimited monthly orders',
        'Up to 15 team seats',
        'Everything in Growth',
        'Printable invoices & monthly reports (when launched)',
        'Dedicated onboarding assistance',
      ],
      ctaLabel: 'Start free',
    },
  ] as readonly PricingPlan[],
  questionsHeading: 'Questions about plans?',
  questionsCopy:
    'Read our FAQ for details on team seats, currencies, and data ownership, or message our team directly.',
  faqLinkLabel: 'Read the FAQ',
  contactLinkLabel: 'Contact us',
  ctaBand: {
    eyebrow: 'No card needed',
    heading: 'Begin on Free and organise today’s orders.',
    description:
      'Create your account in under two minutes. When paid tiers open, you will always have advance notice before any changes.',
    primaryLabel: 'Start free',
  },
} as const;

const priceFormatters = new Map<PricingCurrency, Intl.NumberFormat>();

/**
 * Formats stored plan amounts with `Intl.NumberFormat('en-US', { style: 'currency', currency })`
 * using its default fraction digits (AC-8). Never performs runtime conversion.
 */
export function formatPlanPrice(amount: number, currency: PricingCurrency): string {
  let formatter = priceFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    });
    priceFormatters.set(currency, formatter);
  }
  return formatter.format(amount);
}
