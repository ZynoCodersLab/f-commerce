import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContactErrorCode, type ContactRequest } from '@f-commerce/contracts';
import { submitContactForm } from './contact-client';

const SAMPLE_REQUEST: ContactRequest = {
  name: 'Nadia Karim',
  email: 'nadia@example.com',
  phone: '+8801711000000',
  topic: 'SALES',
  message: 'We want to manage Facebook and WhatsApp orders in one desk.',
  turnstileToken: 'cf-token-ok',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('submitContactForm', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts to relative /api/contact with no Authorization header and handles 202 (AC-14, AC-21)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(202, { status: 'accepted' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitContactForm(SAMPLE_REQUEST);

    expect(result).toEqual({ status: 'accepted' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/contact');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBeUndefined();
  });

  it('maps 400, 403, 429, 503, unexpected payloads, and network errors cleanly (AC-17)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(400, {
          error: ContactErrorCode.VALIDATION_ERROR,
          message: 'Enter your name',
          fields: { name: 'Enter your name' },
        }),
      ),
    );
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({
      status: 'validation_error',
      message: 'Enter your name',
      fields: { name: 'Enter your name' },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(403, {
          error: ContactErrorCode.CONTACT_CHALLENGE_FAILED,
          message: 'Failed',
        }),
      ),
    );
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'challenge_failed' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(429, {
          error: ContactErrorCode.CONTACT_RATE_LIMITED,
          message: 'Too many',
        }),
      ),
    );
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'rate_limited' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json', { status: 503 })));
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'unavailable' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(202, { wrong: true })));
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'unavailable' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'unavailable' });
  });

  it('forwards optional fields, treats mismatched error codes or 500 JSON as unavailable, and aborts past 15s timeout (AC-14, AC-17)', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(400, { error: ContactErrorCode.CONTACT_UNAVAILABLE, message: 'wrong code' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(403, { error: ContactErrorCode.VALIDATION_ERROR, message: 'wrong code' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(429, { error: ContactErrorCode.VALIDATION_ERROR, message: 'wrong code' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(500, { error: ContactErrorCode.CONTACT_UNAVAILABLE, message: 'server error' }),
      );
    vi.stubGlobal('fetch', fetchSpy);

    const payloadWithHoneypot: ContactRequest = {
      ...SAMPLE_REQUEST,
      website: 'https://bot.example',
    };
    expect(await submitContactForm(payloadWithHoneypot)).toEqual({ status: 'unavailable' });
    expect(JSON.parse(String((fetchSpy.mock.calls[0]?.[1] as RequestInit).body))).toEqual(
      payloadWithHoneypot,
    );
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'unavailable' });
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'unavailable' });
    expect(await submitContactForm(SAMPLE_REQUEST)).toEqual({ status: 'unavailable' });

    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: string, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener(
                'abort',
                () => reject(new DOMException('Aborted', 'AbortError')),
                { once: true },
              );
            }),
        ),
      );
      const pending = submitContactForm(SAMPLE_REQUEST);
      await vi.advanceTimersByTimeAsync(15_001);
      await expect(pending).resolves.toEqual({ status: 'unavailable' });
    } finally {
      vi.useRealTimers();
    }
  });
});
