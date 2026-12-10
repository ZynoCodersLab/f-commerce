import { Request, Response, Router } from 'express';
import type { ZodError } from 'zod';
import { AuthService } from '../../application/services/auth.service.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { config } from '../../infrastructure/config.js';
import {
  RegisterSchema,
  LoginSchema,
  OAuthLoginSchema,
  UpdateOwnNameSchema,
} from '@f-commerce/contracts';
import { nameUpdateRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { DrizzleAuthRepository } from '../../infrastructure/database/drizzle/repositories/auth.repository.js';
import { DuplicateEmailError, UnauthorizedError, NotFoundError } from '../../domain/errors.js';
import { sendInternalError } from './internal-error.js';
import { passwordResetRouter } from './password-reset.controller.js';
import { setRefreshCookie } from './refresh-cookie.js';

export const authRouter = Router();

authRouter.use('/password-reset', passwordResetRouter);

// Instantiate repository and service (simple DI for now)
const authRepository = new DrizzleAuthRepository();
const authService = new AuthService(authRepository);

function extractValidationPayload(error: ZodError): {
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

authRouter.post('/register', async (req: Request, res: Response) => {
  try {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      const { message, fields } = extractValidationPayload(parsed.error);
      res.status(400).json({
        error: 'Invalid input',
        message,
        fields,
        details: parsed.error.format(),
      });
      return;
    }
    const { email, password, name, businessName } = parsed.data;
    const tokens = await authService.register(email, password, name, businessName);

    // Extract businessId from the access token payload
    let businessId: string | undefined;
    try {
      const payload = tokens.accessToken.split('.')[1];
      if (payload) {
        businessId = JSON.parse(Buffer.from(payload, 'base64').toString()).memberships?.[0]
          ?.businessId;
      }
    } catch {
      // Token decode failed, leave businessId undefined
    }

    setRefreshCookie(res, tokens.refreshToken);
    res.status(201).json({ accessToken: tokens.accessToken, businessId });
  } catch (error) {
    if (error instanceof DuplicateEmailError) {
      res.status(409).json({ error: error.message });
    } else {
      sendInternalError(res, error);
    }
  }
});

authRouter.post('/login', async (req: Request, res: Response) => {
  try {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input', details: parsed.error.format() });
      return;
    }
    const { email, password } = parsed.data;
    const tokens = await authService.login(email, password);

    // Extract businessId from the access token payload
    let businessId: string | undefined;
    try {
      const payload = tokens.accessToken.split('.')[1];
      if (payload) {
        businessId = JSON.parse(Buffer.from(payload, 'base64').toString()).memberships?.[0]
          ?.businessId;
      }
    } catch {
      // Token decode failed, leave businessId undefined
    }

    setRefreshCookie(res, tokens.refreshToken);
    res.status(200).json({ accessToken: tokens.accessToken, businessId });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      res.status(401).json({ error: error.message });
    } else {
      sendInternalError(res, error);
    }
  }
});

authRouter.post('/oauth/:provider', async (req: Request, res: Response) => {
  try {
    if (config.NODE_ENV === 'production') {
      res.status(501).json({ error: 'OAuth mock login is disabled in production' });
      return;
    }

    const provider = req.params.provider as string;
    const parsed = OAuthLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input', details: parsed.error.format() });
      return;
    }
    const { email, name, providerId } = parsed.data;

    const tokens = await authService.oauthLogin(email, name, provider, providerId);

    // Extract businessId from the access token payload
    let businessId: string | undefined;
    try {
      const payload = tokens.accessToken.split('.')[1];
      if (payload) {
        businessId = JSON.parse(Buffer.from(payload, 'base64').toString()).memberships?.[0]
          ?.businessId;
      }
    } catch {
      // Token decode failed, leave businessId undefined
    }

    setRefreshCookie(res, tokens.refreshToken);
    res.status(200).json({ accessToken: tokens.accessToken, businessId });
  } catch (error) {
    // Two first time OAuth logins for one address race the unique constraint, so
    // the service turns the violation into DuplicateEmailError (409, like
    // register) instead of a generic 500.
    if (error instanceof DuplicateEmailError) {
      res.status(409).json({ error: error.message });
    } else if (error instanceof UnauthorizedError) {
      res.status(401).json({ error: error.message });
    } else {
      sendInternalError(res, error);
    }
  }
});

authRouter.post('/refresh', async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken) {
      res.status(400).json({ error: 'No refresh token provided' });
      return;
    }

    const tokens = await authService.refresh(refreshToken);
    setRefreshCookie(res, tokens.refreshToken);
    res.status(200).json({ accessToken: tokens.accessToken });
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof NotFoundError) {
      res.status(401).json({ error: error.message });
    } else {
      sendInternalError(res, error);
    }
  }
});

authRouter.post('/logout', async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (refreshToken) {
      await authService.logout(refreshToken);
      res.clearCookie('refreshToken');
    }
    res.status(200).json({ success: true });
  } catch (error) {
    sendInternalError(res, error);
  }
});

authRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const profile = await authService.getProfile(userId);
    res.status(200).json(profile);
  } catch (error) {
    if (error instanceof NotFoundError) {
      res.status(404).json({ error: error.message });
    } else {
      sendInternalError(res, error);
    }
  }
});

authRouter.patch(
  '/me/name',
  requireAuth,
  nameUpdateRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const parsed = UpdateOwnNameSchema.safeParse(req.body);
      if (!parsed.success) {
        const { message, fields } = extractValidationPayload(parsed.error);
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message,
          fields,
        });
        return;
      }

      const updated = await authService.updateOwnName(userId, parsed.data.name);
      res.status(200).json(updated);
    } catch (error) {
      if (error instanceof NotFoundError) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'User not found' });
      } else {
        sendInternalError(res, error);
      }
    }
  },
);
