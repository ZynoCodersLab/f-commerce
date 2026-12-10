import type { ContactRequest } from '@f-commerce/contracts';
import { normaliseEmail } from '../../domain/email.js';
import type { ContactEmailJobData } from './contact-job.js';
import { logContactEvent } from './contact-logger.js';

export type HumanChallengeResult =
  { status: 'passed' } | { status: 'failed' } | { status: 'unavailable' };

export interface HumanChallengeVerifier {
  verify(params: { token: string; remoteIp: string | null }): Promise<HumanChallengeResult>;
}

export type EnqueueContactResult = { ok: true; jobId: string } | { ok: false };

export interface ContactEmailQueue {
  enqueue(data: ContactEmailJobData): Promise<EnqueueContactResult>;
}

export type SubmitContactResult =
  { status: 'accepted' } | { status: 'challenge_failed' } | { status: 'unavailable' };

export interface ContactServiceDeps {
  verifier: HumanChallengeVerifier;
  queue: ContactEmailQueue;
  now?: () => Date;
}

/**
 * Use case for `POST /api/contact` (spec 0015 AC-15, AC-18):
 * checks the hidden honeypot, verifies Turnstile fail-closed, and stages the
 * email job on the `contact-email` queue.
 */
export class ContactService {
  private readonly verifier: HumanChallengeVerifier;
  private readonly queue: ContactEmailQueue;
  private readonly now: () => Date;

  constructor(deps: ContactServiceDeps) {
    this.verifier = deps.verifier;
    this.queue = deps.queue;
    this.now = deps.now ?? (() => new Date());
  }

  async submit(input: ContactRequest, remoteIp: string | null): Promise<SubmitContactResult> {
    if (input.website !== undefined && input.website.length > 0) {
      logContactEvent('contact.rejected', { reason: 'honeypot' }, this.now());
      return { status: 'accepted' };
    }

    const challenge = await this.verifier.verify({
      token: input.turnstileToken,
      remoteIp,
    });

    if (challenge.status === 'failed') {
      logContactEvent('contact.rejected', { reason: 'challenge_failed' }, this.now());
      return { status: 'challenge_failed' };
    }

    if (challenge.status === 'unavailable') {
      logContactEvent('contact.rejected', { reason: 'challenge_unavailable' }, this.now());
      return { status: 'unavailable' };
    }

    const receivedAt = this.now().toISOString();
    const jobData: ContactEmailJobData = {
      name: input.name,
      email: normaliseEmail(input.email),
      phone: input.phone ?? null,
      topic: input.topic,
      message: input.message,
      receivedAt,
    };

    const queued = await this.queue.enqueue(jobData);
    if (!queued.ok) {
      logContactEvent('contact.rejected', { reason: 'enqueue_timeout' }, this.now());
      return { status: 'unavailable' };
    }

    logContactEvent('contact.received', { topic: input.topic, jobId: queued.jobId }, this.now());
    return { status: 'accepted' };
  }
}
