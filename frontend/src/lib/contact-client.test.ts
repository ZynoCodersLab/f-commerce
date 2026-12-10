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
});
