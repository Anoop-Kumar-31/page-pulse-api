import axios, { AxiosError } from 'axios';
import { config } from '../config/env';
import logger from './logger';

export interface FetchResult {
  html: string;
  statusCode: number;
  contentType: string;
  loadTimeMs: number;
}

/**
 * Fetches a URL and returns the raw HTML along with timing/status metadata.
 *
 * Design decisions:
 * - Explicit timeout prevents the event loop from hanging when a target
 *   server is slow or unresponsive.
 * - maxRedirects: 5 — follows reasonable redirect chains but stops abuse.
 * - maxContentLength: 5 MB — prevents massive pages from blowing memory.
 * - User-Agent mimics a real browser so we don't get immediately blocked.
 */
export async function fetchPage(url: string): Promise<FetchResult> {
  const start = Date.now();

  try {
    const response = await axios.get<string>(url, {
      timeout: config.requestTimeoutMs,
      maxRedirects: 5,
      maxContentLength: 5 * 1024 * 1024, // 5 MB
      responseType: 'text',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; PagePulseBot/1.0; +https://pagepulse.dev/bot)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
      },
      validateStatus: (status) => status < 600, // don't throw on 4xx/5xx — we report them
    });

    const loadTimeMs = Date.now() - start;

    logger.debug({ url, statusCode: response.status, loadTimeMs }, 'page fetched');

    return {
      html: response.data as string,
      statusCode: response.status,
      contentType: (response.headers['content-type'] as string) ?? 'unknown',
      loadTimeMs,
    };
  } catch (err) {
    const elapsed = Date.now() - start;

    if (axios.isAxiosError(err)) {
      const axiosErr = err as AxiosError;

      if (axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ERR_CANCELED') {
        const timeoutError = new Error(
          `Request to ${url} timed out after ${elapsed}ms`,
        );
        (timeoutError as NodeJS.ErrnoException).code = 'TIMEOUT';
        throw timeoutError;
      }

      const fetchError = new Error(
        axiosErr.message ?? `Failed to fetch ${url}`,
      );
      (fetchError as NodeJS.ErrnoException).code = 'FETCH_ERROR';
      throw fetchError;
    }

    throw err;
  }
}
