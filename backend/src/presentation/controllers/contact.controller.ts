import { Router } from 'express';
import type { Request, Response } from 'express';
import type { ZodError } from 'zod';
import { ContactErrorCode, ContactRequestSchema } from '@f-commerce/contracts';
import { ContactService } from '../../application/services/contact-service.js';
import { normaliseRequestIp } from '../../domain/password-reset-token.js';
import { config, resolveTurnstileSecretKey } from '../../infrastructure/config.js';
import { bullMqContactEmailQueue } from '../../infrastructure/queue/contact-queue.js';
import {
  CloudflareTurnstileVerifier,
  extractHostname,
} from '../../infrastructure/services/turnstile-verifier.js';
import { setContactSecurityHeaders } from '../middlewares/contact-rate-limit.middleware.js';

export const CONTACT_CHALLENGE_FAILED_MESSAGE =
  'We could not verify you are human. Please try again.';
export const CONTACT_UNAVAILABLE_MESSAGE =
  'We could not send your message right now. Please try again later or email us directly.';

function extractFields(error: ZodError): {
  message: string;
  fields: Record<string, string>;
} {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.path.length > 0) {
      const key = String(issue.path[0]);
      if (!(key in fields)) {
        fields[key] = issue.message;
      }
    }
  }
  const message = error.issues[0]?.message || 'Invalid input';
  return { message, fields };
}

export interface ContactRouterDeps {
  contactService: ContactService;
}

export function createContactRouter(deps: ContactRouterDeps): Router {
  const router = Router();

  router.use(setContactSecurityHeaders);

  router.post('/', async (req: Request, res: Response) => {
    try {
      const parsed = ContactRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const { message, fields } = extractFields(parsed.error);
        res.status(400).json({
          error: ContactErrorCode.VALIDATION_ERROR,
          message,
          fields,
        });
        return;
      }

      const result = await deps.contactService.submit(parsed.data, normaliseRequestIp(req.ip));

      if (result.status === 'challenge_failed') {
        res.status(403).json({
          error: ContactErrorCode.CONTACT_CHALLENGE_FAILED,
          message: CONTACT_CHALLENGE_FAILED_MESSAGE,
        });
        return;
      }

      if (result.status === 'unavailable') {
        res.status(503).json({
          error: ContactErrorCode.CONTACT_UNAVAILABLE,
          message: CONTACT_UNAVAILABLE_MESSAGE,
        });
        return;
      }

      res.status(202).json({ status: 'accepted' });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'UnknownError';
      console.error(`Unhandled POST /api/contact error (${name})`);
      res.status(503).json({
        error: ContactErrorCode.CONTACT_UNAVAILABLE,
        message: CONTACT_UNAVAILABLE_MESSAGE,
      });
    }
  });

  return router;
}

const defaultVerifier = new CloudflareTurnstileVerifier({
  secretKey: resolveTurnstileSecretKey(config),
  expectedHostname: extractHostname(config.APP_ORIGIN),
  enforceHostname: config.NODE_ENV === 'production',
});

const defaultContactService = new ContactService({
  verifier: defaultVerifier,
  queue: bullMqContactEmailQueue,
});

export const contactRouter = createContactRouter({
  contactService: defaultContactService,
});
