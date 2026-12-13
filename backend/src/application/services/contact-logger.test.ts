import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logContactEvent } from './contact-logger.js';

describe('logContactEvent (AC-18)', () => {
  let infoSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs received, rejected, and sent events via console.info and omits undefined fields (AC-18)', () => {
    const now = new Date('2026-12-12T08:00:00.000Z');

    logContactEvent('contact.received', { topic: 'SALES', jobId: 'contact-1' }, now);
    logContactEvent('contact.rejected', { reason: 'rate_limited' }, now);
    logContactEvent('contact.sent', { jobId: 'contact-1' }, now);

    expect(warnSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledTimes(3);

    const firstLine = String(infoSpy.mock.calls[0]?.[0]);
    expect(firstLine).not.toContain('\n');
    expect(JSON.parse(firstLine)).toEqual({
      event: 'contact.received',
      at: '2026-12-12T08:00:00.000Z',
      topic: 'SALES',
      jobId: 'contact-1',
    });

    expect(JSON.parse(String(infoSpy.mock.calls[1]?.[0]))).toEqual({
      event: 'contact.rejected',
      at: '2026-12-12T08:00:00.000Z',
      reason: 'rate_limited',
    });

    expect(JSON.parse(String(infoSpy.mock.calls[2]?.[0]))).toEqual({
      event: 'contact.sent',
      at: '2026-12-12T08:00:00.000Z',
      jobId: 'contact-1',
    });
  });

  it('logs contact.send_failed at warn level and strips injected PII or unexpected keys (AC-18)', () => {
    const now = new Date('2026-12-12T08:05:00.000Z');
    const pollutedFields = {
      jobId: 'contact-99',
      attempt: 2,
      errorCode: 'PROVIDER_RATE_LIMITED',
      name: 'Amina Rahman',
      email: 'amina@example.com',
      phone: '+8801711000111',
      message: 'Secret message text',
      ip: '203.0.113.55',
      jobData: { email: 'amina@example.com' },
      data: { name: 'Amina Rahman' },
      turnstileToken: 'cf-secret-token',
    } as unknown as Parameters<typeof logContactEvent>[1];

    logContactEvent('contact.send_failed', pollutedFields, now);

    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const line = String(warnSpy.mock.calls[0]?.[0]);
    expect(line).not.toContain('\n');
    expect(line).not.toContain('Amina');
    expect(line).not.toContain('amina@example.com');
    expect(line).not.toContain('8801711');
    expect(line).not.toContain('Secret message');
    expect(line).not.toContain('203.0.113.55');
    expect(line).not.toContain('cf-secret-token');

    expect(JSON.parse(line)).toEqual({
      event: 'contact.send_failed',
      at: '2026-12-12T08:05:00.000Z',
      jobId: 'contact-99',
      attempt: 2,
      errorCode: 'PROVIDER_RATE_LIMITED',
    });
  });
});
