import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { AuthPageFrame } from './auth-page-frame';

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

// Covers AC-17: shared public auth frame renders clickable brand link to home,
// theme toggle, main landmark, decorative logos, children, Back to home link,
// and optional footer cleanly.

describe('AuthPageFrame', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders brand link to home, decorative logos, accessible theme toggle, child content, and Back to home link', async () => {
    const user = userEvent.setup();
    render(
      <ThemeBoundary>
        <AuthPageFrame>
          <h1>Reset heading</h1>
        </AuthPageFrame>
      </ThemeBoundary>,
    );

    expect(screen.getByRole('main')).toBeVisible();
    const banner = screen.getByRole('banner');
    expect(banner).toBeVisible();

    const brandLink = within(banner).getByRole('link', { name: /f commerce\s+order desk/i });
    expect(brandLink).toBeVisible();
    expect(brandLink).toHaveAttribute('href', '/');
    expect(brandLink).not.toHaveAttribute('data-next-link');
    expect(within(brandLink).getByText('F Commerce')).toBeVisible();
    expect(within(brandLink).getByText('Order Desk')).toBeVisible();

    expect(screen.getByRole('heading', { name: 'Reset heading' })).toBeVisible();

    const images = brandLink.querySelectorAll('img');
    expect(images).toHaveLength(2);
    for (const img of images) {
      expect(img).toHaveAttribute('alt', '');
    }

    const backToHomeLink = screen.getByRole('link', { name: /^back to home$/i });
    expect(backToHomeLink).toBeVisible();
    expect(backToHomeLink).toHaveAttribute('href', '/');
    expect(backToHomeLink).not.toHaveAttribute('data-next-link');
    const backIcon = backToHomeLink.querySelector('svg');
    expect(backIcon).not.toBeNull();
    expect(backIcon).toHaveAttribute('aria-hidden', 'true');

    const themeButton = screen.getByRole('button', { name: /use (dark|light) theme/i });
    const initialLabel = themeButton.getAttribute('aria-label');
    await user.click(themeButton);
    expect(themeButton.getAttribute('aria-label')).not.toBe(initialLabel);
  });

  it('renders the optional footer alongside Back to home when provided', () => {
    render(
      <ThemeBoundary>
        <AuthPageFrame footer="Single use links expire automatically.">
          <p>Body</p>
        </AuthPageFrame>
      </ThemeBoundary>,
    );

    expect(screen.getByText('Single use links expire automatically.')).toBeVisible();
    expect(screen.getByRole('link', { name: /^back to home$/i })).toHaveAttribute('href', '/');
  });

  it('hides the Back to home link when showBackToHome is false while keeping the brand home link', () => {
    render(
      <ThemeBoundary>
        <AuthPageFrame showBackToHome={false}>
          <p>Body</p>
        </AuthPageFrame>
      </ThemeBoundary>,
    );

    expect(screen.queryByRole('link', { name: /^back to home$/i })).toBeNull();
    expect(screen.getByRole('link', { name: /f commerce\s+order desk/i })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
