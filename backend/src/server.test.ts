import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

function startServer(port: number, env: NodeJS.ProcessEnv = {}, needsEmail = false): ChildProcess {
  const productionDefaults: NodeJS.ProcessEnv = needsEmail
    ? {
        JWT_SECRET: 'prod-test-access-secret-at-least-32-chars',
        JWT_REFRESH_SECRET: 'prod-test-refresh-secret-at-least-32-chars',
      }
    : {};

  return spawn(process.execPath, ['--import', 'tsx/esm', 'src/server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      // A production process refuses to start without these, so the test runs
      // locally keep development settings unless a test asks otherwise.
      NODE_ENV: needsEmail ? 'production' : 'test',
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'F Commerce <team@example.com>',
      ...productionDefaults,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function waitForOutput(server: ChildProcess, text: string, timeoutMs = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`Timed out waiting for "${text}"`)),
      timeoutMs,
    );
    const onOutput = (chunk: Buffer) => {
      if (chunk.toString().includes(text)) {
        clearTimeout(timeout);
        resolve();
      }
    };
    server.stdout?.on('data', onOutput);
    server.stderr?.on('data', onOutput);
    server.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function waitForExit(server: ChildProcess, timeoutMs = 60_000): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.kill();
      reject(new Error('Timed out waiting for the backend to exit'));
    }, timeoutMs);
    server.once('exit', (code) => {
      clearTimeout(timeout);
      resolve(code);
    });
    server.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

describe('backend scaffold', () => {
  it('serves a healthy response through the real server', async () => {
    const port = 4123;
    const server = startServer(port);

    try {
      await waitForOutput(server, `port ${port}`);

      const response = await fetch(`http://127.0.0.1:${port}/health`);

      expect(response.status).toBe(200);
      expect(response.headers.get('x-powered-by')).toBeNull();
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN');
      expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000');
      await expect(response.json()).resolves.toEqual({
        success: true,
        data: { status: 'ok' },
        message: 'Backend is healthy',
      });
    } finally {
      server.kill();
    }
  }, 75_000);

  it('exits before listening when the database is unreachable', async () => {
    const port = 4124;
    const server = startServer(port, {
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:1/f-commerce',
    });

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain('Failed to connect to database');
      expect(output).not.toContain(`port ${port}`);
    } finally {
      server.kill();
    }
  }, 75_000);

  // covers AC-4 and AC-23: a production process refuses to start without an
  // email provider, so an invitation can never silently fail to send.
  it('exits before listening when production email settings are missing', async () => {
    const port = 4126;
    const server = startServer(port, { RESEND_API_KEY: '', EMAIL_FROM: '' }, true);

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain('RESEND_API_KEY is required in production');
      expect(output).toContain('EMAIL_FROM is required in production');
      expect(output).not.toContain(`port ${port}`);
    } finally {
      server.kill();
    }
  }, 75_000);

  // covers Spec 0015 AC-26: production API startup requires CONTACT_INBOX_EMAIL
  // and TURNSTILE_SECRET_KEY.
  it('exits before listening when production contact or Turnstile settings are missing', async () => {
    const server = startServer(
      4127,
      {
        APP_ORIGIN: 'https://orderdesk.example.com',
        CONTACT_INBOX_EMAIL: 'support@example.com',
        TURNSTILE_SECRET_KEY: '',
      },
      true,
    );

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain('TURNSTILE_SECRET_KEY is required in production');
      expect(output).not.toContain('port 4127');
    } finally {
      server.kill();
    }
  }, 75_000);

  // covers Spec 0015 AC-26: production API startup requires CONTACT_INBOX_EMAIL.
  it('exits before listening when production CONTACT_INBOX_EMAIL is missing', async () => {
    const server = startServer(
      4128,
      {
        APP_ORIGIN: 'https://orderdesk.example.com',
        CONTACT_INBOX_EMAIL: '',
        TURNSTILE_SECRET_KEY: '0x4AAAAAA_live_secret',
      },
      true,
    );

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain('CONTACT_INBOX_EMAIL is required in production');
      expect(output).not.toContain('port 4128');
    } finally {
      server.kill();
    }
  }, 75_000);

  // covers Spec 0015 AC-26 and the deployment readiness work: a production
  // process refuses to start when the R2 media bucket is not configured, so
  // product and logo uploads can never fail silently in production.
  it('exits before listening when production R2 storage settings are missing', async () => {
    const port = 4129;
    const server = startServer(
      port,
      {
        APP_ORIGIN: 'https://orderdesk.example.com',
        CONTACT_INBOX_EMAIL: 'support@example.com',
        TURNSTILE_SECRET_KEY: '0x4AAAAAA_live_secret',
        R2_ENDPOINT: '',
        R2_ACCESS_KEY_ID: '',
        R2_SECRET_ACCESS_KEY: '',
        R2_BUCKET_NAME: '',
        R2_PUBLIC_BASE_URL: '',
      },
      true,
    );

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain('R2_ENDPOINT is required in production');
      expect(output).toContain('R2_BUCKET_NAME is required in production');
      expect(output).toContain('R2_PUBLIC_BASE_URL is required in production');
      expect(output).not.toContain(`port ${port}`);
    } finally {
      server.kill();
    }
  }, 75_000);

  // A localhost media origin works in development but must never ship, so a
  // production start rejects it even when every R2 value is present.
  it('exits before listening when the production media origin is localhost', async () => {
    const port = 4130;
    const server = startServer(
      port,
      {
        APP_ORIGIN: 'https://orderdesk.example.com',
        CONTACT_INBOX_EMAIL: 'support@example.com',
        TURNSTILE_SECRET_KEY: '0x4AAAAAA_live_secret',
        R2_PUBLIC_BASE_URL: 'http://localhost:9000/media',
      },
      true,
    );

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain(
        'R2_PUBLIC_BASE_URL must be a non-localhost HTTPS URL in production',
      );
      expect(output).not.toContain(`port ${port}`);
    } finally {
      server.kill();
    }
  }, 75_000);

  it('exits before listening when production uses default or example JWT secrets', async () => {
    const port = 4131;
    const server = startServer(
      port,
      {
        APP_ORIGIN: 'https://orderdesk.example.com',
        CONTACT_INBOX_EMAIL: 'support@example.com',
        TURNSTILE_SECRET_KEY: '0x4AAAAAA_live_secret',
        JWT_SECRET: 'super-secret-jwt-key-replace-in-production',
        JWT_REFRESH_SECRET: 'replace-with-a-long-development-secret',
      },
      true,
    );

    let output = '';
    server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(server)).resolves.toBe(1);
      expect(output).toContain('JWT_SECRET must be set to a unique random secret');
      expect(output).toContain('JWT_REFRESH_SECRET must be set to a unique random secret');
      expect(output).not.toContain(`port ${port}`);
    } finally {
      server.kill();
    }
  }, 75_000);

  // Signals do not exist on Windows, where Node terminates the child instead of
  // delivering a handler; CI runs this test on Linux.
  it.skipIf(process.platform === 'win32')(
    'drains on SIGTERM and exits cleanly',
    async () => {
      const port = 4125;
      const server = startServer(port);

      let output = '';
      server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
      server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

      try {
        await waitForOutput(server, `port ${port}`);
        const response = await fetch(`http://127.0.0.1:${port}/health`);
        expect(response.status).toBe(200);

        server.kill('SIGTERM');

        await expect(waitForExit(server)).resolves.toBe(0);
        expect(output).toContain('SIGTERM received, shutting down');
        expect(output).toContain('Shutdown complete');
      } finally {
        server.kill();
      }
    },
    75_000,
  );
});
