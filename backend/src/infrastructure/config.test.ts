import { describe, it, expect } from 'vitest';
import {
  CLOUDFLARE_TEST_SECRET_KEY,
  envSchema,
  productionAppOriginProblems,
  productionContactInboxProblems,
  productionEmailProblems,
  productionJwtSecretProblems,
  productionStorageProblems,
  productionTurnstileProblems,
  resolveTurnstileSecretKey,
} from './config.js';

// The tests parse the real schema exported by config.ts, so a new variable
// can never be added to the runtime schema while this contract test keeps
// validating an older copy.

describe('config env schema', () => {
  describe('valid inputs', () => {
    it('parses when all required vars are provided and valid', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.PORT).toBe('4000');
        expect(result.data.DATABASE_URL).toBe('postgresql://localhost:5432/test');
        expect(result.data.JWT_SECRET).toHaveLength(32);
      }
    });

    it('treats optional R2 storage vars as unset when omitted or blank', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        R2_ENDPOINT: '',
        R2_ACCESS_KEY_ID: '   ',
        R2_SECRET_ACCESS_KEY: '',
        R2_BUCKET_NAME: '',
        R2_PUBLIC_BASE_URL: '',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.R2_ENDPOINT).toBeUndefined();
        expect(result.data.R2_ACCESS_KEY_ID).toBeUndefined();
        expect(result.data.R2_SECRET_ACCESS_KEY).toBeUndefined();
        expect(result.data.R2_BUCKET_NAME).toBeUndefined();
        expect(result.data.R2_PUBLIC_BASE_URL).toBeUndefined();
        expect(result.data.CORS_ORIGINS).toBe('http://localhost:3000');
        expect(result.data.APP_ORIGIN).toBe('http://localhost:3000');
        expect(result.data.RATE_LIMIT_DISABLED).toBe(false);
        expect(result.data.NODE_ENV).toBe('development');
      }
    });

    it('parses the test only rate limit flag as a boolean', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        RATE_LIMIT_DISABLED: 'true',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.RATE_LIMIT_DISABLED).toBe(true);
      }
    });

    it('allows overriding CORS_ORIGINS to a comma-separated list', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        CORS_ORIGINS: 'http://localhost:3000,http://localhost:3001',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.CORS_ORIGINS).toBe('http://localhost:3000,http://localhost:3001');
      }
    });

    it('defaults REDIS_URL and treats an empty TEST_DATABASE_URL as unset', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        TEST_DATABASE_URL: '',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.REDIS_URL).toBe('redis://localhost:6379');
        expect(result.data.TEST_DATABASE_URL).toBeUndefined();
      }
    });

    it('accepts TEST_DATABASE_URL when set', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        TEST_DATABASE_URL: 'postgresql://localhost:5432/test-only',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.TEST_DATABASE_URL).toBe('postgresql://localhost:5432/test-only');
      }
    });

    it('allows optional OAuth fields when set', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        OAUTH_GOOGLE_CLIENT_ID: 'google-client-id',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.OAUTH_GOOGLE_CLIENT_ID).toBe('google-client-id');
      }
    });
  });

  describe('invalid inputs', () => {
    it('rejects when DATABASE_URL is not a valid URL', () => {
      const result = envSchema.safeParse({
        DATABASE_URL: 'not-a-url',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.path.includes('DATABASE_URL'))).toBe(true);
      }
    });

    it('rejects a REDIS_URL that is not a valid URL', () => {
      const result = envSchema.safeParse({
        PORT: '4000',
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        REDIS_URL: 'not-a-url',
      });

      expect(result.success).toBe(false);
    });

    it('rejects when JWT_SECRET is shorter than 32 characters', () => {
      const result = envSchema.safeParse({
        JWT_SECRET: 'short',
        JWT_REFRESH_SECRET: 'b'.repeat(32),
      });

      expect(result.success).toBe(false);
    });

    it('rejects when JWT_REFRESH_SECRET is shorter than 32 characters', () => {
      const result = envSchema.safeParse({
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'too-short',
      });

      expect(result.success).toBe(false);
    });

    it('rejects when PORT is not provided but defaults apply correctly when absent', () => {
      const result = envSchema.safeParse({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        JWT_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
      });

      // PORT defaults to '4000', so absence is fine
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.PORT).toBe('4000');
      }
    });
  });
});

describe('production email requirements', () => {
  it('requires a provider and a sender in production', () => {
    expect(
      productionEmailProblems({
        NODE_ENV: 'production',
        RESEND_API_KEY: undefined,
        EMAIL_FROM: '',
      }),
    ).toEqual([
      'RESEND_API_KEY is required in production.',
      'EMAIL_FROM is required in production.',
    ]);
  });

  it('is satisfied in production when both are set', () => {
    expect(
      productionEmailProblems({
        NODE_ENV: 'production',
        RESEND_API_KEY: 're_live',
        EMAIL_FROM: 'F Commerce <team@example.com>',
      }),
    ).toEqual([]);
  });

  it('never blocks a development machine', () => {
    expect(
      productionEmailProblems({
        NODE_ENV: 'development',
        RESEND_API_KEY: undefined,
        EMAIL_FROM: '',
      }),
    ).toEqual([]);
  });

  // These go through the real schema the way config.ts and worker.ts do, so a
  // future default cannot silently defeat the production gate again.
  it('reports a missing sender through the real schema in production', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'production',
      RESEND_API_KEY: 're_live',
      EMAIL_FROM: undefined,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.EMAIL_FROM).toBeUndefined();
      expect(productionEmailProblems(result.data)).toEqual([
        'EMAIL_FROM is required in production.',
      ]);
    }
  });

  it('treats an empty sender as unset through the real schema', () => {
    const result = envSchema.safeParse({ NODE_ENV: 'production', EMAIL_FROM: '' });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.EMAIL_FROM).toBeUndefined();
    }
  });

  it('does not report a missing sender on a development machine', () => {
    const result = envSchema.safeParse({ NODE_ENV: 'development', EMAIL_FROM: undefined });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(productionEmailProblems(result.data)).toEqual([]);
    }
  });
});

describe('production app origin requirements', () => {
  it('rejects a localhost origin in production', () => {
    expect(
      productionAppOriginProblems({
        NODE_ENV: 'production',
        APP_ORIGIN: 'http://localhost:3000',
      }),
    ).toEqual(['APP_ORIGIN must not point at localhost in production.']);
  });

  it('rejects the loopback aliases in production', () => {
    expect(
      productionAppOriginProblems({
        NODE_ENV: 'production',
        APP_ORIGIN: 'http://127.0.0.1:3000',
      }),
    ).toHaveLength(1);
    expect(
      productionAppOriginProblems({
        NODE_ENV: 'production',
        APP_ORIGIN: 'http://[::1]:3000',
      }),
    ).toHaveLength(1);
  });

  it('accepts a real origin in production', () => {
    expect(
      productionAppOriginProblems({
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://shop.example.com',
      }),
    ).toEqual([]);
  });

  it('never blocks a development machine', () => {
    expect(
      productionAppOriginProblems({
        NODE_ENV: 'development',
        APP_ORIGIN: 'http://localhost:3000',
      }),
    ).toEqual([]);
  });

  it('reports an invalid origin in production', () => {
    expect(
      productionAppOriginProblems({ NODE_ENV: 'production', APP_ORIGIN: 'not-a-url' }),
    ).toEqual(['APP_ORIGIN must be a valid URL in production.']);
  });

  // Goes through the real schema the way config.ts does, so the localhost
  // default can never silently defeat the production gate again.
  it('catches the default localhost origin through the real schema in production', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://localhost:5432/test',
      JWT_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.APP_ORIGIN).toBe('http://localhost:3000');
      expect(productionAppOriginProblems(result.data)).toEqual([
        'APP_ORIGIN must not point at localhost in production.',
      ]);
    }
  });
});

describe('contact and Turnstile requirements (AC-26)', () => {
  it('treats empty or whitespace TURNSTILE_SECRET_KEY and CONTACT_INBOX_EMAIL as unset, trims valid values, and rejects invalid inbox emails', () => {
    const blank = envSchema.safeParse({
      TURNSTILE_SECRET_KEY: '   ',
      CONTACT_INBOX_EMAIL: '   ',
    });
    expect(blank.success).toBe(true);
    if (blank.success) {
      expect(blank.data.TURNSTILE_SECRET_KEY).toBeUndefined();
      expect(blank.data.CONTACT_INBOX_EMAIL).toBeUndefined();
    }

    const valid = envSchema.safeParse({
      TURNSTILE_SECRET_KEY: '  secret-live-key  ',
      CONTACT_INBOX_EMAIL: '  support@orderdesk.example.com  ',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.TURNSTILE_SECRET_KEY).toBe('secret-live-key');
      expect(valid.data.CONTACT_INBOX_EMAIL).toBe('support@orderdesk.example.com');
    }

    const invalidEmail = envSchema.safeParse({
      CONTACT_INBOX_EMAIL: 'not-an-email',
    });
    expect(invalidEmail.success).toBe(false);
  });

  it('resolves Turnstile secret key with always-pass fallback outside production only', () => {
    expect(
      resolveTurnstileSecretKey({ NODE_ENV: 'development', TURNSTILE_SECRET_KEY: undefined }),
    ).toBe(CLOUDFLARE_TEST_SECRET_KEY);
    expect(resolveTurnstileSecretKey({ NODE_ENV: 'test', TURNSTILE_SECRET_KEY: '   ' })).toBe(
      CLOUDFLARE_TEST_SECRET_KEY,
    );
    expect(
      resolveTurnstileSecretKey({ NODE_ENV: 'development', TURNSTILE_SECRET_KEY: '  custom  ' }),
    ).toBe('custom');
    expect(
      resolveTurnstileSecretKey({ NODE_ENV: 'production', TURNSTILE_SECRET_KEY: undefined }),
    ).toBe('');
    expect(
      resolveTurnstileSecretKey({ NODE_ENV: 'production', TURNSTILE_SECRET_KEY: '  live-secret ' }),
    ).toBe('live-secret');
  });

  it('requires CONTACT_INBOX_EMAIL and TURNSTILE_SECRET_KEY in production only', () => {
    expect(
      productionContactInboxProblems({ NODE_ENV: 'production', CONTACT_INBOX_EMAIL: '   ' }),
    ).toEqual(['CONTACT_INBOX_EMAIL is required in production.']);
    expect(
      productionContactInboxProblems({
        NODE_ENV: 'production',
        CONTACT_INBOX_EMAIL: 'support@example.com',
      }),
    ).toEqual([]);
    expect(
      productionContactInboxProblems({ NODE_ENV: 'development', CONTACT_INBOX_EMAIL: undefined }),
    ).toEqual([]);

    expect(
      productionTurnstileProblems({ NODE_ENV: 'production', TURNSTILE_SECRET_KEY: '  ' }),
    ).toEqual(['TURNSTILE_SECRET_KEY is required in production.']);
    expect(
      productionTurnstileProblems({ NODE_ENV: 'production', TURNSTILE_SECRET_KEY: 'live' }),
    ).toEqual([]);
    expect(
      productionTurnstileProblems({ NODE_ENV: 'test', TURNSTILE_SECRET_KEY: undefined }),
    ).toEqual([]);
  });
});

describe('production R2 storage requirements', () => {
  const validStorage = {
    NODE_ENV: 'production',
    R2_ENDPOINT: 'https://account123.r2.cloudflarestorage.com',
    R2_ACCESS_KEY_ID: 'key-id',
    R2_SECRET_ACCESS_KEY: 'secret-key',
    R2_BUCKET_NAME: 'fcommerce-media',
    R2_PUBLIC_BASE_URL: 'https://media.example.com',
  };

  it('requires all five R2 variables in production', () => {
    expect(productionStorageProblems({ NODE_ENV: 'production' })).toEqual([
      'R2_ENDPOINT is required in production.',
      'R2_ACCESS_KEY_ID is required in production.',
      'R2_SECRET_ACCESS_KEY is required in production.',
      'R2_BUCKET_NAME is required in production.',
      'R2_PUBLIC_BASE_URL is required in production.',
    ]);
  });

  it('rejects non-HTTPS or localhost R2 URLs in production', () => {
    expect(
      productionStorageProblems({
        ...validStorage,
        R2_ENDPOINT: 'http://localhost:9000',
        R2_PUBLIC_BASE_URL: 'http://media.example.com',
      }),
    ).toEqual([
      'R2_ENDPOINT must be a non-localhost HTTPS URL in production.',
      'R2_PUBLIC_BASE_URL must be a non-localhost HTTPS URL in production.',
    ]);
  });

  it('accepts valid HTTPS R2 configuration in production and skips outside production', () => {
    expect(productionStorageProblems(validStorage)).toEqual([]);
    expect(productionStorageProblems({ NODE_ENV: 'development' })).toEqual([]);
    expect(productionStorageProblems({ NODE_ENV: 'test' })).toEqual([]);
  });
});

describe('production JWT secret requirements', () => {
  const validSecret = 'x'.repeat(32);
  const validRefreshSecret = 'y'.repeat(32);

  it('rejects built-in development defaults and .env.example placeholders in production', () => {
    const parsedDefaults = envSchema.parse({ NODE_ENV: 'production' });
    expect(productionJwtSecretProblems(parsedDefaults)).toEqual([
      'JWT_SECRET must be set to a unique random secret (at least 32 characters) in production.',
      'JWT_REFRESH_SECRET must be set to a unique random secret (at least 32 characters) in production.',
    ]);

    expect(
      productionJwtSecretProblems({
        NODE_ENV: 'production',
        JWT_SECRET: 'replace-with-a-long-development-secret',
        JWT_REFRESH_SECRET: validRefreshSecret,
      }),
    ).toEqual([
      'JWT_SECRET must be set to a unique random secret (at least 32 characters) in production.',
    ]);
  });

  it('rejects identical access and refresh secrets or short whitespace-padded values in production', () => {
    expect(
      productionJwtSecretProblems({
        NODE_ENV: 'production',
        JWT_SECRET: validSecret,
        JWT_REFRESH_SECRET: validSecret,
      }),
    ).toEqual(['JWT_SECRET and JWT_REFRESH_SECRET must be different values in production.']);

    expect(
      productionJwtSecretProblems({
        NODE_ENV: 'production',
        JWT_SECRET: '   '.repeat(12),
        JWT_REFRESH_SECRET: validRefreshSecret,
      }),
    ).toEqual([
      'JWT_SECRET must be set to a unique random secret (at least 32 characters) in production.',
    ]);
  });

  it('accepts distinct 32+ character secrets in production and skips outside production', () => {
    expect(
      productionJwtSecretProblems({
        NODE_ENV: 'production',
        JWT_SECRET: validSecret,
        JWT_REFRESH_SECRET: validRefreshSecret,
      }),
    ).toEqual([]);
    expect(productionJwtSecretProblems(envSchema.parse({ NODE_ENV: 'development' }))).toEqual([]);
    expect(productionJwtSecretProblems(envSchema.parse({ NODE_ENV: 'test' }))).toEqual([]);
  });
});

describe('TRUST_PROXY_HOPS parsing', () => {
  it('defaults to 1 when omitted or blank and accepts non-negative integer hop counts', () => {
    expect(envSchema.parse({}).TRUST_PROXY_HOPS).toBe(1);
    expect(envSchema.parse({ TRUST_PROXY_HOPS: '' }).TRUST_PROXY_HOPS).toBe(1);
    expect(envSchema.parse({ TRUST_PROXY_HOPS: '   ' }).TRUST_PROXY_HOPS).toBe(1);
    expect(envSchema.parse({ TRUST_PROXY_HOPS: '0' }).TRUST_PROXY_HOPS).toBe(0);
    expect(envSchema.parse({ TRUST_PROXY_HOPS: '2' }).TRUST_PROXY_HOPS).toBe(2);
    expect(envSchema.parse({ TRUST_PROXY_HOPS: ' 2 ' }).TRUST_PROXY_HOPS).toBe(2);
  });

  it('rejects negative, fractional, non-numeric, or out-of-range hop counts', () => {
    expect(envSchema.safeParse({ TRUST_PROXY_HOPS: '-1' }).success).toBe(false);
    expect(envSchema.safeParse({ TRUST_PROXY_HOPS: '1.5' }).success).toBe(false);
    expect(envSchema.safeParse({ TRUST_PROXY_HOPS: 'abc' }).success).toBe(false);
    expect(envSchema.safeParse({ TRUST_PROXY_HOPS: '11' }).success).toBe(false);
  });
});
