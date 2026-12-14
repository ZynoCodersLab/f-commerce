import { isIP } from 'node:net';
import type { RedisOptions } from 'ioredis';

const TLS_PROTOCOLS = new Set(['rediss:', 'valkeys:']);

function parseRedisUrl(redisUrl: string): URL {
  try {
    return new URL(redisUrl);
  } catch {
    throw new Error('Redis URL must be a valid absolute URL.');
  }
}

/**
 * Normalize Valkey URL schemes (`valkey://`, `valkeys://`) to the Redis
 * equivalents (`redis://`, `rediss://`) expected by `ioredis`, without
 * exposing credentials on invalid input.
 */
export function normalizeRedisUrl(redisUrl: string): string {
  const url = parseRedisUrl(redisUrl);
  const trimmed = redisUrl.trim();

  if (url.protocol === 'valkeys:') {
    return trimmed.replace(/^valkeys:/i, 'rediss:');
  }
  if (url.protocol === 'valkey:') {
    return trimmed.replace(/^valkey:/i, 'redis:');
  }
  return trimmed;
}

/**
 * Return TLS options for a Redis or Valkey URL without exposing its credentials.
 *
 * Managed proxies can route TLS connections by SNI hostname. Node does not
 * infer that hostname from a `rediss://` or `valkeys://` URL, so ioredis needs
 * it explicitly. Plain `redis://` and `valkey://` connections keep non-TLS
 * behavior.
 */
export function getRedisTlsOptions(redisUrl: string): RedisOptions['tls'] {
  const url = parseRedisUrl(redisUrl);

  if (!TLS_PROTOCOLS.has(url.protocol)) return undefined;

  const hostname =
    url.hostname.startsWith('[') && url.hostname.endsWith(']')
      ? url.hostname.slice(1, -1)
      : url.hostname;

  // SNI carries a DNS name, not an IP address. The TLS protocol still enables
  // TLS when the options object has no servername.
  return isIP(hostname) === 0 ? { servername: hostname } : {};
}
