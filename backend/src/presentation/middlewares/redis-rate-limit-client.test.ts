import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('ioredis', () => ({
  // Vitest constructs this mock with `new`, so it must be a regular function.
  Redis: vi.fn(function Redis() {
    return {};
  }),
}));

vi.mock('../../infrastructure/config.js', () => ({
  config: { REDIS_URL: 'redis://localhost:6379' },
}));

import { Redis } from 'ioredis';
import { createRateLimitRedisClient } from './redis-rate-limit-store.js';

describe('createRateLimitRedisClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes valkeys URLs and passes TLS SNI options to the shared rate limit client', () => {
    const url = 'valkeys://default:secret@valkey-orders.aivencloud.com:21480';

    createRateLimitRedisClient(url);

    expect(Redis).toHaveBeenCalledWith(
      'rediss://default:secret@valkey-orders.aivencloud.com:21480',
      expect.objectContaining({
        tls: { servername: 'valkey-orders.aivencloud.com' },
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      }),
    );
  });

  it('preserves plain Redis behavior for local development', () => {
    const url = 'redis://localhost:6379';

    createRateLimitRedisClient(url);

    expect(Redis).toHaveBeenCalledWith(url, expect.objectContaining({ tls: undefined }));
  });
});
