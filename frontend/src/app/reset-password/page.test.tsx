import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { getAuth, setAuth } from '@/lib/auth-client';

const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/reset-password',
  useRouter: () => ({ replace: replaceMock }),
}));

import ResetPasswordPage from './page';

const VALID_TOKEN = 'abcDEF0123456789-_abcDEF0123456789-_abcDEF0';

function jsonResponse(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.history.replaceState(null, '', '/reset-password');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the generic invalid state when fragment token is missing or malformed (AC-7)', async () => {
    render(
      <ThemeBoundary>
        <ResetPasswordPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /this link is no longer valid/i })).toBeVisible();
    });
    expect(screen.getByRole('link', { name: /request a new link/i })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('survives React Strict Mode, strips hash, toggles password visibility, clears auth, and redirects (AC-7, AC-9, AC-17)', async () => {
    setAuth({ accessToken: 'old-token', businessId: 'biz-1' });
    window.history.replaceState(null, '', `/reset-password#${VALID_TOKEN}`);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(200, {
          email: 'owner@example.com',
          expiresAt: '2026-12-07T09:05:00.000Z',
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { success: true }));

    render(
      <StrictMode>
        <ThemeBoundary>
          <ResetPasswordPage />
        </ThemeBoundary>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /choose a new password/i })).toBeVisible();
    });

    expect(window.location.hash).toBe('');
    expect(screen.getByText('for owner@example.com')).toBeVisible();
    // Deduplicated verify call even inside React Strict Mode.
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const passwordInput = screen.getByLabelText(/^new password$/i);
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggle = screen.getByRole('button', { name: /^show password$/i });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: /^hide password$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.change(passwordInput, { target: { value: 'brand-new-password-123' } });
    fireEvent.click(screen.getByRole('button', { name: /save new password/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login?reset=success');
    });
    expect(getAuth()).toBeNull();
  });

  it('switches to invalid view if confirm returns RESET_LINK_INVALID', async () => {
    window.history.replaceState(null, '', `/reset-password#${VALID_TOKEN}`);
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(200, {
          email: 'owner@example.com',
          expiresAt: '2026-12-07T09:05:00.000Z',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: 'RESET_LINK_INVALID',
          message: 'This link is no longer valid.',
        }),
      );

    render(
      <ThemeBoundary>
        <ResetPasswordPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /choose a new password/i })).toBeVisible();
    });

    fireEvent.change(screen.getByLabelText(/^new password$/i), {
      target: { value: 'brand-new-password-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save new password/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /this link is no longer valid/i })).toBeVisible();
    });
  });
});
