import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeBoundary } from '@/components/theme/theme';
import { setAuth } from '@/lib/auth-client';

const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/forgot-password',
  useRouter: () => ({ replace: replaceMock }),
}));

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
});
