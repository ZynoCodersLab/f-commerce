import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ on: vi.fn() }));

vi.mock('ioredis', () => ({
  // Vitest constructs this mock with `new`, so it must be a regular function.
  Redis: vi.fn(function Redis() {
    return { on: mocks.on };
  }),
}));

vi.mock('../config.js', () => ({
  config: { REDIS_URL: 'valkeys://default:secret@valkey-orders.aivencloud.com:21480' },
}));

import { Redis } from 'ioredis';
import { createRedisConnection } from './redis-connection.js';

describe('createRedisConnection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes valkeys URLs and passes TLS SNI options to every BullMQ connection', () => {
    createRedisConnection('worker');

    expect(Redis).toHaveBeenCalledWith(
      'rediss://default:secret@valkey-orders.aivencloud.com:21480',
      expect.objectContaining({
        tls: { servername: 'valkey-orders.aivencloud.com' },
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      }),
    );
    expect(mocks.on).toHaveBeenCalledWith('error', expect.any(Function));
  });
});
