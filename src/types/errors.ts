import { ErrorCode } from '.';

/**
 * Base application error class.
 *
 * Extending Error lets us use `instanceof ApiError` guards throughout
 * the codebase and attach structured metadata the error handler can read.
 *
 * The class hierarchy (ApiError → ValidationError, TimeoutError, …) means
 * callers can catch the base type OR a specific subtype depending on how
 * much granularity they need.
 */
export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode: number,
    code: ErrorCode,
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    // Restores the correct prototype chain in compiled JS.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends ApiError {
  constructor(message: string, details?: unknown) {
    super(message, 422, 'VALIDATION_ERROR', details);
    this.name = 'ValidationError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class TimeoutError extends ApiError {
  constructor(url: string) {
    super(`Fetching ${url} exceeded the configured timeout`, 504, 'TIMEOUT');
    this.name = 'TimeoutError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class FetchError extends ApiError {
  constructor(message: string) {
    super(message, 502, 'FETCH_ERROR');
    this.name = 'FetchError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ConcurrencyError extends ApiError {
  constructor() {
    super(
      'Server is under heavy load. Please retry in a moment.',
      503,
      'TOO_MANY_CONCURRENT_REQUESTS',
    );
    this.name = 'ConcurrencyError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
