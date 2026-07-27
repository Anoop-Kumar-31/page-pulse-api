# 🔍 Page Pulse

> Production-grade URL audit microservice — built for correctness, resilience, and observability.

[![CI](https://github.com/Anoop-Kumar-31/page-pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/Anoop-Kumar-31/page-pulse/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [API Contract](#api-contract)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [Running Tests](#running-tests)
- [Deployment](#deployment)
- [Design Decisions](#design-decisions)

---

## Overview

Page Pulse accepts a URL and returns a structured SEO and page-quality audit:

- Title, meta description, meta keywords
- Heading counts (H1 separately)
- Image count and broken image detection
- Internal vs. external link counts
- Word count, viewport tag, Open Graph presence
- Load time, HTTP status code, content type

---

## Architecture

```
               Client
                 │
                 ▼
           Express Server
                  │
       ┌──────────┴──────────┐
       │                     │
    Rate Limiter        Request ID
(per-IP,100/15min)       (UUIDv4)
       │                     │
       └──────────┬──────────┘
                  ▼
            Zod Validation
                  |
                  ▼
            Audit Controller
                  |
                  ▼
            Cache Service
   (node-cache, configurable TTL)
            ┌─────┴─────┐
            │     ?     │
            │           │   
            │           │
      Cache Hit    Cache Miss
            │           │
            │           ▼
            │     Concurrency Gate (p-limit)
            │           │
            │           ▼
            │     Audit Service
            │           │
            │           ▼
            │    Axios (timeout enforced)
            │           │
            │           ▼
            │      Cheerio HTML Parser
            │           │
            └─────┬─────┘
                  ▼
            Store in Cache
                  |
                  ▼
      Structured JSON Response
                  |
                  ▼
        Pino Structured Logging
```

### Folder Structure

```
src/
  app.ts                 — Express app factory
  server.ts              — Entry point + graceful shutdown
  config/
    env.ts               — Centralised, validated config
  types/
    index.ts             — Shared interfaces
    errors.ts            — Custom error hierarchy
  validators/
    audit.validator.ts   — Zod schema
  middleware/
    requestId.ts         — UUID per request
    rateLimit.ts         — Per-IP rate limiting
    validation.ts        — Zod body validation
    errorHandler.ts      — Central error handler
  controllers/
    audit.controller.ts  — HTTP layer only
  services/
    audit.service.ts     — Business logic + concurrency
    cache.service.ts     — Cache abstraction
  utils/
    fetchPage.ts         — Axios with timeout
    logger.ts            — Pino singleton

tests/
  unit/                  — Validator, cache, error classes
  integration/           — Full request flow (nock)

.github/workflows/
  ci.yml                 — GitHub Actions CI
```

---

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node.js + TypeScript | Type safety, industry standard |
| Framework | Express | Stable, lightweight, minimal abstraction |
| Validation | Zod | Type inference + runtime validation, no duplicate types |
| HTTP Client | Axios | Mature, enforces timeout, interceptors |
| HTML Parser | Cheerio | Fast, lightweight server-side DOM |
| Cache | node-cache | TTL support, clones, swap-friendly interface |
| Rate Limiting | express-rate-limit | Production-tested, RFC 6585 headers |
| Logging | Pino | ~5× faster than Winston, NDJSON output |
| Request IDs | uuid | Distributed trace correlation |
| Testing | Jest + Supertest + nock | Standard, isolated, no live network |
| CI | GitHub Actions | Industry standard, matrix builds |
| Deployment | Render | Free tier, HTTPS, SIGTERM support |

---

## API Contract

### `POST /audit`

Audits a URL and returns SEO / page-quality data.

**Request**

```http
POST /audit
Content-Type: application/json
X-Request-ID: optional-trace-id   (honoured if provided)

{
  "url": "https://example.com"
}
```

**Success Response — 200**

```json
{
  "success": true,
  "requestId": "3db33bca-1234-5678-abcd-ef0123456789",
  "cached": false,
  "data": {
    "url": "https://example.com",
    "title": "Example Domain",
    "metaDescription": "This domain is for use in illustrative examples.",
    "metaKeywords": "",
    "canonicalUrl": "https://example.com/",
    "h1Count": 1,
    "headingCount": 1,
    "imageCount": 0,
    "brokenImages": 0,
    "internalLinks": 0,
    "externalLinks": 1,
    "wordCount": 42,
    "hasViewport": false,
    "hasOpenGraph": false,
    "loadTimeMs": 315,
    "statusCode": 200,
    "contentType": "text/html; charset=UTF-8",
    "auditedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

**Error Responses**

| Scenario | HTTP | `error.code` |
|---|---|---|
| Missing / invalid URL | 422 | `VALIDATION_ERROR` |
| Target URL timed out | 504 | `TIMEOUT` |
| Target URL unreachable | 502 | `FETCH_ERROR` |
| Rate limit exceeded | 429 | `RATE_LIMIT_EXCEEDED` |
| Server overloaded | 503 | `TOO_MANY_CONCURRENT_REQUESTS` |
| Unexpected server error | 500 | `INTERNAL_ERROR` |

```json
{
  "success": false,
  "requestId": "xyz123",
  "error": {
    "code": "TIMEOUT",
    "message": "Fetching https://slow-site.com exceeded the configured timeout"
  }
}
```

**Response Headers**

| Header | Description |
|---|---|
| `X-Request-ID` | Echoes back the request trace ID |
| `RateLimit-Limit` | Max requests allowed in the window |
| `RateLimit-Remaining` | Remaining requests in the current window |
| `RateLimit-Reset` | Seconds until the window resets |

---

### `GET /health`

Liveness/readiness check for hosting platforms.

**Response — 200**

```json
{
  "success": true,
  "requestId": "...",
  "cached": false,
  "data": {
    "status": "ok",
    "version": "1.0.0",
    "uptime": 3600,
    "timestamp": "2024-01-15T10:30:00.000Z",
    "cache": {
      "keys": 12,
      "ttlSeconds": 300
    }
  }
}
```

---

## Quick Start

### Prerequisites

- Node.js ≥ 18
- npm ≥ 9

### Installation

```bash
# 1. Clone the repo
git clone https://github.com/YOUR_USERNAME/page-pulse.git
cd page-pulse

# 2. Install dependencies
npm install

# 3. Copy and configure environment
cp .env.example .env
# Edit .env as needed

# 4. Start the development server
npm run dev
```

The API will be available at `http://localhost:3000`.

### Example Request

```bash
curl -X POST http://localhost:3000/audit \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP server port |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `CACHE_TTL` | `300` | Cache TTL in **seconds** (the configurable window) |
| `REQUEST_TIMEOUT` | `8000` | Outbound HTTP timeout in **milliseconds** |
| `CONCURRENCY_LIMIT` | `10` | Max simultaneous outbound audits |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window in ms (default 15 min) |
| `RATE_LIMIT_MAX` | `100` | Max requests per IP per window |
| `LOG_LEVEL` | `info` | Pino log level (`trace` \| `debug` \| `info` \| `warn` \| `error` \| `silent`) |

---

## Running Tests

```bash
# Run all tests (unit + integration) with coverage
npm test

# Watch mode
npm run test:watch

# Type-check only
npm run typecheck

# Lint only
npm run lint
```

Coverage threshold is set at **80%** for branches, functions, lines, and statements.

---

## Deployment

### Render (recommended — free HTTPS)

1. Push to GitHub.
2. Create a new **Web Service** on [render.com](https://render.com).
3. Set **Build Command**: `npm ci && npm run build`
4. Set **Start Command**: `npm start`
5. Add environment variables from the table above.

Render automatically sends `SIGTERM` on deploys — the graceful shutdown handler ensures in-flight requests complete before the process exits.

### Railway

1. Connect your GitHub repo.
2. Set the same environment variables.
3. Railway auto-detects Node and runs `npm start`.

---

## Design Decisions

### Why the app factory pattern (`createApp()`)?

Exporting a factory instead of a singleton lets integration tests spin up isolated app instances without starting a real port. It's also the first step toward dependency injection.

### Why Zod over manual validation?

Zod infers the TypeScript type from the schema — no duplicate `interface AuditRequest` definition. `safeParse` returns a discriminated union, so the validator and error-handler paths are type-safe without any casting.

### Why p-limit over a queue?

This is a synchronous API — callers block waiting for a response. A queue is for background/async jobs. p-limit is a lightweight semaphore that keeps the active slot count bounded without the overhead of a full job queue.

### Why node-cache and not Redis?

For a single-instance deployment, node-cache provides TTL, GC sweeps, and clone-on-get with zero infrastructure. The `CacheService` class wraps it behind a clean interface, so swapping in Redis requires changing only the implementation file — no callers change.

### Why nock in tests instead of Jest mocks?

nock intercepts at the Node.js `http` module level, which means Axios timeout behaviour is also exercised. Jest `jest.mock('axios')` bypasses the timeout logic entirely, giving false confidence.

### Graceful shutdown

Hosting platforms (Render, K8s) send `SIGTERM` before killing a process. Without a shutdown handler, in-flight requests are aborted mid-response. The handler closes the server (stops accepting new connections), waits up to 10 seconds for active requests to drain, then exits cleanly.
