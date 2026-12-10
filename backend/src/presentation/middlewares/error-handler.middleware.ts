import type { ErrorRequestHandler } from 'express';
import { sendInternalError } from '../controllers/internal-error.js';

interface BodyParserError {
  status?: number;
  statusCode?: number;
  type?: string;
  body?: unknown;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as BodyParserError;
  if (candidate.type === 'entity.parse.failed' || candidate.type === 'entity.too.large') {
    return true;
  }
  return 'body' in candidate && (candidate.status === 400 || candidate.statusCode === 400);
}

/**
 * Terminal error handler. A route or middleware that forwards a failure with
 * next(error) lands here, so it answers with the same JSON envelope as every
 * other error instead of Express's default HTML page.
 */
export const handleUnhandledError: ErrorRequestHandler = (error, req, res, next) => {
  // The response already started, so the only safe move is the default handler,
  // which closes the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  // Body parser SyntaxErrors carry the raw request text on `error.body` (and
  // V8 error messages can echo tokens/passwords), so never pass the error
  // object to the shared logger (spec 0014 AC-4, AC-16).
  if (isBodyParserError(error)) {
    const method = req.method || res.req?.method || 'UNKNOWN';
    const path = req.path || res.req?.path || 'unknown';
    if (error.type === 'entity.too.large' || error.status === 413 || error.statusCode === 413) {
      console.warn(`Rejected oversized JSON body on ${method} ${path}`);
      res.status(413).json({
        error: 'VALIDATION_ERROR',
        message: 'Request body is too large.',
      });
      return;
    }

    console.warn(`Rejected malformed JSON body on ${method} ${path}`);
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid JSON request body.',
    });
    return;
  }

  sendInternalError(res, error);
};
