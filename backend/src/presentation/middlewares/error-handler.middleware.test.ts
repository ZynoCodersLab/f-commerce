import { inspect } from 'node:util';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { handleUnhandledError } from './error-handler.middleware.js';
import { setPasswordResetSecurityHeaders } from './password-reset-rate-limit.middleware.js';
import { INTERNAL_ERROR_MESSAGE } from '../controllers/internal-error.js';

function createResponse(headersSent = false) {
  const res = {
    headersSent,
    req: { method: 'GET', path: '/api/team' },
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  return res;
}

describe('handleUnhandledError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // A forwarded failure must reach the client as JSON, not Express's HTML page.
  it('answers with the shared JSON internal error envelope', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = createResponse();
    const next = vi.fn();

    handleUnhandledError(
      new Error('connection lost'),
      {} as Request,
      res as unknown as Response,
      next as NextFunction,
    );

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: 'INTERNAL_ERROR',
      message: INTERNAL_ERROR_MESSAGE,
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('defers to the default handler when the response already started', () => {
    const res = createResponse(true);
    const next = vi.fn();
    const failure = new Error('late');

    handleUnhandledError(failure, {} as Request, res as unknown as Response, next as NextFunction);

    expect(next).toHaveBeenCalledWith(failure);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('sanitizes malformed JSON errors on password reset routes without logging email, token, or password', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const app = express();
    app.use('/api/auth/password-reset', setPasswordResetSecurityHeaders);
    app.use(express.json());
    app.use(handleUnhandledError);

    const secretEmail = 'secret-marker-email@example.com';
    const secretToken = 'secret-marker-token-value-1234567890';
    const secretPassword = 'secret-marker-password-987654321';

    const requestRes = await request(app)
      .post('/api/auth/password-reset/request')
      .set('Content-Type', 'application/json')
      .send(`{"email":"${secretEmail}"`);

    expect(requestRes.status).toBe(400);
    expect(requestRes.body).toEqual({
      error: 'VALIDATION_ERROR',
      message: 'Invalid JSON request body.',
    });
    expect(requestRes.headers['cache-control']).toBe('no-store');
    expect(requestRes.headers['referrer-policy']).toBe('no-referrer');
    expect(requestRes.headers['x-robots-tag']).toBe('noindex');

    const confirmRes = await request(app)
      .post('/api/auth/password-reset/confirm')
      .set('Content-Type', 'application/json')
      .send(`{"token":"${secretToken}","password":"${secretPassword}"`);

    expect(confirmRes.status).toBe(400);
    expect(confirmRes.body).toEqual({
      error: 'VALIDATION_ERROR',
      message: 'Invalid JSON request body.',
    });
    expect(confirmRes.headers['cache-control']).toBe('no-store');
    expect(confirmRes.headers['referrer-policy']).toBe('no-referrer');
    expect(confirmRes.headers['x-robots-tag']).toBe('noindex');

    const allLogged = [...errorSpy.mock.calls, ...warnSpy.mock.calls]
      .flat()
      .map((entry) => inspect(entry, { depth: 4, showHidden: false }))
      .join('\n');

    expect(allLogged).not.toContain(secretEmail);
    expect(allLogged).not.toContain(secretToken);
    expect(allLogged).not.toContain(secretPassword);
  });

  it('sanitizes oversized JSON body errors without logging payload secrets', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = {
      headersSent: false,
      req: { method: 'POST', path: '/api/auth/password-reset/confirm' },
      status: vi.fn(),
      json: vi.fn(),
    };
    res.status.mockReturnValue(res);

    const secret = 'oversized-secret-password-marker';
    const largeError = Object.assign(new Error('request entity too large'), {
      type: 'entity.too.large',
      status: 413,
      body: `{"password":"${secret}"}`,
    });

    handleUnhandledError(
      largeError,
      { method: 'POST', path: '/api/auth/password-reset/confirm' } as Request,
      res as unknown as Response,
      vi.fn() as NextFunction,
    );

    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith({
      error: 'VALIDATION_ERROR',
      message: 'Request body is too large.',
    });

    const allLogged = [...errorSpy.mock.calls, ...warnSpy.mock.calls]
      .flat()
      .map((entry) => inspect(entry, { depth: 4, showHidden: false }))
      .join('\n');
    expect(allLogged).not.toContain(secret);
  });
});
