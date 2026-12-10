import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PRICING_CONTENT, formatPlanPrice } from '@/content/marketing/pricing';
import { PricingPlans } from './pricing-plans';

describe('PricingPlans', () => {
  it('defaults to USD, switches every plan to stored BDT amounts without persisting, and links all CTAs to /login?mode=register (AC-8)', async () => {
    const user = userEvent.setup();
    render(<PricingPlans />);

    const usdButton = screen.getByRole('button', { name: /usd/i });
    const bdtButton = screen.getByRole('button', { name: /bdt/i });
    expect(usdButton).toHaveAttribute('aria-pressed', 'true');
    expect(bdtButton).toHaveAttribute('aria-pressed', 'false');

    for (const plan of PRICING_CONTENT.plans) {
      expect(screen.getByText(formatPlanPrice(plan.prices.USD, 'USD'))).toBeVisible();
    }
    expect(screen.getAllByText('Coming soon')).toHaveLength(2);

    const ctaLinks = screen.getAllByRole('link', { name: /start free/i });
    expect(ctaLinks).toHaveLength(3);
    for (const link of ctaLinks) {
      expect(link).toHaveAttribute('href', '/login?mode=register');
    }

    await user.click(bdtButton);
    expect(bdtButton).toHaveAttribute('aria-pressed', 'true');
    expect(usdButton).toHaveAttribute('aria-pressed', 'false');

    for (const plan of PRICING_CONTENT.plans) {
      const expected = formatPlanPrice(plan.prices.BDT, 'BDT').replace(/\u00a0/g, ' ');
      expect(screen.getByText(expected)).toBeVisible();
    }
    expect(window.localStorage.length).toBe(0);
  });
});
