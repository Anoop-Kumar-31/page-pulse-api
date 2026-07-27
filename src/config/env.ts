import dotenv from 'dotenv';
// Only load .env files when running locally. In CI and production, env vars
// are injected directly by the platform — dotenv is a no-op but avoids noise.
dotenv.config();

function requirePositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const val = parseInt(raw, 10);
  if (isNaN(val) || val <= 0) {
    throw new Error(`Environment variable ${name} must be a positive integer, got: ${raw}`);
  }
  return val;
}

function requireEnum<T extends string>(
  name: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = process.env[name] as T | undefined;
  if (!raw) return fallback;
  if (!allowed.includes(raw)) {
    throw new Error(`Environment variable ${name} must be one of [${allowed.join(', ')}], got: ${raw}`);
  }
  return raw;
}

export const config = {
  port: requirePositiveInt('PORT', 3000),
  nodeEnv: requireEnum(
    'NODE_ENV',
    ['development', 'test', 'production'] as const,
    'development',
  ),
  cacheTtlSeconds: requirePositiveInt('CACHE_TTL', 300),
  requestTimeoutMs: requirePositiveInt('REQUEST_TIMEOUT', 8000),
  concurrencyLimit: requirePositiveInt('CONCURRENCY_LIMIT', 10),
  rateLimitWindowMs: requirePositiveInt('RATE_LIMIT_WINDOW_MS', 900_000),
  rateLimitMax: requirePositiveInt('RATE_LIMIT_MAX', 100),
  logLevel: requireEnum(
    'LOG_LEVEL',
    ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const,
    'info',
  ),
} as const;

export type Config = typeof config;
