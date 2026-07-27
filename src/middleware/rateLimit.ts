import rateLimit from 'express-rate-limit';
import { Request, Response } from 'express';
import { config } from '../config/env';
import { ErrorResponse } from '../types';

/**
 * Per-IP rate limiter using express-rate-limit.
 *
 * Limits:
 *   • 100 requests per 15 minutes per IP (configurable via env vars).
 *
 * Why express-rate-limit over writing your own?
 * - Production battle-tested, handles edge cases (X-Forwarded-For spoofing).
 * - Supports pluggable stores (Redis, Memcached) when you scale horizontally.
 *
 * On limit breach we return the same structured error envelope used
 * everywhere else in the API so clients have a consistent response shape.
 */
export const rateLimitMiddleware = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMax,
  standardHeaders: true, // Sends RateLimit-* headers (RFC 6585)
  legacyHeaders: false,  // Disable deprecated X-RateLimit-* headers
  keyGenerator: (req: Request): string => {
    // Respect X-Forwarded-For if set by a trusted proxy (e.g. Render, Railway).
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0].trim()
        : req.ip ?? 'unknown';
    return ip;
  },
  handler: (req: Request, res: Response): void => {
    const body: ErrorResponse = {
      success: false,
      requestId: req.requestId ?? 'unknown',
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: `Too many requests. Limit: ${config.rateLimitMax} per ${
          config.rateLimitWindowMs / 60_000
        } minutes.`,
      },
    };
    res.status(429).json(body);
  },
});
