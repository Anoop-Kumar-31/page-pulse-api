import { Request, Response, NextFunction } from 'express';
import { auditRequestSchema } from '../validators/audit.validator';
import { ValidationError } from '../types/errors';

/**
 * Request body validation middleware using the Zod schema.
 *
 * Placing validation in middleware (rather than the controller) keeps the
 * controller focused purely on the happy path: by the time a request reaches
 * the controller we are guaranteed the body is valid.
 *
 * On failure we throw a ValidationError which is caught by errorHandler.ts,
 * so the controller never sees invalid input.
 */
export function validateAuditRequest(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const result = auditRequestSchema.safeParse(req.body);

  if (!result.success) {
    const fieldErrors = result.error.flatten().fieldErrors;
    throw new ValidationError('Invalid request body', fieldErrors);
  }

  // Attach the parsed (coerced & trimmed) body back onto the request.
  req.body = result.data;
  next();
}
