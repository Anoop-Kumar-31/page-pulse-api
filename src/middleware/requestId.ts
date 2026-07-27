import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

/**
 * Assigns a unique UUID to every incoming request.
 *
 * If the caller already provides an X-Request-ID header (e.g. an upstream
 * API gateway), we honour it — this preserves distributed trace correlation.
 * Otherwise we generate a fresh v4 UUID.
 *
 * The ID is:
 * - Written to `req.requestId` (available to controllers).
 * - Echoed back in the X-Request-ID response header (so clients can
 *   correlate their request with server logs).
 */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && incomingId.length > 0
      ? incomingId
      : uuidv4();

  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);

  next();
}
