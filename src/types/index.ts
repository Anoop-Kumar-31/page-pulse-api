/**
 * Shared TypeScript interfaces for the Page Pulse audit service.
 *
 * Keeping types in one place ensures the entire request flow
 * (validator → controller → service → response) shares a single
 * contract with no duplicate type definitions.
 */

// ─── Audit Domain ──────────────────────────────────────────────────────────

export interface AuditData {
  url: string;
  title: string;
  metaDescription: string;
  metaKeywords: string;
  canonicalUrl: string;
  h1Count: number;
  headingCount: number;
  imageCount: number;
  brokenImages: number;
  internalLinks: number;
  externalLinks: number;
  wordCount: number;
  hasViewport: boolean;
  hasOpenGraph: boolean;
  loadTimeMs: number;
  statusCode: number;
  contentType: string;
  auditedAt: string; // ISO 8601
}

// ─── API Response Envelope ─────────────────────────────────────────────────

export interface SuccessResponse<T = AuditData> {
  success: true;
  requestId: string;
  cached: boolean;
  data: T;
}

export interface ErrorResponse {
  success: false;
  requestId: string;
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T = AuditData> = SuccessResponse<T> | ErrorResponse;

// ─── Error Codes ───────────────────────────────────────────────────────────

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'TIMEOUT'
  | 'FETCH_ERROR'
  | 'RATE_LIMIT_EXCEEDED'
  | 'TOO_MANY_CONCURRENT_REQUESTS'
  | 'INTERNAL_ERROR';

// ─── Health Check ──────────────────────────────────────────────────────────

export interface HealthData {
  status: 'ok';
  version: string;
  uptime: number;
  timestamp: string;
  cache: {
    keys: number;
    ttlSeconds: number;
  };
}
