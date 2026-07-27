import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { ApiError } from '../types/errors';
import { ErrorResponse } from '../types';
import logger from '../utils/logger';

/**
 * Centralised error handling middleware.
 *
 * Express identifies error handlers by their 4-parameter signature.
 * ALL thrown errors (from controllers, services, etc.) bubble up here via
 * `next(err)`, giving us a single place to:
 * - Normalise error shape.
 * - Log with request context.
 * - Choose the correct HTTP status code.
 *
 * This eliminates repetitive try/catch blocks inside every controller.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'unknown';

  // ── Known application error ───────────────────────────────────────────────
  if (err instanceof ApiError) {
    logger.warn(
      { requestId, code: err.code, message: err.message, statusCode: err.statusCode },
      'application error',
    );
    const body: ErrorResponse = {
      success: false,
      requestId,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  // ── Zod validation error (should be caught in the validation middleware,
  //    but this is a safety net) ─────────────────────────────────────────────
  if (err instanceof ZodError) {
    logger.warn({ requestId, issues: err.issues }, 'unhandled zod validation error');
    const body: ErrorResponse = {
      success: false,
      requestId,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: err.flatten().fieldErrors,
      },
    };
    res.status(422).json(body);
    return;
  }

  // ── Unknown / unexpected error ────────────────────────────────────────────
  logger.error(
    { requestId, err },
    'unhandled error',
  );
  const body: ErrorResponse = {
    success: false,
    requestId,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Please try again later.',
    },
  };
  res.status(500).json(body);
}
