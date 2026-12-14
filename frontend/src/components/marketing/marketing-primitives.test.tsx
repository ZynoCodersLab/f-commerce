import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CtaBand } from './cta-band';
import { JsonLd, serialiseJsonLd } from './json-ld';
import { LegalDocument } from './legal-document';
import { ScreenshotFrame } from './screenshot-frame';
import { Section } from './section';

vi.mock('next/image', () => ({
  default: ({
    alt,
    src,
    fill: _fill,
    priority,
    loading,
    sizes,
    className,
  }: {
    alt: string;
    src: string;
    fill?: boolean;
    priority?: boolean;
    loading?: 'lazy' | 'eager';
    sizes?: string;
    className?: string;
  }) => {
    void _fill;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt={alt}
        src={src}
        data-priority={priority ? 'true' : undefined}
        data-loading={loading ?? 'none'}
        data-sizes={sizes}
        className={className}
      />
    );
  },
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

describe('marketing primitive components (AC-4, AC-6, AC-12, AC-20, AC-23)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders ScreenshotFrame placeholder when image sources are omitted, and passes loading/priority/sizes when present (AC-23)', () => {
    const { rerender } = render(
      <ScreenshotFrame
        asset={{
          alt: 'Orders workspace placeholder',
          placeholderLabel: 'ORDERS WORKSPACE',
          placeholderSummary: 'Pending and confirmed social orders',
          caption: 'Filter orders by channel.',
        }}
      />,
    );

    expect(screen.getByRole('img', { name: 'Orders workspace placeholder' })).toBeInTheDocument();
    expect(screen.getByText('Pending and confirmed social orders')).toBeVisible();
    expect(screen.getByText('Filter orders by channel.')).toBeVisible();

    rerender(
      <ScreenshotFrame
        asset={{
          lightSrc: '/marketing/dashboard-light.png',
          darkSrc: '/marketing/dashboard-dark.png',
          alt: 'Dashboard screenshot',
          placeholderLabel: 'DASHBOARD',
        }}
        priority
        loading="eager"
        sizes="560px"
      />,
    );

    const imgs = screen.getAllByRole('img', { name: 'Dashboard screenshot' });
    expect(imgs).toHaveLength(2);
    // Light image with priority omits explicit loading; dark variant keeps loading="eager".
    expect(imgs[0]).toHaveAttribute('data-priority', 'true');
    expect(imgs[0]).toHaveAttribute('data-loading', 'none');
    expect(imgs[0]).toHaveAttribute('data-sizes', '560px');
    expect(imgs[1]).toHaveAttribute('data-loading', 'eager');
    expect(document.querySelector('figcaption')).toBeNull();
  });

  it('renders Section id and CtaBand primary hard anchor plus optional secondary soft link (AC-4, AC-6)', () => {
    const { container } = render(
      <>
        <Section id="workflow" tone="surface" deferRender>
          <p>Inside section</p>
        </Section>
        <CtaBand
          heading="Start organising today"
          description="Set up in two minutes."
          secondaryLabel="See pricing"
          secondaryHref="/pricing"
        />
      </>,
    );

    const sectionEl = container.querySelector('section#workflow');
    expect(sectionEl).not.toBeNull();
    expect(screen.getByText('Inside section')).toBeVisible();

    const primaryCta = screen.getByRole('link', { name: /start free/i });
    expect(primaryCta).toHaveAttribute('href', '/login?mode=register');
    expect(primaryCta).not.toHaveAttribute('data-next-link');

    const secondaryCta = screen.getByRole('link', { name: /see pricing/i });
    expect(secondaryCta).toHaveAttribute('href', '/pricing');
    expect(secondaryCta).toHaveAttribute('data-next-link', 'true');
  });

  it('hides LegalDocument draft notice in production and preview builds by default and includes Last updated time and contact links (AC-12)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { container } = render(
      <LegalDocument
        eyebrow="Legal"
        heading="Terms of Service"
        updatedAt="2026-12-11"
        draftNotice="Draft, review with a lawyer before launch"
        intro="Intro copy."
        sections={[
          {
            id: 'accounts',
            heading: '1. Accounts',
            paragraphs: ['Account details.'],
            bullets: ['Keep credentials private.'],
          },
        ]}
      />,
    );

    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.queryByText(/review with a lawyer/i)).toBeNull();

    const timeEl = container.querySelector('time');
    expect(timeEl).toHaveAttribute('dateTime', '2026-12-11');
    expect(screen.getByText('2026-12-11')).toBeVisible();
    const contactLink = screen.getByRole('link', { name: /contact page/i });
    expect(contactLink).toHaveAttribute('href', '/contact');
    expect(contactLink).not.toHaveAttribute('data-next-link');
    expect(contactLink.className).toContain('min-h-11');
    expect(contactLink.className).toContain('min-w-11');

    const mailtoLink = document.querySelector('a[href^="mailto:"]');
    expect(mailtoLink).not.toBeNull();
    expect(mailtoLink?.className).toContain('min-h-11');
    expect(mailtoLink?.className).toContain('min-w-11');
  });

  it('escapes closing script tag sequences in JsonLd (AC-20)', () => {
    const raw = serialiseJsonLd({ name: 'A</script><script>alert(1)</script>' });
    expect(raw).not.toContain('</script>');
    expect(raw).toContain('\\u003c/script>');

    const { container } = render(<JsonLd data={{ '@type': 'Thing', name: 'Safe<tag>' }} />);
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script?.innerHTML).toContain('Safe\\u003ctag>');
  });
});
