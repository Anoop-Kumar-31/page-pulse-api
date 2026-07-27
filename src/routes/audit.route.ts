import { Router } from 'express';
import { auditController, healthController } from '../controllers/audit.controller';
import { validateAuditRequest } from '../middleware/validation';
import { rateLimitMiddleware } from '../middleware/rateLimit';

const router = Router();

/**
 * POST /audit
 *
 * Middleware chain (applied left to right):
 *   1. rateLimitMiddleware   — per-IP rate limiting
 *   2. validateAuditRequest  — Zod body validation
 *   3. auditController       — business logic + response
 */
router.post(
  '/audit',
  rateLimitMiddleware,
  validateAuditRequest,
  auditController,
);

/**
 * GET /health
 *
 * Lightweight health check — no rate limiting or heavy middleware.
 */
router.get('/health', healthController);

export default router;
