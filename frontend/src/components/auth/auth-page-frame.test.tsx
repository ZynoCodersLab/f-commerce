import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { AuthPageFrame } from './auth-page-frame';

// Covers AC-17: shared public auth frame renders brand, theme toggle, main landmark,
// decorative logos, children, and optional footer cleanly.

describe('AuthPageFrame', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders brand header, decorative logos, accessible theme toggle, and child content without footer', async () => {
    const user = userEvent.setup();
    render(
      <ThemeBoundary>
        <AuthPageFrame>
          <h1>Reset heading</h1>
        </AuthPageFrame>
      </ThemeBoundary>,
    );

    expect(screen.getByRole('main')).toBeVisible();
    expect(screen.getByRole('banner')).toBeVisible();
    expect(screen.getByText('F Commerce')).toBeVisible();
    expect(screen.getByText('Order Desk')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Reset heading' })).toBeVisible();

    const images = document.querySelectorAll('img');
    expect(images).toHaveLength(2);
    for (const img of images) {
      expect(img).toHaveAttribute('alt', '');
    }

    const themeButton = screen.getByRole('button', { name: /use (dark|light) theme/i });
    const initialLabel = themeButton.getAttribute('aria-label');
    await user.click(themeButton);
    expect(themeButton.getAttribute('aria-label')).not.toBe(initialLabel);
  });

  it('renders the optional footer when provided', () => {
    render(
      <ThemeBoundary>
        <AuthPageFrame footer="Single use links expire automatically.">
          <p>Body</p>
        </AuthPageFrame>
      </ThemeBoundary>,
    );

    expect(screen.getByText('Single use links expire automatically.')).toBeVisible();
  });
});
