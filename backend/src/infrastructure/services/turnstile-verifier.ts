import { z } from 'zod';
import { CONTACT_TURNSTILE_ACTION } from '../../application/services/contact-job.js';
import type {
  HumanChallengeResult,
  HumanChallengeVerifier,
} from '../../application/services/contact-service.js';
import { CLOUDFLARE_TEST_SECRET_KEY } from '../config.js';

export const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export const TURNSTILE_VERIFY_TIMEOUT_MS = 3_000;

const turnstileSiteverifyResponseSchema = z.object({
  success: z.boolean(),
  action: z.string().optional(),
  hostname: z.string().optional(),
  'error-codes': z.array(z.string()).optional(),
});

export interface TurnstileVerifierOptions {
  secretKey: string;
  expectedHostname: string | null;
  enforceHostname: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Verifies a Cloudflare Turnstile response token against `siteverify`
 * fail-closed (spec 0015 AC-15):
 * - network error, timeout (> 3s), non-2xx status, or invalid JSON -> `unavailable` (`503`)
 * - `success: false` -> `failed` (`403`)
 * - when using a real secret (not Cloudflare's dummy test secret):
 *   - `action` must equal `'contact'`
 *   - in production, `hostname` must match `new URL(APP_ORIGIN).hostname`
 */
export class CloudflareTurnstileVerifier implements HumanChallengeVerifier {
  private readonly secretKey: string;
  private readonly expectedHostname: string | null;
  private readonly enforceHostname: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: TurnstileVerifierOptions) {
    this.secretKey = options.secretKey.trim();
    this.expectedHostname = options.expectedHostname?.toLowerCase() ?? null;
    this.enforceHostname = options.enforceHostname;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? TURNSTILE_VERIFY_TIMEOUT_MS;
  }

  async verify(params: { token: string; remoteIp: string | null }): Promise<HumanChallengeResult> {
    if (!this.secretKey) {
      return { status: 'unavailable' };
    }

    const body = new URLSearchParams({
      secret: this.secretKey,
      response: params.token,
    });
    if (params.remoteIp) {
      body.set('remoteip', params.remoteIp);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(TURNSTILE_SITEVERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      return { status: 'unavailable' };
    }

    if (!response.ok) {
      return { status: 'unavailable' };
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      return { status: 'unavailable' };
    }

    const parsed = turnstileSiteverifyResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      return { status: 'unavailable' };
    }

    if (!parsed.data.success) {
      return { status: 'failed' };
    }

    const isTestSecret = this.secretKey === CLOUDFLARE_TEST_SECRET_KEY;
    if (!isTestSecret) {
      if (parsed.data.action !== CONTACT_TURNSTILE_ACTION) {
        return { status: 'failed' };
      }

      if (this.enforceHostname) {
        const receivedHostname = parsed.data.hostname?.trim().toLowerCase() ?? '';
        if (!this.expectedHostname || receivedHostname !== this.expectedHostname) {
          return { status: 'failed' };
        }
      }
    }

    return { status: 'passed' };
  }
}

export function extractHostname(origin: string): string | null {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}
