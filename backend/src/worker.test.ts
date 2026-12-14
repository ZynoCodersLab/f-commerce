import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function waitForExit(child: ChildProcess, timeoutMs = 60_000): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Timed out waiting for worker to exit'));
    }, timeoutMs);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      resolve(code);
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

describe('worker startup and contact queue worker (AC-18, AC-26)', () => {
  const signalBaseline = {
    sigterm: process.listenerCount('SIGTERM'),
    sigint: process.listenerCount('SIGINT'),
  };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    // Remove signal listeners registered by imported worker main().
    for (const sig of ['SIGTERM', 'SIGINT'] as const) {
      const baseline = sig === 'SIGTERM' ? signalBaseline.sigterm : signalBaseline.sigint;
      const listeners = process.listeners(sig);
      for (let i = baseline; i < listeners.length; i += 1) {
        process.removeListener(sig, listeners[i] as (...args: unknown[]) => void);
      }
    }
  });

  it('exits with code 1 in production when CONTACT_INBOX_EMAIL is unset (AC-26)', async () => {
    const workerEntry = fileURLToPath(new URL('./worker.ts', import.meta.url));
    const worker = spawn(process.execPath, ['--import', 'tsx/esm', workerEntry], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        JWT_SECRET: 'prod-worker-access-secret-at-least-32-chars',
        JWT_REFRESH_SECRET: 'prod-worker-refresh-secret-at-least-32-chars',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'F Commerce <team@example.com>',
        APP_ORIGIN: 'https://orderdesk.example.com',
        CONTACT_INBOX_EMAIL: '',
        TURNSTILE_SECRET_KEY: '0x4AAAAAA_live_secret',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    worker.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
    worker.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      await expect(waitForExit(worker)).resolves.toBe(1);
      expect(output).toContain('CONTACT_INBOX_EMAIL is required in production');
      expect(output).not.toContain('Email workers started');
    } finally {
      worker.kill();
    }
  }, 75_000);

  it('starts in production without TURNSTILE_SECRET_KEY and logs failed contact jobs without PII (AC-18, AC-26)', async () => {
    const capturedWorkers: Array<{
      name: string;
      processor: (job: unknown) => Promise<unknown>;
      listeners: Record<string, (...args: unknown[]) => void>;
    }> = [];

    const verifyDatabaseConnection = vi.fn().mockResolvedValue(undefined);
    const closeDatabase = vi.fn().mockResolvedValue(undefined);
    const processContactEmailJob = vi.fn().mockResolvedValue('SENT');
    const createdConnections: Array<{
      quit: ReturnType<typeof vi.fn>;
      exists: ReturnType<typeof vi.fn>;
      del: ReturnType<typeof vi.fn>;
      expire: ReturnType<typeof vi.fn>;
    }> = [];
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    class MockUnrecoverableError extends Error {}

    vi.doMock('bullmq', () => ({
      UnrecoverableError: MockUnrecoverableError,
      Worker: vi.fn(function Worker(name: string, processor: (job: unknown) => Promise<unknown>) {
        const listeners: Record<string, (...args: unknown[]) => void> = {};
        capturedWorkers.push({ name, processor, listeners });
        return {
          on: (event: string, fn: (...args: unknown[]) => void) => {
            listeners[event] = fn;
          },
          close: vi.fn().mockResolvedValue(undefined),
        };
      }),
    }));

    vi.doMock('./infrastructure/queue/redis-connection.js', () => ({
      createRedisConnection: vi.fn(() => {
        const conn = {
          quit: vi.fn().mockResolvedValue('OK'),
          exists: vi.fn().mockResolvedValue(1),
          del: vi.fn().mockResolvedValue(1),
          expire: vi.fn().mockResolvedValue(1),
        };
        createdConnections.push(conn);
        return conn;
      }),
    }));

    vi.doMock('./infrastructure/database/drizzle/client.js', () => ({
      verifyDatabaseConnection,
      closeDatabase,
    }));

    vi.doMock('./application/services/contact-worker.js', () => ({
      processContactEmailJob,
    }));

    vi.doMock('./infrastructure/config.js', async (importOriginal) => {
      const actual = await importOriginal<typeof import('./infrastructure/config.js')>();
      return {
        ...actual,
        config: {
          ...actual.config,
          NODE_ENV: 'production',
          RESEND_API_KEY: 're_live_key',
          EMAIL_FROM: 'F Commerce <team@example.com>',
          APP_ORIGIN: 'https://orderdesk.example.com',
          CONTACT_INBOX_EMAIL: 'support@example.com',
          TURNSTILE_SECRET_KEY: undefined,
        },
      };
    });

    await import('./worker.js');
    // Allow async main() to finish starting all three workers.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(process.exitCode).toBeUndefined();
    expect(verifyDatabaseConnection).toHaveBeenCalledTimes(1);

    const contactWorker = capturedWorkers.find((w) => w.name === 'contact-email');
    expect(contactWorker).toBeDefined();

    // Processor forwards job.attemptsMade + 1 and job.id to processContactEmailJob.
    const fakeJobData = {
      name: 'Amina Rahman',
      email: 'amina@example.com',
      phone: '+8801711000111',
      topic: 'SALES',
      message: 'Private visitor message body',
      receivedAt: '2026-12-12T10:00:00.000Z',
    };
    await contactWorker?.processor({ id: 'contact-job-7', attemptsMade: 2, data: fakeJobData });
    expect(processContactEmailJob).toHaveBeenCalledWith(
      expect.objectContaining({ contactInboxEmail: 'support@example.com' }),
      fakeJobData,
      3,
      'contact-job-7',
    );

    // Failed listener logs only job id and error message, never job.data PII (AC-18).
    const contactConnection = createdConnections[2];
    expect(contactConnection).toBeDefined();

    // Intermediate retryable failure keeps the durable approval key intact.
    contactWorker?.listeners.failed?.(
      { id: 'contact-job-7', attemptsMade: 1, opts: { attempts: 5 }, data: fakeJobData },
      new Error('PROVIDER_RATE_LIMITED'),
    );
    expect(contactConnection?.expire).not.toHaveBeenCalled();
    expect(contactConnection?.del).not.toHaveBeenCalled();

    // Final attempt failure sets the 8-day retention TTL on the approval key.
    contactWorker?.listeners.failed?.(
      { id: 'contact-job-7', attemptsMade: 5, opts: { attempts: 5 }, data: fakeJobData },
      new Error('PROVIDER_RATE_LIMITED'),
    );
    expect(contactConnection?.expire).toHaveBeenCalledWith(
      'contact-email:approved:contact-job-7',
      691_200,
    );

    // Permanent UnrecoverableError failure also sets the retention TTL right away.
    contactConnection?.expire.mockClear();
    contactWorker?.listeners.failed?.(
      { id: 'contact-job-7', attemptsMade: 1, opts: { attempts: 5 }, data: fakeJobData },
      new MockUnrecoverableError('PROVIDER_REJECTED'),
    );
    expect(contactConnection?.expire).toHaveBeenCalledWith(
      'contact-email:approved:contact-job-7',
      691_200,
    );

    contactWorker?.listeners.failed?.(undefined, new Error('EMAIL_SEND_FAILED'));

    // Completion removes the approval key immediately.
    contactWorker?.listeners.completed?.({ id: 'contact-job-7', data: fakeJobData });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(contactConnection?.del).toHaveBeenCalledWith('contact-email:approved:contact-job-7');

    const allErrorLogs = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(allErrorLogs).toContain('Contact email job contact-job-7 failed:');
    expect(allErrorLogs).toContain('PROVIDER_REJECTED');
    expect(allErrorLogs).toContain('Contact email job unknown failed:');
    expect(allErrorLogs).not.toContain('Amina');
    expect(allErrorLogs).not.toContain('amina@example.com');
    expect(allErrorLogs).not.toContain('Private visitor message');
  });
});
