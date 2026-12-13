import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MarketingHomePage from './page';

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

describe('MarketingHomePage', () => {
  it('renders a single h1, Start free plain anchors, and See pricing next/link (AC-1, AC-4)', () => {
    render(<MarketingHomePage />);

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);

    const startFreeLinks = screen.getAllByRole('link', { name: /start free/i });
    expect(startFreeLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of startFreeLinks) {
      expect(link).toHaveAttribute('href', '/login?mode=register');
      expect(link).not.toHaveAttribute('data-next-link');
    }

    const pricingLink = screen.getByRole('link', { name: /see pricing/i });
    expect(pricingLink).toHaveAttribute('href', '/pricing');
    expect(pricingLink).toHaveAttribute('data-next-link', 'true');
  });
});
