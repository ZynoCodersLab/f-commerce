export interface SiteContent {
  readonly productName: string;
  readonly shortBrandTop: string;
  readonly shortBrandBottom: string;
  readonly tagline: string;
  readonly footerSummary: string;
  readonly supportEmail: string;
  /** International digits only (no +, spaces, or dashes) used to build https://wa.me/<digits>. */
  readonly whatsappDigits: string;
  readonly whatsappDisplay: string;
  readonly whatsappLabel: string;
  readonly facebookUrl: string;
  readonly facebookGroupUrl: string;
  readonly facebookLabel: string;
  readonly primaryCtaLabel: string;
  readonly signInLabel: string;
  readonly goToDashboardLabel: string;
  readonly skipLinkLabel: string;
  readonly navAriaLabel: string;
  readonly mobileNavAriaLabel: string;
  readonly footerColumns: {
    readonly product: string;
    readonly company: string;
    readonly legal: string;
  };
  readonly legal: {
    readonly lastUpdatedPrefix: string;
    readonly questionsPrefix: string;
    readonly questionsOrLabel: string;
    readonly contactPageLabel: string;
  };
}

export const SITE_CONTENT: SiteContent = {
  productName: 'F Commerce Order Desk',
  shortBrandTop: 'F Commerce',
  shortBrandBottom: 'Order Desk',
  tagline: 'The calm order desk for social sellers.',
  footerSummary:
    'Track Facebook, WhatsApp, and Instagram orders, customer history, product variants, and payment balances in one structured workspace.',

  supportEmail: 'support@fcommerce.tech',

  whatsappDigits: '8801845362007',

  whatsappDisplay: '+880 1845 362 007',
  whatsappLabel: 'WhatsApp',

  facebookUrl: 'https://www.facebook.com/fcommerce.tech',
  facebookGroupUrl: 'https://www.facebook.com/groups/fcommercecommunity',
  facebookLabel: 'Facebook',
  primaryCtaLabel: 'Start free',
  signInLabel: 'Sign in',
  goToDashboardLabel: 'Go to dashboard',
  skipLinkLabel: 'Skip to main content',
  navAriaLabel: 'Primary',
  mobileNavAriaLabel: 'Mobile',
  footerColumns: {
    product: 'Product',
    company: 'Company',
    legal: 'Legal',
  },
  legal: {
    lastUpdatedPrefix: 'Last updated:',
    questionsPrefix: 'Questions? Email',
    questionsOrLabel: 'or visit our',
    contactPageLabel: 'Contact page',
  },
};

export function getWhatsAppUrl(digits: string = SITE_CONTENT.whatsappDigits): string {
  return `https://wa.me/${digits}`;
}

export function getSupportMailtoUrl(email: string = SITE_CONTENT.supportEmail): string {
  return `mailto:${email}`;
}
