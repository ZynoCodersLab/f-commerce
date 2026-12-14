export const DEFAULT_SITE_ORIGIN = 'http://localhost:3000';

/** Cloudflare Turnstile always-pass testing site key for non-production use. */
export const CLOUDFLARE_TEST_SITE_KEY = '1x00000000000000000000AA';

/**
 * Validates that a site origin is an absolute http or https URL and strips
 * trailing slashes so canonical URLs and sitemap paths never double slashes.
 */
export function parseSiteOrigin(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`SITE_ORIGIN must be an absolute URL. Received: "${value}"`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`SITE_ORIGIN must use http or https. Received: "${value}"`);
  }

  return trimmed.replace(/\/+$/, '');
}

/**
 * Reads and validates SITE_ORIGIN from the environment. Fails loudly in
 * production builds when missing or invalid; falls back to localhost outside
 * production.
 */
export function getSiteOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SITE_ORIGIN?.trim();

  if (!configured) {
    if (env.NODE_ENV === 'production') {
      throw new Error('SITE_ORIGIN must be set to the public site origin for a production build.');
    }
    return DEFAULT_SITE_ORIGIN;
  }

  return parseSiteOrigin(configured);
}

/**
 * Reads TURNSTILE_SITE_KEY from the environment. Fails loudly in production
 * builds when missing; falls back to Cloudflare's always-pass test site key
 * outside production.
 */
export function getTurnstileSiteKey(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.TURNSTILE_SITE_KEY?.trim();

  if (!configured) {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'TURNSTILE_SITE_KEY must be set to the Cloudflare Turnstile site key for a production build.',
      );
    }
    return CLOUDFLARE_TEST_SITE_KEY;
  }

  return configured;
}

/**
 * Validates that MEDIA_ORIGIN is an absolute http or https URL without
 * embedded credentials and returns its bare origin for Content-Security-Policy
 * `img-src`.
 */
export function parseMediaOrigin(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`MEDIA_ORIGIN must be an absolute URL. Received: "${value}"`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`MEDIA_ORIGIN must use http or https. Received: "${value}"`);
  }

  if (url.username || url.password) {
    throw new Error('MEDIA_ORIGIN must not include embedded credentials.');
  }

  return url.origin;
}

/**
 * Reads and validates MEDIA_ORIGIN from the environment. Fails loudly in
 * production builds when missing, non-HTTPS, or invalid; returns null outside
 * production when unset so local development without remote uploads still runs.
 */
export function getMediaOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = env.MEDIA_ORIGIN?.trim();

  if (!configured) {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'MEDIA_ORIGIN must be set to the public media origin for a production build.',
      );
    }
    return null;
  }

  const origin = parseMediaOrigin(configured);
  if (env.NODE_ENV === 'production' && !origin.startsWith('https://')) {
    throw new Error(`MEDIA_ORIGIN must use https in production. Received: "${configured}"`);
  }

  return origin;
}
