import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContactRequest } from '@f-commerce/contracts';
import {
  ContactService,
  type ContactEmailQueue,
  type HumanChallengeVerifier,
} from './contact-service.js';

const BASE_INPUT: ContactRequest = {
  name: 'Rafi Ahmed',
  email: 'rafi@example.com',
  phone: '+8801711000000',
  topic: 'PARTNERSHIP',
  message: 'We run a boutique clothing brand and want to discuss onboarding.',
  turnstileToken: 'cf-token-123',
};

describe('ContactService', () => {
  let infoSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('silently accepts a filled honeypot without verifying or enqueueing (AC-15, AC-18)', async () => {
    const verifier: HumanChallengeVerifier = { verify: vi.fn() };
    const queue: ContactEmailQueue = { enqueue: vi.fn() };
    const service = new ContactService({
      verifier,
      queue,
      now: () => new Date('2026-12-11T05:00:00.000Z'),
    });

    const result = await service.submit(
      { ...BASE_INPUT, website: 'https://bot.example' },
      '1.2.3.4',
    );

    expect(result).toEqual({ status: 'accepted' });
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(queue.enqueue).not.toHaveBeenCalled();

    const logged = JSON.parse(String(infoSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged).toEqual({
      event: 'contact.rejected',
      at: '2026-12-11T05:00:00.000Z',
      reason: 'honeypot',
    });
  });

  it('enqueues verified messages and logs only allowed non-PII keys (AC-15, AC-18)', async () => {
    const verifier: HumanChallengeVerifier = {
      verify: vi.fn().mockResolvedValue({ status: 'passed' }),
    };
    const queue: ContactEmailQueue = {
      enqueue: vi.fn().mockResolvedValue({ ok: true, jobId: 'contact-job-42' }),
    };
    const service = new ContactService({
      verifier,
      queue,
      now: () => new Date('2026-12-11T05:00:00.000Z'),
    });

    const result = await service.submit(BASE_INPUT, '203.0.113.10');

    expect(result).toEqual({ status: 'accepted' });
    expect(queue.enqueue).toHaveBeenCalledWith({
      name: BASE_INPUT.name,
      email: 'rafi@example.com',
      phone: BASE_INPUT.phone,
      topic: 'PARTNERSHIP',
      message: BASE_INPUT.message,
      receivedAt: '2026-12-11T05:00:00.000Z',
    });

    const line = String(infoSpy.mock.calls[0]?.[0]);
    expect(line).not.toContain('Rafi');
    expect(line).not.toContain('rafi@example.com');
    expect(line).not.toContain('8801711');
    expect(line).not.toContain('boutique');
    expect(line).not.toContain('203.0.113.10');
    expect(JSON.parse(line)).toEqual({
      event: 'contact.received',
      at: '2026-12-11T05:00:00.000Z',
      topic: 'PARTNERSHIP',
      jobId: 'contact-job-42',
    });
  });

  it('maps challenge failure, challenge unavailability, and enqueue timeout cleanly (AC-15, AC-18)', async () => {
    const queue: ContactEmailQueue = { enqueue: vi.fn().mockResolvedValue({ ok: false }) };

    const failedService = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'failed' }) },
      queue,
    });
    expect(await failedService.submit(BASE_INPUT, null)).toEqual({ status: 'challenge_failed' });

    const unavailableService = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'unavailable' }) },
      queue,
    });
    expect(await unavailableService.submit(BASE_INPUT, null)).toEqual({ status: 'unavailable' });

    const timeoutService = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'passed' }) },
      queue,
    });
    expect(await timeoutService.submit(BASE_INPUT, null)).toEqual({ status: 'unavailable' });

    const reasons = infoSpy.mock.calls.map(
      (call: unknown[]) => (JSON.parse(String(call[0])) as { reason?: string }).reason,
    );
    expect(reasons).toEqual(['challenge_failed', 'challenge_unavailable', 'enqueue_timeout']);
  });

  it('treats empty-string honeypot as normal, forwards token/remoteIp, normalises null phone and email, and skips enqueue on challenge errors (AC-15, AC-18)', async () => {
    const verify = vi.fn().mockResolvedValue({ status: 'passed' });
    const enqueue = vi.fn().mockResolvedValue({ ok: true, jobId: 'contact-job-77' });
    const service = new ContactService({
      verifier: { verify },
      queue: { enqueue },
      now: () => new Date('2026-12-12T06:00:00.000Z'),
    });

    const result = await service.submit(
      {
        ...BASE_INPUT,
        email: '  Rafi@EXAMPLE.com ',
        phone: undefined,
        website: '',
      },
      '198.51.100.4',
    );

    expect(result).toEqual({ status: 'accepted' });
    expect(verify).toHaveBeenCalledWith({ token: 'cf-token-123', remoteIp: '198.51.100.4' });
    expect(enqueue).toHaveBeenCalledWith({
      name: BASE_INPUT.name,
      email: 'rafi@example.com',
      phone: null,
      topic: BASE_INPUT.topic,
      message: BASE_INPUT.message,
      receivedAt: '2026-12-12T06:00:00.000Z',
    });

    const failQueueEnqueue = vi.fn();
    const failService = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'failed' }) },
      queue: { enqueue: failQueueEnqueue },
      now: () => new Date('2026-12-12T06:00:00.000Z'),
    });
    expect(await failService.submit(BASE_INPUT, '198.51.100.4')).toEqual({
      status: 'challenge_failed',
    });
    expect(failQueueEnqueue).not.toHaveBeenCalled();

    const unavailQueueEnqueue = vi.fn();
    const unavailService = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'unavailable' }) },
      queue: { enqueue: unavailQueueEnqueue },
      now: () => new Date('2026-12-12T06:00:00.000Z'),
    });
    expect(await unavailService.submit(BASE_INPUT, '198.51.100.4')).toEqual({
      status: 'unavailable',
    });
    expect(unavailQueueEnqueue).not.toHaveBeenCalled();

    const allLogs = infoSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allLogs).not.toContain('Rafi');
    expect(allLogs).not.toContain('198.51.100.4');
    expect(allLogs).not.toContain('cf-token-123');
  });
});
