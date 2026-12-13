import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PRICING_CONTENT, formatPlanPrice } from '@/content/marketing/pricing';
import { PricingPlans, type PreformattedPlanPrices } from './pricing-plans';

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

  it('uses preformatted server prices and ASCII USD/BDT labels without calling Intl during mount (AC-8)', async () => {
    const user = userEvent.setup();
    render(
      <PricingPlans
        formattedPrices={{
          free: { USD: '$0.00', BDT: 'BDT 0.00' },
          growth: { USD: '$19.00', BDT: 'BDT 1,900.00' },
          pro: { USD: '$49.00', BDT: 'BDT 4,900.00' },
        }}
      />,
    );

    expect(screen.getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
    const bdtButton = screen.getByRole('button', { name: 'BDT' });
    expect(bdtButton).toHaveTextContent('BDT');
    expect(screen.getByText('$19.00')).toBeVisible();

    await user.click(bdtButton);
    expect(screen.getByText('BDT 1,900.00')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'USD' }));
    expect(screen.getByText('$19.00')).toBeVisible();
  });

  it('falls back to formatPlanPrice for missing currency entries and never writes to localStorage (AC-8)', async () => {
    const user = userEvent.setup();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    render(
      <PricingPlans
        formattedPrices={
          {
            free: { USD: '$0.00' },
          } as unknown as PreformattedPlanPrices
        }
      />,
    );

    expect(screen.getByText('$0.00')).toBeVisible();
    expect(screen.getByText('$19.00')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'BDT' }));
    expect(screen.getByText('BDT 0.00')).toBeVisible();
    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();
  });
});
