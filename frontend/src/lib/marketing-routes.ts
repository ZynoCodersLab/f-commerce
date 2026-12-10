export interface MarketingRoute {
  readonly href:
    | '/'
    | '/features'
    | '/pricing'
    | '/about'
    | '/contact'
    | '/faq'
    | '/customer-stories'
    | '/privacy'
    | '/terms';
  readonly label: string;
  /** True when navigation must be a full document load so the target CSP applies (AC-4). */
  readonly hardNavigation?: boolean;
}

/**
 * Single source of truth for the nine public marketing routes used by
 * navigation, footer, and `/sitemap.xml` (AC-1, AC-2, AC-20).
 */
export const MARKETING_ROUTES: readonly MarketingRoute[] = [
  { href: '/', label: 'Home' },
  { href: '/features', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/customer-stories', label: 'Customer Stories' },
  { href: '/about', label: 'About' },
  { href: '/faq', label: 'FAQ' },
  { href: '/contact', label: 'Contact', hardNavigation: true },
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
] as const;

export const HEADER_NAV_ROUTES: readonly MarketingRoute[] = [
  { href: '/features', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/customer-stories', label: 'Customer Stories' },
  { href: '/about', label: 'About' },
] as const;

export const FOOTER_PRODUCT_ROUTES: readonly MarketingRoute[] = [
  { href: '/features', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/customer-stories', label: 'Customer Stories' },
  { href: '/faq', label: 'FAQ' },
] as const;

export const FOOTER_COMPANY_ROUTES: readonly MarketingRoute[] = [
  { href: '/about', label: 'About' },
  { href: '/contact', label: 'Contact', hardNavigation: true },
] as const;

export const FOOTER_LEGAL_ROUTES: readonly MarketingRoute[] = [
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
] as const;

export const APP_LOGIN_HREF = '/login';
export const APP_REGISTER_HREF = '/login?mode=register';
export const APP_DASHBOARD_HREF = '/dashboard';
export const CONTACT_HREF = '/contact';
