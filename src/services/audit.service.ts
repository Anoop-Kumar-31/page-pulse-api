import * as cheerio from 'cheerio';
import pLimit from 'p-limit';
import { AuditData } from '../types';
import { FetchError, TimeoutError, ConcurrencyError } from '../types/errors';
import { fetchPage } from '../utils/fetchPage';
import { cacheService } from './cache.service';
import { config } from '../config/env';
import logger from '../utils/logger';

/**
 * p-limit concurrency limiter.
 *
 * Why p-limit over a simple counter?
 * p-limit uses a queue internally, so pending requests wait without
 * consuming a slot. The limit is configurable (CONCURRENCY_LIMIT env var).
 *
 * Without this, a burst of 1000 simultaneous audit requests would open
 * 1000 outgoing HTTP connections, spike memory, and crash the server.
 */
const limit = pLimit(config.concurrencyLimit);

/**
 * Counts words in an HTML body by stripping tags and splitting on whitespace.
 */
function countWords(text: string): number {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 0).length;
}

/**
 * Determines whether an href belongs to the same origin as the audited URL.
 */
function classifyLink(href: string, baseUrl: string): 'internal' | 'external' | 'skip' {
  if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) {
    return 'skip';
  }
  try {
    const base = new URL(baseUrl);
    const resolved = new URL(href, baseUrl);
    return resolved.hostname === base.hostname ? 'internal' : 'external';
  } catch {
    return 'skip';
  }
}

/**
 * Parses the fetched HTML and extracts SEO / page-quality signals.
 *
 * All analysis is synchronous (Cheerio) so no additional async complexity.
 */
function analyzeHtml(
  html: string,
  baseUrl: string,
  statusCode: number,
  contentType: string,
  loadTimeMs: number,
): Omit<AuditData, 'url' | 'auditedAt'> {
  const $ = cheerio.load(html);

  // ── Meta tags ─────────────────────────────────────────────────────────────
  const title = $('title').first().text().trim();
  const metaDescription = $('meta[name="description"]').attr('content')?.trim() ?? '';
  const metaKeywords = $('meta[name="keywords"]').attr('content')?.trim() ?? '';
  const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() ?? '';

  // ── Headings ──────────────────────────────────────────────────────────────
  const h1Count = $('h1').length;
  const headingCount = $('h1,h2,h3,h4,h5,h6').length;

  // ── Images ────────────────────────────────────────────────────────────────
  const images = $('img');
  const imageCount = images.length;
  let brokenImages = 0;
  images.each((_i, el) => {
    const src = $(el).attr('src');
    if (!src || src.trim() === '') brokenImages++;
  });

  // ── Links ─────────────────────────────────────────────────────────────────
  let internalLinks = 0;
  let externalLinks = 0;
  $('a[href]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const type = classifyLink(href, baseUrl);
    if (type === 'internal') internalLinks++;
    else if (type === 'external') externalLinks++;
  });

  // ── Content ───────────────────────────────────────────────────────────────
  const bodyText = $('body').text();
  const wordCount = countWords(bodyText);

  // ── Mobile / Social ───────────────────────────────────────────────────────
  const hasViewport = $('meta[name="viewport"]').length > 0;
  const hasOpenGraph = $('meta[property^="og:"]').length > 0;

  return {
    title,
    metaDescription,
    metaKeywords,
    canonicalUrl,
    h1Count,
    headingCount,
    imageCount,
    brokenImages,
    internalLinks,
    externalLinks,
    wordCount,
    hasViewport,
    hasOpenGraph,
    loadTimeMs,
    statusCode,
    contentType,
  };
}

// ─── Public API ──────────────────────────────────────────────────────────────

export interface AuditResult {
  data: AuditData;
  cached: boolean;
}

/**
 * Run an SEO / page-quality audit on the given URL.
 *
 * Request flow:
 *   1. Check cache → return immediately if hit.
 *   2. Acquire a concurrency slot (p-limit).
 *   3. Fetch the page (with configured timeout).
 *   4. Parse HTML (Cheerio).
 *   5. Store result in cache.
 *   6. Return result.
 */
export async function auditUrl(url: string): Promise<AuditResult> {
  // ── 1. Cache check ────────────────────────────────────────────────────────
  const cached = cacheService.get(url);
  if (cached) {
    return { data: cached, cached: true };
  }

  // ── 2. Concurrency gate ───────────────────────────────────────────────────
  if (limit.activeCount >= config.concurrencyLimit && limit.pendingCount > 0) {
    throw new ConcurrencyError();
  }

  const result = await limit(async () => {
    // ── 3. Fetch ────────────────────────────────────────────────────────────
    let fetchResult;
    try {
      fetchResult = await fetchPage(url);
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code === 'TIMEOUT') throw new TimeoutError(url);
      if (nodeErr.code === 'FETCH_ERROR') throw new FetchError(nodeErr.message ?? `Failed to fetch ${url}`);
      throw err;
    }

    const { html, statusCode, contentType, loadTimeMs } = fetchResult;

    // ── 4. Analyse ──────────────────────────────────────────────────────────
    logger.debug({ url, statusCode, loadTimeMs }, 'analysing page');
    const analysis = analyzeHtml(html, url, statusCode, contentType, loadTimeMs);

    const auditData: AuditData = {
      url,
      auditedAt: new Date().toISOString(),
      ...analysis,
    };

    // ── 5. Cache store ──────────────────────────────────────────────────────
    cacheService.set(url, auditData);

    return auditData;
  });

  return { data: result, cached: false };
}
