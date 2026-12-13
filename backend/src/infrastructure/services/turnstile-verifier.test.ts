import { describe, expect, it, vi } from 'vitest';
import { CLOUDFLARE_TEST_SECRET_KEY } from '../config.js';
import {
  CloudflareTurnstileVerifier,
  TURNSTILE_SITEVERIFY_URL,
  extractHostname,
} from './turnstile-verifier.js';

function jsonReply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('CloudflareTurnstileVerifier', () => {
  it('posts secret, token, and remoteip and accepts a valid real-secret response (AC-15)', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonReply({
        success: true,
        action: 'contact',
        hostname: 'orderdesk.example.com',
      }),
    );

    const verifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: extractHostname('https://orderdesk.example.com:443'),
      enforceHostname: true,
      fetchImpl: fetchMock,
    });

    const result = await verifier.verify({ token: 'tok-ok', remoteIp: '203.0.113.9' });
    expect(result).toEqual({ status: 'passed' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(TURNSTILE_SITEVERIFY_URL);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const sent = new URLSearchParams(String(init?.body));
    expect(sent.get('secret')).toBe('0x4AAAAAA_live_secret');
    expect(sent.get('response')).toBe('tok-ok');
    expect(sent.get('remoteip')).toBe('203.0.113.9');
  });

  it('rejects wrong action or wrong production hostname when using a real secret (AC-15)', async () => {
    const wrongAction = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonReply({ success: true, action: 'other', hostname: 'orderdesk.example.com' }),
        ),
    });
    expect(await wrongAction.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'failed',
    });

    const wrongHost = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonReply({ success: true, action: 'contact', hostname: 'evil.example.com' }),
        ),
    });
    expect(await wrongHost.verify({ token: 'tok', remoteIp: null })).toEqual({ status: 'failed' });
  });

  it('skips action and hostname checks when using Cloudflare dummy test secret (AC-15)', async () => {
    const verifier = new CloudflareTurnstileVerifier({
      secretKey: CLOUDFLARE_TEST_SECRET_KEY,
      expectedHostname: 'localhost',
      enforceHostname: false,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonReply({ success: true, action: '', hostname: 'example.com' })),
    });

    expect(await verifier.verify({ token: 'dummy-tok', remoteIp: '127.0.0.1' })).toEqual({
      status: 'passed',
    });
  });

  it('returns failed on success: false and unavailable on network, HTTP, or parse errors (AC-15)', async () => {
    const failedVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(jsonReply({ success: false })),
    });
    expect(await failedVerifier.verify({ token: 'bad', remoteIp: null })).toEqual({
      status: 'failed',
    });

    const httpErrorVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('bad gateway', { status: 502 })),
    });
    expect(await httpErrorVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'unavailable',
    });

    const invalidJsonVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response('not json', { status: 200 })),
    });
    expect(await invalidJsonVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'unavailable',
    });

    const malformedBodyVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(jsonReply({ ok: true })),
    });
    expect(await malformedBodyVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'unavailable',
    });

    const networkErrorVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error('timeout')),
    });
    expect(await networkErrorVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'unavailable',
    });
  });

  it('returns unavailable without calling fetch when secretKey is blank and fails closed on timeout (AC-15)', async () => {
    const unusedFetch = vi.fn<typeof fetch>();
    const emptySecretVerifier = new CloudflareTurnstileVerifier({
      secretKey: '   ',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: unusedFetch,
    });
    expect(await emptySecretVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'unavailable',
    });
    expect(unusedFetch).not.toHaveBeenCalled();

    const hangingFetch = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () =>
              reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
            { once: true },
          );
        }),
    );
    const timeoutVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: hangingFetch,
      timeoutMs: 10,
    });
    expect(await timeoutVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'unavailable',
    });
  });

  it('omits remoteip when null, respects enforceHostname and case-insensitive hostnames, and rejects missing action/hostname (AC-15)', async () => {
    const devFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonReply({
        success: true,
        action: 'contact',
        hostname: 'ANY.HOSTNAME.TEST',
      }),
    );
    const devVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: false,
      fetchImpl: devFetch,
    });
    expect(await devVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'passed',
    });
    const devBody = new URLSearchParams(String(devFetch.mock.calls[0][1]?.body));
    expect(devBody.has('remoteip')).toBe(false);

    const caseMatchVerifier = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonReply({ success: true, action: 'contact', hostname: 'ORDERDESK.EXAMPLE.COM' }),
        ),
    });
    expect(await caseMatchVerifier.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'passed',
    });

    const missingAction = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonReply({ success: true, hostname: 'orderdesk.example.com' })),
    });
    expect(await missingAction.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'failed',
    });

    const missingHostname = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: 'orderdesk.example.com',
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonReply({ success: true, action: 'contact' })),
    });
    expect(await missingHostname.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'failed',
    });

    const nullExpectedHost = new CloudflareTurnstileVerifier({
      secretKey: '0x4AAAAAA_live_secret',
      expectedHostname: null,
      enforceHostname: true,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonReply({ success: true, action: 'contact', hostname: 'orderdesk.example.com' }),
        ),
    });
    expect(await nullExpectedHost.verify({ token: 'tok', remoteIp: null })).toEqual({
      status: 'failed',
    });

    expect(extractHostname('not-a-url')).toBeNull();
    expect(extractHostname('HTTPS://ORDERDESK.EXAMPLE.COM/contact')).toBe('orderdesk.example.com');
  });
});
