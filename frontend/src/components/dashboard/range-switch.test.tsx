import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DashboardRangeSwitch } from './range-switch';

describe('DashboardRangeSwitch', () => {
  // covers: AC-13, AC-18
  it('exposes the active range with aria-pressed and supports keyboard navigation (AC-13, AC-18)', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(<DashboardRangeSwitch onChange={onChange} value="today" />);

    const group = screen.getByRole('group', { name: 'Date range' });
    expect(group).toBeVisible();

    const todayBtn = screen.getByRole('button', { name: 'Today' });
    const weekBtn = screen.getByRole('button', { name: 'Last 7 days' });
    const monthBtn = screen.getByRole('button', { name: 'This month' });

    expect(todayBtn).toHaveAttribute('aria-pressed', 'true');
    expect(weekBtn).toHaveAttribute('aria-pressed', 'false');
    expect(monthBtn).toHaveAttribute('aria-pressed', 'false');

    await user.tab();
    expect(todayBtn).toHaveFocus();
    await user.tab();
    expect(weekBtn).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('7d');

    await user.tab();
    expect(monthBtn).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith('month');
  });

  // covers: AC-13
  it('disables all buttons when disabled is true (AC-13)', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(<DashboardRangeSwitch disabled onChange={onChange} value="7d" />);

    const monthBtn = screen.getByRole('button', { name: 'This month' });
    expect(monthBtn).toBeDisabled();
    await user.click(monthBtn);
    expect(onChange).not.toHaveBeenCalled();
  });
});
