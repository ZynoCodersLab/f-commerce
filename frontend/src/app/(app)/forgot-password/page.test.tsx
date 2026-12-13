import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { setAuth } from '@/lib/auth-client';

const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/forgot-password',
  useRouter: () => ({ replace: replaceMock }),
}));

import { metadata } from './layout';
import ForgotPasswordPage from './page';

function jsonResponse(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('stays accessible to signed-in users and does not send Authorization header', async () => {
    setAuth({ accessToken: 'stale-jwt', businessId: 'biz-1' });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(202, { message: 'If an account exists for this email, we sent a link.' }),
      );

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    expect(replaceMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'Owner@Example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /check your email/i })).toBeVisible();
    });

    expect(screen.getByText('Owner@Example.com')).toBeVisible();
    expect(screen.getByText(/the link works for 1 hour/i)).toBeVisible();
    const init = fetchSpy.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string> | undefined;
    expect(headers?.Authorization).toBeUndefined();
    expect(headers?.['x-business-id']).toBeUndefined();
  });

  it('unlocks Send again after 60s and surfaces 429/503 errors inside Check your email state (AC-13)', async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(202, { message: 'If an account exists for this email, we sent a link.' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(429, {
          error: 'RATE_LIMITED',
          message: 'Too many attempts. Try again later.',
        }),
      );

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'owner@example.com' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
      await Promise.resolve();
    });

    const resendBtn = screen.getByRole('button', { name: /send again in 60s/i });
    expect(resendBtn).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(60_250);
    });

    const unlocked = screen.getByRole('button', { name: /^send again$/i });
    expect(unlocked).toBeEnabled();

    await act(async () => {
      fireEvent.click(unlocked);
      await Promise.resolve();
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts. Try again later.');
  });

  it('shows the 503 message when the queue cannot accept the request (AC-12)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse(503, {
        error: 'PASSWORD_RESET_UNAVAILABLE',
        message: 'We could not send the email right now. Try again in a minute.',
      }),
    );

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'owner@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'We could not send the email right now. Try again in a minute.',
      );
    });
  });

  // Covers AC-15: page metadata sets per page title and noindex/nofollow robots tag.
  it('exports noindex metadata and expected title (AC-15)', () => {
    expect(metadata.title).toBe('Reset your password · F Commerce');
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  // Covers AC-1, AC-17: inline email validation, aria-describedby, aria-invalid, focus, and clear on edit.
  it('validates invalid email inline, links aria-describedby, focuses Email, and clears error on edit (AC-1, AC-17)', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    const emailInput = screen.getByLabelText(/^email$/i);
    await user.type(emailInput, 'not-an-email');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveFocus();
    const describedBy = emailInput.getAttribute('aria-describedby') ?? '';
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy)).toHaveTextContent(/valid email/i);

    await user.type(emailInput, '@example.com');
    expect(emailInput).not.toHaveAttribute('aria-invalid');
  });

  // Covers AC-1, AC-13, AC-17: padded mixed case email posts lowercased, displays trimmed casing,
  // focuses Check your email heading, and links Back to sign in.
  it('normalises request email, preserves trimmed display email, focuses heading, and links to /login (AC-1, AC-13, AC-17)', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(202, { message: 'If an account exists for this email, we sent a link.' }),
      );

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByLabelText(/^email$/i), '  Owner@Example.COM  ');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    const sentHeading = await screen.findByRole('heading', { name: /check your email/i });
    expect(sentHeading).toHaveFocus();
    expect(screen.getByText('Owner@Example.COM')).toBeVisible();
    expect(screen.getByRole('link', { name: /back to sign in/i })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      email: 'owner@example.com',
    });
  });

  // Covers AC-11, AC-17: 429 on initial submit shows role="alert" and moves focus to alert box;
  // 400 VALIDATION_ERROR binds inline field error and focuses Email.
  it('focuses role="alert" on 429 and Email input on server VALIDATION_ERROR (AC-11, AC-17)', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(429, {
          error: 'RATE_LIMITED',
          message: 'Too many attempts. Try again later.',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: 'VALIDATION_ERROR',
          message: 'Invalid email',
          fields: { email: 'Enter a valid email address' },
        }),
      );

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByLabelText(/^email$/i), 'owner@example.com');
    await user.click(screen.getByRole('button', { name: /send reset link/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Too many attempts. Try again later.');
    expect(alert.parentElement).toHaveFocus();

    await user.click(screen.getByRole('button', { name: /send reset link/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/^email$/i)).toHaveFocus();
    });
    expect(screen.getByLabelText(/^email$/i)).toHaveAttribute('aria-invalid', 'true');
  });

  // Covers AC-12, AC-13, AC-17: successful resend restarts cooldown with role="status" notice;
  // 503 on resend shows role="alert" and moves focus.
  it('restarts cooldown with status notice on resend success and focuses resend alert on 503 (AC-12, AC-13, AC-17)', async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(202, { message: 'If an account exists for this email, we sent a link.' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(202, { message: 'If an account exists for this email, we sent a link.' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(503, {
          error: 'PASSWORD_RESET_UNAVAILABLE',
          message: 'We could not send the email right now. Try again in a minute.',
        }),
      );

    render(
      <ThemeBoundary>
        <ForgotPasswordPage />
      </ThemeBoundary>,
    );

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'owner@example.com' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(60_250);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^send again$/i }));
      await Promise.resolve();
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'If an account exists for this email, we sent another link.',
    );
    expect(screen.getByRole('button', { name: /send again in 60s/i })).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(60_250);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^send again$/i }));
      await Promise.resolve();
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'We could not send the email right now. Try again in a minute.',
    );
    expect(alert.parentElement).toHaveFocus();
  });
});
