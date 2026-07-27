import { CacheService } from '../../src/services/cache.service';
import { AuditData } from '../../src/types';

const mockAuditData: AuditData = {
  url: 'https://example.com',
  title: 'Example Domain',
  metaDescription: 'An example page',
  metaKeywords: '',
  canonicalUrl: '',
  h1Count: 1,
  headingCount: 1,
  imageCount: 0,
  brokenImages: 0,
  internalLinks: 0,
  externalLinks: 0,
  wordCount: 10,
  hasViewport: false,
  hasOpenGraph: false,
  loadTimeMs: 123,
  statusCode: 200,
  contentType: 'text/html',
  auditedAt: new Date().toISOString(),
};

describe('CacheService', () => {
  let cache: CacheService;

  beforeEach(() => {
    // Short TTL for test isolation
    cache = new CacheService(2);
  });

  afterEach(() => {
    cache.flush();
  });

  it('returns undefined for a cache miss', () => {
    expect(cache.get('https://example.com')).toBeUndefined();
  });

  it('returns the stored value on a cache hit', () => {
    cache.set('https://example.com', mockAuditData);
    const result = cache.get('https://example.com');
    expect(result).toBeDefined();
    expect(result?.title).toBe('Example Domain');
  });

  it('returns undefined for a different URL (no cross-key contamination)', () => {
    cache.set('https://example.com', mockAuditData);
    expect(cache.get('https://other.com')).toBeUndefined();
  });

  it('size() reflects the number of stored keys', () => {
    expect(cache.size()).toBe(0);
    cache.set('https://example.com', mockAuditData);
    expect(cache.size()).toBe(1);
    cache.set('https://other.com', { ...mockAuditData, url: 'https://other.com' });
    expect(cache.size()).toBe(2);
  });

  it('delete() removes a specific key', () => {
    cache.set('https://example.com', mockAuditData);
    cache.delete('https://example.com');
    expect(cache.get('https://example.com')).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it('flush() empties the cache', () => {
    cache.set('https://a.com', mockAuditData);
    cache.set('https://b.com', mockAuditData);
    cache.flush();
    expect(cache.size()).toBe(0);
  });

  it('returns a clone so mutations do not affect the cache', () => {
    cache.set('https://example.com', mockAuditData);
    const result = cache.get('https://example.com');
    if (result) {
      result.title = 'MUTATED';
    }
    const result2 = cache.get('https://example.com');
    expect(result2?.title).toBe('Example Domain');
  });
});
