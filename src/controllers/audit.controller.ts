import { Request, Response, NextFunction } from 'express';
import { auditUrl } from '../services/audit.service';
import { cacheService } from '../services/cache.service';
import { config } from '../config/env';
import { SuccessResponse, HealthData } from '../types';
import logger from '../utils/logger';

/**
 * POST /audit
 *
 * At this point the request has already passed:
 *   ✓ Rate limiter
 *   ✓ Request ID middleware
 *   ✓ Body validation
 *
 * The controller is intentionally thin — it delegates all business logic to
 * auditService and only handles HTTP concerns (reading the request, sending
 * the response, delegating errors via next()).
 */
export async function auditController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { url } = req.body as { url: string };
    const requestId = req.requestId;

    logger.info({ requestId, url }, 'audit requested');

    const start = Date.now();
    const { data, cached } = await auditUrl(url);
    const processingMs = Date.now() - start;

    logger.info(
      { requestId, url, cached, processingMs },
      'audit completed',
    );

    const responseBody: SuccessResponse = {
      success: true,
      requestId,
      cached,
      data,
    };

    res.status(200).json(responseBody);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /health
 *
 * Returns service liveness/readiness information.
 * Used by hosting platforms (Render, Railway, K8s) for health checks.
 */
export function healthController(req: Request, res: Response): void {
  const body: SuccessResponse<HealthData> = {
    success: true,
    requestId: req.requestId,
    cached: false,
    data: {
      status: 'ok',
      version: process.env.npm_package_version ?? '1.0.0',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      cache: {
        keys: cacheService.size(),
        ttlSeconds: config.cacheTtlSeconds,
      },
    },
  };
  res.status(200).json(body);
}
