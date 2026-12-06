import { Router } from 'express';
import type { Request, Response } from 'express';
import type { ZodError } from 'zod';
import {
  PasswordResetConfirmSchema,
  PasswordResetErrorCode,
  PasswordResetRequestSchema,
  PasswordResetVerifySchema,
} from '@f-commerce/contracts';
import { PasswordResetService } from '../../application/services/password-reset.service.js';
import type { PasswordResetLinkJobData } from '../../application/services/password-reset-job.js';
import { logPasswordResetEvent } from '../../application/services/password-reset-logger.js';
import { DrizzlePasswordResetRepository } from '../../infrastructure/database/drizzle/repositories/password-reset.repository.js';
import {
  enqueuePasswordChangedEmail,
  enqueuePasswordResetLink,
} from '../../infrastructure/queue/password-reset-queue.js';
import { normaliseRequestIp, truncateUserAgent } from '../../domain/password-reset-token.js';
import { setPasswordResetSecurityHeaders } from '../middlewares/password-reset-rate-limit.middleware.js';
import { INTERNAL_ERROR_MESSAGE } from './internal-error.js';
import { refreshCookieOptions } from './refresh-cookie.js';

export const RESET_REQUEST_ACCEPTED_MESSAGE =
  'If an account exists for this email, we sent a link.';
export const RESET_LINK_INVALID_MESSAGE = 'This link is no longer valid.';
export const RESET_UNAVAILABLE_MESSAGE =
  'We could not send the email right now. Try again in a minute.';

export interface PasswordResetRouterDeps {
  passwordResetService: PasswordResetService;
  enqueueResetLink: (data: PasswordResetLinkJobData) => Promise<boolean>;
  now?: () => Date;
}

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

function sendSafeInternalError(req: Request, res: Response, error: unknown): void {
  const name = error instanceof Error ? error.name : 'UnknownError';
  console.error(`Unhandled ${req.method} ${req.baseUrl}${req.path} error (${name})`);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: INTERNAL_ERROR_MESSAGE });
}

export function createPasswordResetRouter(deps: PasswordResetRouterDeps): Router {
  const router = Router();
  const now = deps.now ?? (() => new Date());

  // Set AC-15 headers on every response from this router, including 503 and 500.
  router.use(setPasswordResetSecurityHeaders);

  router.post('/request', async (req: Request, res: Response) => {
    try {
      const parsed = PasswordResetRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const { message, fields } = extractFields(parsed.error);
        res.status(400).json({
          error: PasswordResetErrorCode.VALIDATION_ERROR,
          message,
          fields,
        });
        return;
      }

      const queued = await deps.enqueueResetLink({
        kind: 'RESET_LINK',
        email: parsed.data.email,
        requestIp: normaliseRequestIp(req.ip),
        requestUserAgent: truncateUserAgent(req.get('user-agent')),
        requestedAt: now().toISOString(),
      });

      if (!queued) {
        logPasswordResetEvent(
          'password_reset.send_failed',
          {
            reason: 'QUEUE_UNAVAILABLE',
            errorCode: PasswordResetErrorCode.PASSWORD_RESET_UNAVAILABLE,
          },
          now(),
        );
        res.status(503).json({
          error: PasswordResetErrorCode.PASSWORD_RESET_UNAVAILABLE,
          message: RESET_UNAVAILABLE_MESSAGE,
        });
        return;
      }

      logPasswordResetEvent('password_reset.requested', {}, now());
      res.status(202).json({ message: RESET_REQUEST_ACCEPTED_MESSAGE });
    } catch (error) {
      sendSafeInternalError(req, res, error);
    }
  });

  router.post('/verify', async (req: Request, res: Response) => {
    try {
      const parsed = PasswordResetVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        logPasswordResetEvent(
          'password_reset.rejected',
          { endpoint: 'verify', reason: 'MALFORMED_TOKEN' },
          now(),
        );
        res.status(400).json({
          error: PasswordResetErrorCode.RESET_LINK_INVALID,
          message: RESET_LINK_INVALID_MESSAGE,
        });
        return;
      }

      const result = await deps.passwordResetService.verify(parsed.data.token);
      if (!result.ok) {
        logPasswordResetEvent(
          'password_reset.rejected',
          {
            endpoint: 'verify',
            userId: result.userId,
            tokenId: result.tokenId,
            reason: result.reason,
          },
          now(),
        );
        res.status(400).json({
          error: PasswordResetErrorCode.RESET_LINK_INVALID,
          message: RESET_LINK_INVALID_MESSAGE,
        });
        return;
      }

      res.status(200).json(result.data);
    } catch (error) {
      sendSafeInternalError(req, res, error);
    }
  });

  router.post('/confirm', async (req: Request, res: Response) => {
    try {
      const parsed = PasswordResetConfirmSchema.safeParse(req.body);
      if (!parsed.success) {
        // Password validation runs first so a bad password reports a field error
        // before the token is checked; a bad token is never a field error.
        const passwordIssue = parsed.error.issues.find((issue) => issue.path[0] === 'password');
        if (passwordIssue) {
          res.status(400).json({
            error: PasswordResetErrorCode.VALIDATION_ERROR,
            message: passwordIssue.message,
            fields: { password: passwordIssue.message },
          });
          return;
        }

        const tokenIssue = parsed.error.issues.find((issue) => issue.path[0] === 'token');
        if (tokenIssue) {
          logPasswordResetEvent(
            'password_reset.rejected',
            { endpoint: 'confirm', reason: 'MALFORMED_TOKEN' },
            now(),
          );
          res.status(400).json({
            error: PasswordResetErrorCode.RESET_LINK_INVALID,
            message: RESET_LINK_INVALID_MESSAGE,
          });
          return;
        }

        res.status(400).json({
          error: PasswordResetErrorCode.VALIDATION_ERROR,
          message: parsed.error.issues[0]?.message || 'Invalid input',
        });
        return;
      }

      const result = await deps.passwordResetService.confirm({
        token: parsed.data.token,
        password: parsed.data.password,
        ip: normaliseRequestIp(req.ip),
        userAgent: truncateUserAgent(req.get('user-agent')),
      });

      if (!result.ok) {
        logPasswordResetEvent(
          'password_reset.rejected',
          {
            endpoint: 'confirm',
            userId: result.userId,
            tokenId: result.tokenId,
            reason: result.reason,
          },
          now(),
        );
        res.status(400).json({
          error: PasswordResetErrorCode.RESET_LINK_INVALID,
          message: RESET_LINK_INVALID_MESSAGE,
        });
        return;
      }

      res.clearCookie('refreshToken', refreshCookieOptions);
      logPasswordResetEvent(
        'password_reset.completed',
        { userId: result.userId, tokenId: result.tokenId },
        now(),
      );
      res.status(200).json({ success: true });
    } catch (error) {
      sendSafeInternalError(req, res, error);
    }
  });

  return router;
}

const defaultRepository = new DrizzlePasswordResetRepository();
const defaultService = new PasswordResetService({
  passwordResetRepository: defaultRepository,
  enqueuePasswordChanged: enqueuePasswordChangedEmail,
});

export const passwordResetRouter = createPasswordResetRouter({
  passwordResetService: defaultService,
  enqueueResetLink: enqueuePasswordResetLink,
});
