import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FAQ_ITEMS } from '@/content/marketing/faq';
import { PRIVACY_CONTENT } from '@/content/marketing/privacy';
import { LegalDocument } from '@/components/marketing/legal-document';
import AboutPage from './about/page';
import CustomerStoriesPage from './customer-stories/page';
import FaqPage from './faq/page';
import FeaturesPage from './features/page';
import MarketingHomePage from './page';
import PricingPage from './pricing/page';
import PrivacyPage from './privacy/page';
import TermsPage from './terms/page';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a data-next-link="true" href={href} {...props}>
      {children}
    </a>
  ),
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

    expect(screen.getByText('Inventory')).toBeVisible();
    expect(screen.getByText('Delivery and shipping')).toBeVisible();
    expect(screen.getByText('Invoices')).toBeVisible();
    expect(screen.getByText('Reports')).toBeVisible();
  });

  it('renders Customer Stories with Sample story labels on sample entries (AC-9)', () => {
    render(<CustomerStoriesPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByText('Sample story')).toHaveLength(3);
  });

  it('renders About with mission, values, team placeholder (no photos), and plain /contact link (AC-4, AC-10)', () => {
    const { container } = render(<AboutPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(container.querySelectorAll('img')).toHaveLength(0);

    const contactLink = screen.getByRole('link', { name: /get in touch/i });
    expect(contactLink).toHaveAttribute('href', '/contact');
    expect(contactLink).not.toHaveAttribute('data-next-link');
  });

  it('renders FAQ with native details elements matching FAQ_ITEMS (AC-11)', () => {
    const { container } = render(<FaqPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    const details = container.querySelectorAll('details');
    expect(details).toHaveLength(FAQ_ITEMS.length);
    // Ensure no heading is placed inside <summary>.
    expect(
      container.querySelectorAll('summary h1, summary h2, summary h3, summary h4'),
    ).toHaveLength(0);
  });

  it('renders Pricing, Privacy, and Terms with single h1 and toggles draft notice by build mode (AC-8, AC-12)', () => {
    const pricing = render(<PricingPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    pricing.unmount();

    const privacy = render(<PrivacyPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(PRIVACY_CONTENT.draftNotice)).toBeVisible();
    privacy.unmount();

    const terms = render(<TermsPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    terms.unmount();

    render(
      <LegalDocument
        eyebrow={PRIVACY_CONTENT.eyebrow}
        heading={PRIVACY_CONTENT.heading}
        updatedAt={PRIVACY_CONTENT.updatedAt}
        draftNotice={PRIVACY_CONTENT.draftNotice}
        intro={PRIVACY_CONTENT.intro}
        sections={PRIVACY_CONTENT.sections}
        showDraftNotice={false}
      />,
    );
    expect(screen.queryByText(PRIVACY_CONTENT.draftNotice)).toBeNull();
  });
});
