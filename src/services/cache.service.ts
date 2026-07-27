import NodeCache from 'node-cache';
import { config } from '../config/env';
import logger from '../utils/logger';
import { AuditData } from '../types';

/**
 * In-process cache backed by node-cache.
 *
 * node-cache chosen over a plain Map because:
 * - Built-in TTL support (avoids implementing your own expiry scheduler).
 * - Automatic clone-on-set prevents callers from mutating cached objects.
 * - Trivially replaceable with a Redis adapter by implementing the same
 *   interface and swapping the import.
 *
 * The TTL is read from config so it can be changed per environment without
 * code changes (CACHE_TTL env var → see config/env.ts).
 */
class CacheService {
  private readonly store: NodeCache;

  constructor(ttlSeconds: number = config.cacheTtlSeconds) {
    this.store = new NodeCache({
      stdTTL: ttlSeconds,
      checkperiod: Math.ceil(ttlSeconds / 2), // GC sweep at half the TTL
      useClones: true, // Prevent mutation of cached objects
      deleteOnExpire: true,
    });

    this.store.on('expired', (key) => {
      logger.debug({ key }, 'cache entry expired');
    });
  }

  /**
   * Look up a cached audit result by URL.
   * Returns undefined on a cache miss.
   */
  get(url: string): AuditData | undefined {
    const cached = this.store.get<AuditData>(url);
    if (cached !== undefined) {
      logger.debug({ url }, 'cache hit');
    }
    return cached;
  }

  /**
   * Store an audit result.
   */
  set(url: string, data: AuditData): void {
    this.store.set(url, data);
    logger.debug({ url, ttl: config.cacheTtlSeconds }, 'cache set');
  }

  /**
   * Invalidate a specific URL.
   */
  delete(url: string): void {
    this.store.del(url);
  }

  /**
   * Returns the number of keys currently stored.
   * Used by the /health endpoint.
   */
  size(): number {
    return this.store.keys().length;
  }

  /**
   * Flush the entire cache (used in tests between test runs).
   */
  flush(): void {
    this.store.flushAll();
  }
}

// Export a single shared instance (singleton pattern).
export const cacheService = new CacheService();
export { CacheService };
