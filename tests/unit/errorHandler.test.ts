/**
 * Unit tests for the centralised error handler middleware.
 *
 * We mount the handler in a minimal Express app and drive it with
 * supertest so we exercise it at the HTTP level without needing the
 * full application stack.
 */
import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { errorHandler } from '../../src/middleware/errorHandler';
import { requestIdMiddleware } from '../../src/middleware/requestId';
import {
  ApiError,
  ValidationError,
  TimeoutError,
  FetchError,
  ConcurrencyError,
} from '../../src/types/errors';
import { z } from 'zod';

function buildApp(throwFn: (req: Request, res: Response, next: NextFunction) => void): express.Application {
  const app = express();
  app.use(requestIdMiddleware);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.get('/test', (req, _res, next) => {
    try {
      throwFn(req, _res, next);
    } catch (err) {
      next(err);
    }
  });
  app.use(errorHandler);
  return app;
}

describe('errorHandler middleware', () => {
  it('handles ApiError and returns the correct status + code', async () => {
    const app = buildApp(() => {
      throw new ApiError('test api error', 418, 'INTERNAL_ERROR');
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(418);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.message).toBe('test api error');
  });

  it('handles ValidationError', async () => {
    const app = buildApp(() => {
      throw new ValidationError('bad input', { url: ['invalid'] });
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual({ url: ['invalid'] });
  });

  it('handles TimeoutError', async () => {
    const app = buildApp(() => {
      throw new TimeoutError('https://example.com');
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(504);
    expect(res.body.error.code).toBe('TIMEOUT');
  });

  it('handles FetchError', async () => {
    const app = buildApp(() => {
      throw new FetchError('connection refused');
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('FETCH_ERROR');
  });

  it('handles ConcurrencyError', async () => {
    const app = buildApp(() => {
      throw new ConcurrencyError();
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('TOO_MANY_CONCURRENT_REQUESTS');
  });

  it('handles ZodError as 422 VALIDATION_ERROR', async () => {
    const app = buildApp(() => {
      // Force a ZodError by parsing bad data
      z.object({ url: z.string().url() }).parse({ url: 'bad' });
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('handles unknown errors as 500 INTERNAL_ERROR', async () => {
    const app = buildApp(() => {
      throw new Error('some unexpected crash');
    });
    const res = await request(app).get('/test');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('includes requestId in error responses', async () => {
    const app = buildApp(() => {
      throw new ApiError('test', 500, 'INTERNAL_ERROR');
    });
    const res = await request(app)
      .get('/test')
      .set('X-Request-ID', 'trace-abc-123');
    expect(res.body.requestId).toBe('trace-abc-123');
  });
});
