/**
 * Integration tests for the Page Pulse API.
 *
 * Strategy:
 * - Use nock to intercept outgoing HTTP requests from the audit service,
 *   so tests run without network access (fast, deterministic, CI-friendly).
 * - Use supertest to drive the Express app directly (no listening port needed).
 * - Flush the cache between tests so each test is isolated.
 */

import request from 'supertest';
import nock from 'nock';
import { createApp } from '../../src/app';
import { cacheService } from '../../src/services/cache.service';

const app = createApp();

const SAMPLE_HTML = `
<!DOCTYPE html>
<html>
<head>
  <title>Test Page</title>
  <meta name="description" content="A test page description" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta property="og:title" content="Test" />
  <link rel="canonical" href="https://example.com/" />
</head>
<body>
  <h1>Main Heading</h1>
  <h2>Sub Heading</h2>
  <p>Hello world. This is a test paragraph with some words.</p>
  <img src="/image1.jpg" alt="img1" />
  <img src="/image2.jpg" alt="img2" />
  <img alt="broken" />
  <a href="/internal">Internal</a>
  <a href="https://external.com">External</a>
</body>
</html>
`;

beforeEach(() => {
  cacheService.flush();
  nock.cleanAll();
});

afterAll(() => {
  nock.cleanAll();
  nock.restore();
});

// ─── POST /audit ─────────────────────────────────────────────────────────────

describe('POST /audit', () => {
  it('returns 200 with structured audit data for a valid URL', async () => {
    nock('https://example.com').get('/').reply(200, SAMPLE_HTML, {
      'content-type': 'text/html; charset=utf-8',
    });

    const res = await request(app)
      .post('/audit')
      .send({ url: 'https://example.com/' })
      .set('Content-Type', 'application/json');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.cached).toBe(false);
    expect(res.body.requestId).toBeDefined();
    expect(res.body.data.url).toBe('https://example.com/');
    expect(res.body.data.title).toBe('Test Page');
    expect(res.body.data.metaDescription).toBe('A test page description');
    expect(res.body.data.h1Count).toBe(1);
    expect(res.body.data.headingCount).toBe(2);
    expect(res.body.data.imageCount).toBe(3);
    expect(res.body.data.brokenImages).toBe(1);
    expect(res.body.data.internalLinks).toBe(1);
    expect(res.body.data.externalLinks).toBe(1);
    expect(res.body.data.hasViewport).toBe(true);
    expect(res.body.data.hasOpenGraph).toBe(true);
    expect(res.body.data.statusCode).toBe(200);
    expect(typeof res.body.data.loadTimeMs).toBe('number');
    expect(res.body.data.auditedAt).toBeDefined();
  });

  it('includes X-Request-ID in the response header', async () => {
    nock('https://example.com').get('/').reply(200, SAMPLE_HTML, {
      'content-type': 'text/html',
    });

    const res = await request(app)
      .post('/audit')
      .send({ url: 'https://example.com/' });

    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });

  it('honours an upstream X-Request-ID header', async () => {
    nock('https://example.com').get('/').reply(200, SAMPLE_HTML, {
      'content-type': 'text/html',
    });

    const customId = 'my-trace-id-abc123';
    const res = await request(app)
      .post('/audit')
      .send({ url: 'https://example.com/' })
      .set('X-Request-ID', customId);

    expect(res.headers['x-request-id']).toBe(customId);
    expect(res.body.requestId).toBe(customId);
  });

  // ── Caching ───────────────────────────────────────────────────────────────

  it('returns cached:false on first request and cached:true on repeat', async () => {
    // Only intercept once — the second request should use the cache
    nock('https://example.com').get('/').once().reply(200, SAMPLE_HTML, {
      'content-type': 'text/html',
    });

    const first = await request(app)
      .post('/audit')
      .send({ url: 'https://example.com/' });

    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);

    const second = await request(app)
      .post('/audit')
      .send({ url: 'https://example.com/' });

    expect(second.status).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(second.body.data.title).toBe('Test Page');

    // Nock ensures no second outbound request was made
    expect(nock.pendingMocks().length).toBe(0);
  });

  // ── Validation ────────────────────────────────────────────────────────────

  it('returns 422 when url is missing', async () => {
    const res = await request(app)
      .post('/audit')
      .send({});

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.requestId).toBeDefined();
  });

  it('returns 422 for an invalid URL string', async () => {
    const res = await request(app)
      .post('/audit')
      .send({ url: 'not-a-url' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 422 for a non-http/https URL', async () => {
    const res = await request(app)
      .post('/audit')
      .send({ url: 'ftp://example.com' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 422 for an empty url field', async () => {
    const res = await request(app)
      .post('/audit')
      .send({ url: '' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  // ── Timeout / Fetch Errors ────────────────────────────────────────────────

  it('returns 504 when the target URL times out', async () => {
    // nock delays the response beyond the configured timeout
    nock('https://slow.example.com')
      .get('/')
      .delayConnection(15000) // longer than REQUEST_TIMEOUT
      .reply(200, SAMPLE_HTML);

    const res = await request(app)
      .post('/audit')
      .send({ url: 'https://slow.example.com/' })
      .timeout(20000);

    expect(res.status).toBe(504);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('TIMEOUT');
  }, 25000);

  it('returns 502 when the target URL is unreachable', async () => {
    nock('https://down.example.com').get('/').replyWithError('connect ECONNREFUSED');

    const res = await request(app)
      .post('/audit')
      .send({ url: 'https://down.example.com/' });

    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FETCH_ERROR');
  });

  // ── 4xx/5xx target pages ──────────────────────────────────────────────────

  it('records the status code even for 404 pages', async () => {
    nock('https://example.com').get('/missing').reply(404, '<h1>Not found</h1>', {
      'content-type': 'text/html',
    });

    const res = await request(app)
      .post('/audit')
      .send({ url: 'https://example.com/missing' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.statusCode).toBe(404);
  });
});

// ─── GET /health ──────────────────────────────────────────────────────────────

describe('GET /health', () => {
  it('returns 200 with status ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(typeof res.body.data.uptime).toBe('number');
    expect(typeof res.body.data.cache.keys).toBe('number');
    expect(typeof res.body.data.cache.ttlSeconds).toBe('number');
  });
});

// ─── 404 Route ────────────────────────────────────────────────────────────────

describe('Unknown routes', () => {
  it('returns 404 for undefined routes', async () => {
    const res = await request(app).get('/unknown-route');
    expect(res.status).toBe(404);
  });

  it('returns 404 for GET /audit (wrong method)', async () => {
    const res = await request(app).get('/audit');
    expect(res.status).toBe(404);
  });
});
