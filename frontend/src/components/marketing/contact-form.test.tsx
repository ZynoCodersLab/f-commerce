import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContactErrorCode } from '@f-commerce/contracts';
import { ContactForm } from './contact-form';

let scriptOnReady: (() => void) | undefined;
let scriptOnError: (() => void) | undefined;

vi.mock('next/script', () => ({
  default: ({ onReady, onError }: { onReady?: () => void; onError?: () => void }) => {
    scriptOnReady = onReady;
    scriptOnError = onError;
    return null;
  },
}));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ContactForm', () => {
  let renderCallbacks: {
    callback?: (token: string) => void;
    'expired-callback'?: () => void;
    'timeout-callback'?: () => void;
    'error-callback'?: () => void;
  };
  let removeMock: ReturnType<typeof vi.fn<(widgetId?: string) => void>>;
  let resetMock: ReturnType<typeof vi.fn<(widgetId?: string) => void>>;

  beforeEach(() => {
    scriptOnReady = undefined;
    scriptOnError = undefined;
    renderCallbacks = {};
    removeMock = vi.fn<(widgetId?: string) => void>();
    resetMock = vi.fn<(widgetId?: string) => void>();

    window.turnstile = {
      render: vi.fn((_el, options) => {
        renderCallbacks = options;
        return 'widget-1';
      }),
      reset: resetMock,
      remove: removeMock,
    };
  });

  afterEach(() => {
    delete window.turnstile;
    vi.unstubAllGlobals();
  });

  it('keeps submit disabled until Turnstile issues a token, disables on expiry, and cleans up on unmount (AC-13, AC-17)', () => {
    const { unmount } = render(<ContactForm siteKey="1x00000000000000000000AA" />);
    const submit = screen.getByRole('button', { name: /send message/i });
    expect(submit).toBeDisabled();

    act(() => {
      renderCallbacks.callback?.('tok-ready');
    });
    expect(submit).toBeEnabled();

    act(() => {
      renderCallbacks['expired-callback']?.();
    });
    expect(submit).toBeDisabled();

    unmount();
    expect(removeMock).toHaveBeenCalledWith('widget-1');
  });

  it('validates with ContactRequestSchema, focuses first invalid field, and submits 202 with focused confirmation (AC-13, AC-14)', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(202, { status: 'accepted' }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ContactForm siteKey="1x00000000000000000000AA" />);
    act(() => {
      renderCallbacks.callback?.('tok-1');
    });

    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(screen.getByLabelText(/^name$/i)).toHaveFocus();
    expect(screen.getByText(/select a topic/i, { selector: 'p' })).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/^name$/i), 'Amina Rahman');
    await user.type(screen.getByLabelText(/^email$/i), 'amina@example.com');
    await user.selectOptions(screen.getByLabelText(/^topic$/i), 'SALES');
    await user.type(
      screen.getByLabelText(/^message$/i),
      'We want to move our Facebook shop orders from spreadsheets.',
    );

    await user.click(screen.getByRole('button', { name: /send message/i }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(
      'Thanks, we got your message. We usually reply within 1 to 2 business days.',
    );
    expect(status).toHaveFocus();
  });

  it('shows 403, 429, and 503 alerts while preserving typed values and resetting Turnstile on 403 (AC-17)', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(403, { error: ContactErrorCode.CONTACT_CHALLENGE_FAILED, message: 'bad' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(429, { error: ContactErrorCode.CONTACT_RATE_LIMITED, message: 'slow down' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(503, { error: ContactErrorCode.CONTACT_UNAVAILABLE, message: 'down' }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ContactForm siteKey="1x00000000000000000000AA" />);
    act(() => {
      renderCallbacks.callback?.('tok-1');
    });

    await user.type(screen.getByLabelText(/^name$/i), 'Sadia');
    await user.type(screen.getByLabelText(/^email$/i), 'sadia@example.com');
    await user.selectOptions(screen.getByLabelText(/^topic$/i), 'SUPPORT');
    await user.type(screen.getByLabelText(/^message$/i), 'Checking how multi-currency works.');

    await user.click(screen.getByRole('button', { name: /send message/i }));
    const alert403 = await screen.findByRole('alert');
    expect(alert403).toHaveTextContent('We could not verify you are human. Please try again.');
    expect(alert403).toHaveFocus();
    expect(resetMock).toHaveBeenCalledWith('widget-1');
    expect(screen.getByLabelText(/^name$/i)).toHaveValue('Sadia');

    // Re-issue token after 403 reset -> trigger 429.
    act(() => {
      renderCallbacks.callback?.('tok-2');
    });
    await user.click(screen.getByRole('button', { name: /send message/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Too many messages. Please try again later or email us directly.',
      );
    });

    // Trigger 503 -> fallback links shown.
    await user.click(screen.getByRole('button', { name: /send message/i }));
    await waitFor(() => {
      const alert503 = screen.getByRole('alert');
      expect(alert503).toHaveTextContent('We could not send your message right now.');
      expect(alert503.querySelector('a[href^="mailto:"]')).not.toBeNull();
      expect(alert503.querySelector('a[href^="https://wa.me/"]')).not.toBeNull();
    });
  });

  it('shows a load failure alert with email and WhatsApp fallbacks when Turnstile fails to load (AC-13)', () => {
    delete window.turnstile;
    render(<ContactForm siteKey="1x00000000000000000000AA" />);
    expect(scriptOnReady).toBeDefined();

    act(() => {
      scriptOnError?.();
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/verification check could not load/i);
    expect(alert.querySelector('a[href^="mailto:"]')).not.toBeNull();
    expect(alert.querySelector('a[href^="https://wa.me/"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: /send message/i })).toBeDisabled();
  });

  it('shows unavailable alert on offline network failure, preserves values, focuses alert, and maps server field errors (AC-13, AC-17)', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: ContactErrorCode.VALIDATION_ERROR,
          message: 'Enter a valid email address',
          fields: { email: 'Enter a valid email address' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: ContactErrorCode.VALIDATION_ERROR,
          message: 'Malformed body',
          fields: {},
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ContactForm siteKey="1x00000000000000000000AA" />);
    act(() => {
      renderCallbacks.callback?.('tok-net');
    });

    await user.type(screen.getByLabelText(/^name$/i), 'Nadia Karim');
    await user.type(screen.getByLabelText(/^email$/i), 'nadia@example.com');
    await user.selectOptions(screen.getByLabelText(/^topic$/i), 'SALES');
    await user.type(
      screen.getByLabelText(/^message$/i),
      'Checking offline fallback handling on contact submit.',
    );

    await user.click(screen.getByRole('button', { name: /send message/i }));
    const offlineAlert = await screen.findByRole('alert');
    expect(offlineAlert).toHaveTextContent('We could not send your message right now.');
    expect(offlineAlert).toHaveFocus();
    expect(offlineAlert.querySelector('a[href^="mailto:"]')).not.toBeNull();
    expect(offlineAlert.querySelector('a[href^="https://wa.me/"]')).not.toBeNull();
    expect(screen.getByLabelText(/^name$/i)).toHaveValue('Nadia Karim');

    // Editing a field clears a non-widget banner alert.
    await user.type(screen.getByLabelText(/^name$/i), '!');
    expect(screen.queryByRole('alert')).toBeNull();

    // Server 400 validation_error focuses the invalid server field without needing a banner.
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText('Enter a valid email address')).toBeVisible();
    expect(screen.getByLabelText(/^email$/i)).toHaveFocus();

    // Server 400 with empty fields object falls back to unavailable banner alert.
    await user.click(screen.getByRole('button', { name: /send message/i }));
    const fallbackAlert = await screen.findByRole('alert');
    expect(fallbackAlert).toHaveTextContent('We could not send your message right now.');
  });

  it('focuses email, phone, topic, or message in order on client error, guards in-flight double submit, and exposes off-screen honeypot (AC-13, AC-14)', async () => {
    const user = userEvent.setup();
    let resolveSubmit!: (value: Response) => void;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<ContactForm siteKey="1x00000000000000000000AA" />);
    const honeypot = document.querySelector('input[name="website"]') as HTMLInputElement;
    expect(honeypot).toHaveAttribute('tabIndex', '-1');
    expect(honeypot).toHaveAttribute('autoComplete', 'off');
    expect(honeypot).toHaveAttribute('aria-hidden', 'true');

    act(() => {
      renderCallbacks.callback?.('tok-order');
    });

    await user.type(screen.getByLabelText(/^name$/i), 'Nadia');
    await user.type(screen.getByLabelText(/^email$/i), 'bad-email');
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveFocus();

    await user.clear(screen.getByLabelText(/^email$/i));
    await user.type(screen.getByLabelText(/^email$/i), 'nadia@example.com');
    await user.type(screen.getByLabelText(/phone or whatsapp/i), 'invalid@phone!');
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(screen.getByLabelText(/phone or whatsapp/i)).toHaveFocus();

    await user.clear(screen.getByLabelText(/phone or whatsapp/i));
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(screen.getByLabelText(/^topic$/i)).toHaveFocus();

    await user.selectOptions(screen.getByLabelText(/^topic$/i), 'OTHER');
    await user.type(screen.getByLabelText(/^message$/i), 'short');
    await user.click(screen.getByRole('button', { name: /send message/i }));
    expect(screen.getByLabelText(/^message$/i)).toHaveFocus();

    await user.type(screen.getByLabelText(/^message$/i), ' enough characters now');
    await user.click(screen.getByRole('button', { name: /send message/i }));

    const sendingBtn = screen.getByRole('button', { name: /sending/i });
    expect(sendingBtn).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSubmit(jsonResponse(202, { status: 'accepted' }));
    });
    expect(await screen.findByRole('status')).toBeVisible();
  });

  it('handles async Script onReady, timeout-callback, error-callback, throwing Turnstile calls, and rate-limited banner retention (AC-13, AC-17)', async () => {
    const user = userEvent.setup();
    delete window.turnstile;

    const { unmount } = render(<ContactForm siteKey="1x00000000000000000000AA" />);
    const submit = screen.getByRole('button', { name: /send message/i });
    expect(submit).toBeDisabled();

    // Turnstile script loads asynchronously after mount via Script onReady.
    window.turnstile = {
      render: vi.fn((_el, options) => {
        renderCallbacks = options;
        return 'widget-async';
      }),
      reset: () => {
        throw new Error('reset failed');
      },
      remove: () => {
        throw new Error('remove failed');
      },
    };
    act(() => {
      scriptOnReady?.();
    });
    act(() => {
      renderCallbacks.callback?.('tok-async');
    });
    expect(submit).toBeEnabled();

    // timeout-callback acts like expiry and disables submit again.
    act(() => {
      renderCallbacks['timeout-callback']?.();
    });
    expect(submit).toBeDisabled();

    // 429 rate-limited banner stays visible even if Turnstile issues a new token.
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(429, { error: ContactErrorCode.CONTACT_RATE_LIMITED, message: 'Too many' }),
        ),
    );
    act(() => {
      renderCallbacks.callback?.('tok-rl');
    });
    await user.type(screen.getByLabelText(/^name$/i), 'Nadia');
    await user.type(screen.getByLabelText(/^email$/i), 'nadia@example.com');
    await user.selectOptions(screen.getByLabelText(/^topic$/i), 'SALES');
    await user.type(screen.getByLabelText(/^message$/i), 'Testing rate limit banner retention.');
    await user.click(submit);
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent(
      'Too many messages. Please try again later or email us directly.',
    );

    act(() => {
      renderCallbacks.callback?.('tok-rl-2');
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Too many messages.');

    // Widget error-callback triggers widget_failed alert and keeps it across field edits.
    act(() => {
      renderCallbacks['error-callback']?.();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/verification check could not load/i);
    await user.type(screen.getByLabelText(/^name$/i), 'X');
    expect(screen.getByRole('alert')).toHaveTextContent(/verification check could not load/i);

    // Unmount swallows errors thrown by window.turnstile.remove().
    expect(() => unmount()).not.toThrow();

    // render() throwing triggers widget_failed alert cleanly.
    window.turnstile = {
      render: vi.fn(() => {
        throw new Error('render boom');
      }),
      reset: vi.fn(),
      remove: vi.fn(),
    };
    render(<ContactForm siteKey="1x00000000000000000000AA" />);
    expect(screen.getByRole('alert')).toHaveTextContent(/verification check could not load/i);
  });
});
