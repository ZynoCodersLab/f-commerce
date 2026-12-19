import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { ABOUT_CONTENT } from '@/content/marketing/about';
import { CONTACT_CONTENT } from '@/content/marketing/contact';
import { FAQ_CONTENT, FAQ_ITEMS, FAQ_TOPICS } from '@/content/marketing/faq';
import { FEATURES_CONTENT } from '@/content/marketing/features';
import { HOME_CONTENT } from '@/content/marketing/home';
import { PRIVACY_CONTENT } from '@/content/marketing/privacy';
import { STORIES_CONTENT } from '@/content/marketing/stories';
import { TERMS_CONTENT } from '@/content/marketing/terms';
import { LegalDocument } from '@/components/marketing/legal-document';
import AppGroupLayout, { metadata as appGroupMetadata } from '@/app/(app)/layout';
import RootLayout, { metadata as rootMetadata } from '@/app/layout';
import AboutPage from './about/page';
import ContactPage from './contact/page';
import CustomerStoriesPage from './customer-stories/page';
import FaqPage from './faq/page';
import FeaturesPage from './features/page';
import MarketingLayout, { metadata as marketingLayoutMetadata } from './layout';
import MarketingHomePage from './page';
import PricingPage from './pricing/page';
import PrivacyPage from './privacy/page';
import TermsPage from './terms/page';

vi.mock('next/font/google', () => ({
  DM_Sans: () => ({ variable: '--font-dm-sans' }),
  IBM_Plex_Mono: () => ({ variable: '--font-plex-mono' }),
}));

vi.mock('next/script', () => ({
  default: () => null,
}));

vi.mock('@/components/business/business-settings-provider', () => ({
  BusinessSettingsProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-business-provider="true">{children}</div>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => {
    void _prefetch;
    return (
      <a data-next-link="true" href={href} {...props}>
        {children}
      </a>
    );
  },
}));

describe('Marketing pages', () => {
  it('renders Home with all AC-6 sections, channel labels, and /features anchors', () => {
    render(<MarketingHomePage />);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText('Facebook')).toBeVisible();
    expect(screen.getByText('WhatsApp')).toBeVisible();
    expect(screen.getByText('Instagram')).toBeVisible();

    expect(screen.getByRole('link', { name: /explore orders/i })).toHaveAttribute(
      'href',
      '/features#orders',
    );
    expect(screen.getByRole('link', { name: /explore customers/i })).toHaveAttribute(
      'href',
      '/features#customers',
    );
    expect(screen.getByRole('link', { name: /explore payments/i })).toHaveAttribute(
      'href',
      '/features#payments',
    );
    expect(screen.getByRole('link', { name: /explore dashboard/i })).toHaveAttribute(
      'href',
      '/features#dashboard',
    );
    expect(screen.getByRole('link', { name: /read all stories/i })).toHaveAttribute(
      'href',
      '/customer-stories',
    );
    expect(screen.getByRole('link', { name: /view all faq/i })).toHaveAttribute('href', '/faq');

    const heroImages = Array.from(document.querySelectorAll('figure img'));
    expect(heroImages).toHaveLength(2);
    for (const img of heroImages) {
      expect(img).toHaveAttribute('loading', 'eager');
    }

    // Verify AC-6 ordered sections and teaser counts on Home.
    expect(HOME_CONTENT.painToSolution.items).toHaveLength(3);
    for (const pair of HOME_CONTENT.painToSolution.items) {
      expect(screen.getByText(pair.problem)).toBeVisible();
      expect(screen.getByText(pair.solution)).toBeVisible();
    }
    expect(HOME_CONTENT.howItWorks.steps).toHaveLength(3);
    for (const step of HOME_CONTENT.howItWorks.steps) {
      expect(screen.getByText(step.title)).toBeVisible();
    }
    expect(screen.getAllByText('Sample story')).toHaveLength(3);
    expect(screen.getByText('$0.00')).toBeVisible();
    const h2s = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent);
    expect(h2s).toEqual([
      HOME_CONTENT.painToSolution.heading,
      HOME_CONTENT.featureHighlights.heading,
      HOME_CONTENT.howItWorks.heading,
      HOME_CONTENT.storiesTeaser.heading,
      HOME_CONTENT.pricingTeaser.heading,
      HOME_CONTENT.faqTeaser.heading,
      HOME_CONTENT.finalCta.heading,
    ]);
  });

  it('renders Features with all seven capability anchors and roadmap items without dates (AC-7)', () => {
    const { container } = render(<FeaturesPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    for (const id of [
      'orders',
      'customers',
      'products',
      'payments',
      'dashboard',
      'team',
      'currencies-timezone',
    ]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }

    const firstImages = Array.from(container.querySelectorAll('#orders figure img'));
    expect(firstImages).toHaveLength(2);
    for (const img of firstImages) {
      expect(img).toHaveAttribute('loading', 'eager');
    }
    const laterImages = Array.from(container.querySelectorAll('#customers figure img'));
    expect(laterImages).toHaveLength(2);
    for (const img of laterImages) {
      expect(img).toHaveAttribute('loading', 'lazy');
    }

    expect(screen.getByText('Inventory')).toBeVisible();
    expect(screen.getByText('Delivery and shipping')).toBeVisible();
    expect(screen.getByText('Invoices')).toBeVisible();
    expect(screen.getByText('Reports')).toBeVisible();

    // Jump navigation links map 1:1 to capability section ids, icon cards handle screenshot-less features, and roadmap names have no dates (AC-7).
    const jumpNav = screen.getByRole('navigation', { name: FEATURES_CONTENT.jumpNavLabel });
    for (const cap of FEATURES_CONTENT.capabilities) {
      expect(jumpNav.querySelector(`a[href="#${cap.id}"]`)).not.toBeNull();
    }
    expect(container.querySelectorAll('#team figure, #currencies-timezone figure')).toHaveLength(0);
    expect(screen.getAllByText(FEATURES_CONTENT.includedLabel)).toHaveLength(2);
    for (const roadmapItem of FEATURES_CONTENT.roadmap.items) {
      expect(`${roadmapItem.title} ${roadmapItem.summary}`).not.toMatch(/\b20\d{2}\b|\bQ[1-4]\b/i);
    }
  });

  it('renders Customer Stories with Sample story labels only when isSample is true and covers three seller types (AC-9)', () => {
    const initial = render(<CustomerStoriesPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByText('Sample story')).toHaveLength(3);
    for (const story of STORIES_CONTENT.stories) {
      expect(screen.getByText(story.businessType)).toBeVisible();
      expect(screen.getByText(story.outcomes[0])).toBeVisible();
    }
    initial.unmount();

    // Mutate one entry temporarily in memory to prove isSample: false hides its Sample story badge (AC-9).
    const first = STORIES_CONTENT.stories[0] as { isSample: boolean };
    first.isSample = false;
    try {
      const updated = render(<CustomerStoriesPage />);
      expect(updated.getAllByText('Sample story')).toHaveLength(2);
    } finally {
      first.isSample = true;
    }
  });

  it('renders About with mission, values, team placeholder (no photos), and plain /contact link (AC-4, AC-10)', () => {
    const { container } = render(<AboutPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(ABOUT_CONTENT.values).toHaveLength(3);
    for (const val of ABOUT_CONTENT.values) {
      expect(screen.getByText(val.title)).toBeVisible();
    }
    expect(screen.getByText(ABOUT_CONTENT.team.heading)).toBeVisible();

    const contactLink = screen.getByRole('link', { name: /get in touch/i });
    expect(contactLink).toHaveAttribute('href', '/contact');
    expect(contactLink).not.toHaveAttribute('data-next-link');
  });

  it('renders FAQ with native details elements grouped by topic and a plain /contact link (AC-4, AC-11)', () => {
    const { container } = render(<FaqPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    const details = container.querySelectorAll('details');
    expect(details).toHaveLength(FAQ_ITEMS.length);
    for (const topic of FAQ_TOPICS) {
      expect(screen.getByRole('heading', { name: topic.title })).toBeVisible();
    }
    // Ensure no heading is placed inside <summary>.
    expect(
      container.querySelectorAll('summary h1, summary h2, summary h3, summary h4'),
    ).toHaveLength(0);

    const contactLink = screen.getByRole('link', { name: FAQ_CONTENT.contactCtaLabel });
    expect(contactLink).toHaveAttribute('href', '/contact');
    expect(contactLink).not.toHaveAttribute('data-next-link');
  });

  it('renders Pricing with FAQ soft link, plain Contact link, Privacy & Terms disclosures, and ContactPage fallback links (AC-1, AC-4, AC-8, AC-12, AC-13)', () => {
    const pricing = render(<PricingPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /read the faq/i })).toHaveAttribute(
      'data-next-link',
      'true',
    );
    expect(screen.getByRole('link', { name: /contact us/i })).not.toHaveAttribute('data-next-link');
    pricing.unmount();

    const privacy = render(<PrivacyPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(PRIVACY_CONTENT.updatedAt)).toBeVisible();
    expect(screen.queryByText(PRIVACY_CONTENT.draftNotice)).toBeNull();
    const privacyText = privacy.container.textContent ?? '';
    for (const required of [
      'Cloudflare R2',
      'Resend',
      'Cloudflare Turnstile',
      'localStorage',
      'SameSite=Strict',
    ]) {
      expect(privacyText).toContain(required);
    }
    privacy.unmount();

    const terms = render(<TermsPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(TERMS_CONTENT.updatedAt)).toBeVisible();
    expect(screen.queryByText(TERMS_CONTENT.draftNotice)).toBeNull();
    terms.unmount();

    const contact = render(<ContactPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(CONTACT_CONTENT.heading)).toBeVisible();
    expect(contact.container.querySelector('noscript')).not.toBeNull();
    const ssrContactDoc = new DOMParser().parseFromString(
      renderToStaticMarkup(<ContactPage />),
      'text/html',
    );
    const noScriptLinks = [...ssrContactDoc.querySelectorAll('noscript a')];
    expect(noScriptLinks).toHaveLength(1);
    expect(noScriptLinks[0].getAttribute('href')).toMatch(/^mailto:/);
    for (const anchor of noScriptLinks) {
      expect(anchor.className).toContain('min-h-11');
      expect(anchor.className).toContain('min-w-11');
    }
    expect(
      screen.getByRole('complementary', { name: CONTACT_CONTENT.directHeading }),
    ).toBeVisible();
    expect(document.querySelector('a[href^="mailto:"]')).not.toBeNull();
    expect(document.querySelector('a[href^="https://wa.me/"]')).toBeNull();
    expect(document.querySelector('a[href="https://www.facebook.com/ZynoCodersLab"]')).toBeNull();
    contact.unmount();

    render(
      <LegalDocument
        eyebrow={PRIVACY_CONTENT.eyebrow}
        heading={PRIVACY_CONTENT.heading}
        updatedAt={PRIVACY_CONTENT.updatedAt}
        draftNotice={PRIVACY_CONTENT.draftNotice}
        intro={PRIVACY_CONTENT.intro}
        sections={PRIVACY_CONTENT.sections}
        showDraftNotice
      />,
    );
    expect(screen.getByText(PRIVACY_CONTENT.draftNotice)).toBeVisible();
  });

  it('keeps BusinessSettingsProvider and noindex only inside (app) layout and provides skip link + title template in (marketing) layout (AC-1, AC-2, AC-20, AC-21)', () => {
    expect(rootMetadata.metadataBase?.toString()).toBe('http://localhost:3000/');
    const rootHtml = renderToStaticMarkup(
      <RootLayout>
        <div data-child="true" />
      </RootLayout>,
    );
    expect(rootHtml).not.toContain('data-business-provider');

    expect(appGroupMetadata.robots).toEqual({ index: false, follow: false });
    const appHtml = renderToStaticMarkup(
      <AppGroupLayout>
        <div data-seller-child="true" />
      </AppGroupLayout>,
    );
    expect(appHtml).toContain('data-business-provider="true"');

    expect(marketingLayoutMetadata.title).toEqual({
      default: 'F Commerce Order Desk',
      template: '%s · F Commerce Order Desk',
    });
    const marketingHtml = renderToStaticMarkup(
      <ThemeBoundary>
        <MarketingLayout>
          <p>Page body</p>
        </MarketingLayout>
      </ThemeBoundary>,
    );
    expect(marketingHtml).toContain('href="#main"');
    expect(marketingHtml).toContain('<main id="main" tabindex="-1"');
  });
});
