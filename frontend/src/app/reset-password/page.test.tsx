import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { getAuth, setAuth } from '@/lib/auth-client';

const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/reset-password',
  useRouter: () => ({ replace: replaceMock }),
}));

import { metadata } from './layout';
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

  // Covers AC-15: layout exports expected title and noindex/nofollow metadata.
  it('exports noindex metadata and expected title (AC-15)', () => {
    expect(metadata.title).toBe('Choose a new password · F Commerce');
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  // Covers AC-5, AC-7, AC-17: malformed tokens strip hash, skip verify API, and focus heading.
  it('strips malformed fragment tokens, makes zero verify requests, and focuses invalid heading (AC-5, AC-7, AC-17)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    window.history.replaceState(null, '', `/reset-password#${'A'.repeat(42)}+`);

    render(
      <ThemeBoundary>
        <ResetPasswordPage />
      </ThemeBoundary>,
    );

    const heading = await screen.findByRole('heading', { name: /this link is no longer valid/i });
    expect(heading).toHaveFocus();
    expect(window.location.hash).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByText('Reset links work once and expire after 1 hour.')).toBeVisible();
  });

  // Covers AC-7, AC-17: verify omits auth headers when signed in and switches to invalid on RESET_LINK_INVALID.
  it('verifies without bearer headers and shows invalid state when verify returns RESET_LINK_INVALID (AC-7)', async () => {
    setAuth({ accessToken: 'stale-jwt', businessId: 'biz-1' });
    window.history.replaceState(null, '', `/reset-password#${VALID_TOKEN}`);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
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

    await screen.findByRole('heading', { name: /this link is no longer valid/i });
    const headers = fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string> | undefined;
    expect(headers?.Authorization).toBeUndefined();
    expect(headers?.['x-business-id']).toBeUndefined();
    expect(screen.queryByText(/for /i)).not.toBeInTheDocument();
  });

  // Covers AC-7, AC-11, AC-17: transient verify errors offer Try again using the stored ref token.
  it('retries verify cleanly after a transient failure even though hash was stripped (AC-7, AC-11, AC-17)', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/reset-password#${VALID_TOKEN}`);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(429, {
          error: 'RATE_LIMITED',
          message: 'Too many attempts. Try again later.',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          email: 'owner@example.com',
          expiresAt: '2026-12-07T09:05:00.000Z',
        }),
      );

    render(
      <ThemeBoundary>
        <ResetPasswordPage />
      </ThemeBoundary>,
    );

    const errHeading = await screen.findByRole('heading', { name: /could not check your link/i });
    expect(errHeading).toHaveFocus();
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts. Try again later.');

    await user.click(screen.getByRole('button', { name: /try again/i }));

    await screen.findByRole('heading', { name: /choose a new password/i });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({ token: VALID_TOKEN });
  });

  // Covers AC-8, AC-11, AC-17, AC-18: client validation (7 and 129 chars without truncation),
  // server VALIDATION_ERROR, and 429 keeping auth untouched.
  it('enforces 8 to 128 char validation without maxLength truncation and handles server errors cleanly (AC-8, AC-11, AC-17, AC-18)', async () => {
    const user = userEvent.setup();
    setAuth({ accessToken: 'keep-until-success', businessId: 'biz-1' });
    window.history.replaceState(null, '', `/reset-password#${VALID_TOKEN}`);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(200, {
          email: 'owner@example.com',
          expiresAt: '2026-12-07T09:05:00.000Z',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: 'VALIDATION_ERROR',
          message: 'Password validation failed',
          fields: { password: 'Password must be at most 128 characters' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(429, {
          error: 'RATE_LIMITED',
          message: 'Too many attempts. Try again later.',
        }),
      );

    render(
      <ThemeBoundary>
        <ResetPasswordPage />
      </ThemeBoundary>,
    );

    await screen.findByRole('heading', { name: /choose a new password/i });
    const input = screen.getByLabelText(/^new password$/i);
    expect(input).not.toHaveAttribute('maxLength');

    // 7 chars rejected client side
    await user.type(input, '1234567');
    await user.click(screen.getByRole('button', { name: /save new password/i }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const describedBy = input.getAttribute('aria-describedby') ?? '';
    expect(describedBy).toContain('new-password-error');
    expect(document.getElementById('new-password-error')).toHaveTextContent(/at least 8/i);

    // 129 chars not truncated by DOM and rejected client side
    fireEvent.change(input, { target: { value: 'a'.repeat(129) } });
    expect((input as HTMLInputElement).value).toHaveLength(129);
    await user.click(screen.getByRole('button', { name: /save new password/i }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('new-password-error')).toHaveTextContent(/at most 128/i);

    // Valid length hits server: first 400 VALIDATION_ERROR focuses input, then 429 focuses alert
    fireEvent.change(input, { target: { value: 'valid-password-123' } });
    await user.click(screen.getByRole('button', { name: /save new password/i }));
    await waitFor(() => {
      expect(document.getElementById('new-password-error')).toHaveTextContent(
        'Password must be at most 128 characters',
      );
    });
    expect(input).toHaveFocus();

    await user.click(screen.getByRole('button', { name: /save new password/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Too many attempts. Try again later.');
    expect(alert.parentElement).toHaveFocus();
    expect(getAuth()).not.toBeNull();
  });
});
