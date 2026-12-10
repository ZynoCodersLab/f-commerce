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
});
