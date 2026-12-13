import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnrecoverableError } from 'bullmq';
import { EMAIL_NOT_CONFIGURED } from '../../domain/errors.js';
import type { ContactEmailJobData } from './contact-job.js';
import {
  CONTACT_INBOX_NOT_CONFIGURED,
  processContactEmailJob,
  type ContactWorkerDeps,
} from './contact-worker.js';

const JOB_DATA: ContactEmailJobData = {
  name: 'Tariq Islam',
  email: 'tariq@example.com',
  phone: null,
  topic: 'SUPPORT',
  message: 'How do I add another staff member to my desk?',
  receivedAt: '2026-12-11T05:10:00.000Z',
};

describe('processContactEmailJob', () => {
  let infoSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ignores unapproved staged jobs without calling the email sender (AC-15)', async () => {
    const sendContactEmail = vi.fn();
    const deps: ContactWorkerDeps = {
      contactInboxEmail: 'inbox@example.com',
      sendContactEmail,
      isJobApproved: vi.fn().mockResolvedValue(false),
      now: () => new Date('2026-12-11T05:10:05.000Z'),
    };

    const result = await processContactEmailJob(deps, JOB_DATA, 1, 'contact-unapproved');
    expect(result).toBe('IGNORED');
    expect(sendContactEmail).not.toHaveBeenCalled();
  });

  it('sends to CONTACT_INBOX_EMAIL with visitor Reply-To and logs contact.sent without PII (AC-16, AC-18)', async () => {
    const sendContactEmail = vi.fn().mockResolvedValue({ ok: true });
    const deps: ContactWorkerDeps = {
      contactInboxEmail: 'support@example.com',
      sendContactEmail,
      isJobApproved: vi.fn().mockResolvedValue(true),
      now: () => new Date('2026-12-11T05:10:05.000Z'),
    };

    const result = await processContactEmailJob(deps, JOB_DATA, 1, 'contact-job-1');
    expect(result).toBe('SENT');
    expect(sendContactEmail).toHaveBeenCalledWith(
      {
        to: 'support@example.com',
        replyTo: 'tariq@example.com',
        ...JOB_DATA,
      },
      'contact-message/contact-job-1',
    );

    const line = String(infoSpy.mock.calls[0]?.[0]);
    expect(line).not.toContain('Tariq');
    expect(line).not.toContain('tariq@example.com');
    expect(JSON.parse(line)).toEqual({
      event: 'contact.sent',
      at: '2026-12-11T05:10:05.000Z',
      jobId: 'contact-job-1',
    });
  });

  it('throws UnrecoverableError on permanent errors and missing inbox so retries stop and BullMQ keeps the failed job (AC-16, AC-18)', async () => {
    for (const errorCode of [EMAIL_NOT_CONFIGURED, 'PROVIDER_UNAUTHORIZED', 'PROVIDER_REJECTED']) {
      const deps: ContactWorkerDeps = {
        contactInboxEmail: 'support@example.com',
        sendContactEmail: vi.fn().mockResolvedValue({ ok: false, errorCode }),
        isJobApproved: vi.fn().mockResolvedValue(true),
        now: () => new Date('2026-12-11T05:10:05.000Z'),
      };

      await expect(processContactEmailJob(deps, JOB_DATA, 1, 'contact-perm')).rejects.toThrow(
        UnrecoverableError,
      );
    }

    const missingInboxDeps: ContactWorkerDeps = {
      contactInboxEmail: undefined,
      sendContactEmail: vi.fn(),
      isJobApproved: vi.fn().mockResolvedValue(true),
      now: () => new Date('2026-12-11T05:10:05.000Z'),
    };
    await expect(
      processContactEmailJob(missingInboxDeps, JOB_DATA, 1, 'contact-missing-inbox'),
    ).rejects.toThrow(UnrecoverableError);

    expect(warnSpy).toHaveBeenCalled();
    const lastWarn = String(warnSpy.mock.calls[warnSpy.mock.calls.length - 1]?.[0]);
    expect(JSON.parse(lastWarn)).toEqual({
      event: 'contact.send_failed',
      at: '2026-12-11T05:10:05.000Z',
      jobId: 'contact-missing-inbox',
      attempt: 1,
      errorCode: CONTACT_INBOX_NOT_CONFIGURED,
    });
  });

  it('throws a regular sanitised Error on retryable provider errors so BullMQ retries up to 5 attempts (AC-16)', async () => {
    const deps: ContactWorkerDeps = {
      contactInboxEmail: 'support@example.com',
      sendContactEmail: vi
        .fn()
        .mockResolvedValue({ ok: false, errorCode: 'PROVIDER_RATE_LIMITED' }),
      isJobApproved: vi.fn().mockResolvedValue(true),
      now: () => new Date('2026-12-11T05:10:05.000Z'),
    };

    let caught: unknown;
    try {
      await processContactEmailJob(deps, JOB_DATA, 2, 'contact-retry');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(UnrecoverableError);
    expect((caught as Error).message).toBe('PROVIDER_RATE_LIMITED');
  });

  it('rejects whitespace inbox email, trims valid inbox email, falls back on missing jobId/errorCode, and logs warn without PII (AC-16, AC-18)', async () => {
    const blankInboxDeps: ContactWorkerDeps = {
      contactInboxEmail: '   ',
      sendContactEmail: vi.fn(),
      isJobApproved: vi.fn().mockResolvedValue(true),
      now: () => new Date('2026-12-12T07:00:00.000Z'),
    };
    await expect(processContactEmailJob(blankInboxDeps, JOB_DATA, 1, 'job-blank')).rejects.toThrow(
      UnrecoverableError,
    );

    const sendOk = vi.fn().mockResolvedValue({ ok: true });
    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: '  support@example.com  ',
          sendContactEmail: sendOk,
          isJobApproved: vi.fn().mockResolvedValue(true),
          now: () => new Date('2026-12-12T07:00:00.000Z'),
        },
        JOB_DATA,
        1,
        undefined,
      ),
    ).resolves.toBe('SENT');
    expect(sendOk).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'support@example.com', replyTo: 'tariq@example.com' }),
      'contact-message/unknown',
    );

    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: vi.fn().mockResolvedValue({ ok: false }),
          isJobApproved: vi.fn().mockResolvedValue(true),
          now: () => new Date('2026-12-12T07:00:00.000Z'),
        },
        JOB_DATA,
        3,
        'job-default-code',
      ),
    ).rejects.toThrow('EMAIL_SEND_FAILED');

    const warnLines = warnSpy.mock.calls.map((c: unknown[]) => String(c[0]));
    const lastWarn = JSON.parse(warnLines[warnLines.length - 1] ?? '{}') as Record<string, unknown>;
    expect(lastWarn).toEqual({
      event: 'contact.send_failed',
      at: '2026-12-12T07:00:00.000Z',
      jobId: 'job-default-code',
      attempt: 3,
      errorCode: 'EMAIL_SEND_FAILED',
    });
    expect(warnLines.join(' ')).not.toContain('Tariq');
    expect(warnLines.join(' ')).not.toContain('tariq@example.com');
  });
});
