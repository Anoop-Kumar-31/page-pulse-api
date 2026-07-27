import express, { Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import { requestIdMiddleware } from './middleware/requestId';
import { errorHandler } from './middleware/errorHandler';
import auditRouter from './routes/audit.route';
import logger from './utils/logger';

/**
 * Creates and configures the Express application.
 *
 * Exporting the factory function (rather than the app instance) makes it
 * easy to create isolated app instances in integration tests without starting
 * a real server.
 *
 * Middleware order matters:
 *   1. helmet  — security headers first, before anything else runs
 *   2. cors    — handle preflight OPTIONS before body parsing
 *   3. requestId — attach ID before any logging fires
 *   4. compression — compress before json parser reads body
 *   5. json / urlencoded — body parsing
 *   6. routes
 *   7. 404 handler
 *   8. error handler (must be last, 4-param signature)
 */
export function createApp(): express.Application {
  const app = express();

  // ── Security headers (helmet) ─────────────────────────────────────────────
  app.use(helmet());

  // ── CORS ──────────────────────────────────────────────────────────────────
  app.use(
    cors({
      origin: process.env.ALLOWED_ORIGINS?.split(',') ?? '*',
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
      exposedHeaders: ['X-Request-ID', 'RateLimit-Limit', 'RateLimit-Remaining'],
    }),
  );

  // ── Request ID ────────────────────────────────────────────────────────────
  app.use(requestIdMiddleware);

  // ── Compression ───────────────────────────────────────────────────────────
  app.use(compression());

  // ── Body parsing ──────────────────────────────────────────────────────────
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false }));

  // ── Request logging (structured, per-request, with requestId) ────────────
  app.use((req: Request, _res, next) => {
    logger.info(
      { requestId: req.requestId, method: req.method, path: req.path },
      'incoming request',
    );
    next();
  });

  // ── Routes ────────────────────────────────────────────────────────────────
  app.use('/', auditRouter);

  // ── 404 ───────────────────────────────────────────────────────────────────
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  // ── Centralised error handler (MUST be last) ──────────────────────────────
  app.use(errorHandler);

  return app;
}
