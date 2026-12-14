import { describe, expect, it } from 'vitest';

import { getRedisTlsOptions, normalizeRedisUrl } from './redis-options.js';

describe('normalizeRedisUrl', () => {
  it('normalizes valkeys URLs to rediss for ioredis', () => {
    expect(normalizeRedisUrl('valkeys://default:secret@valkey-orders.aivencloud.com:21480')).toBe(
      'rediss://default:secret@valkey-orders.aivencloud.com:21480',
    );
    expect(normalizeRedisUrl('VALKEYS://default:secret@valkey-orders.aivencloud.com:21480')).toBe(
      'rediss://default:secret@valkey-orders.aivencloud.com:21480',
    );
  });

  it('normalizes plain valkey URLs to redis for ioredis', () => {
    expect(normalizeRedisUrl('valkey://:fcommerce@localhost:6379')).toBe(
      'redis://:fcommerce@localhost:6379',
    );
  });

  it('keeps redis and rediss URLs unchanged', () => {
    expect(normalizeRedisUrl('rediss://default:secret@redis.example.com:6379')).toBe(
      'rediss://default:secret@redis.example.com:6379',
    );
    expect(normalizeRedisUrl('redis://:fcommerce@localhost:6379')).toBe(
      'redis://:fcommerce@localhost:6379',
    );
  });

  it('rejects an invalid URL without including its contents in the error', () => {
    expect(() => normalizeRedisUrl('not a URL containing a password')).toThrowError(
      'Redis URL must be a valid absolute URL.',
    );
  });
});

describe('getRedisTlsOptions', () => {
  it('derives the SNI hostname from rediss and valkeys URLs', () => {
    expect(
      getRedisTlsOptions('valkeys://default:secret@valkey-orders.aivencloud.com:21480'),
    ).toEqual({
      servername: 'valkey-orders.aivencloud.com',
    });
    expect(getRedisTlsOptions('rediss://default:secret@redis.example.com:6379')).toEqual({
      servername: 'redis.example.com',
    });
  });

  it('leaves plain local Redis and Valkey connections without TLS options', () => {
    expect(getRedisTlsOptions('redis://:fcommerce@localhost:6379')).toBeUndefined();
    expect(getRedisTlsOptions('valkey://:fcommerce@localhost:6379')).toBeUndefined();
  });

  it('enables TLS without using an IP address as an SNI hostname', () => {
    expect(getRedisTlsOptions('rediss://127.0.0.1:6379')).toEqual({});
    expect(getRedisTlsOptions('valkeys://[::1]:6379')).toEqual({});
  });

  it('rejects an invalid URL without including its contents in the error', () => {
    expect(() => getRedisTlsOptions('not a URL containing a password')).toThrowError(
      'Redis URL must be a valid absolute URL.',
    );
  });
});
