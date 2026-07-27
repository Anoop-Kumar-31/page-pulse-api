import { auditRequestSchema } from '../../src/validators/audit.validator';

describe('auditRequestSchema', () => {
  describe('valid URLs', () => {
    const validUrls = [
      'https://example.com',
      'http://example.com',
      'https://sub.domain.example.com/path?q=1#anchor',
      'https://example.com:8080/path',
    ];

    it.each(validUrls)('accepts valid URL: %s', (url) => {
      const result = auditRequestSchema.safeParse({ url });
      expect(result.success).toBe(true);
    });

    it('trims whitespace from the URL', () => {
      const result = auditRequestSchema.safeParse({ url: '  https://example.com  ' });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.url).toBe('https://example.com');
      }
    });
  });

  describe('invalid URLs', () => {
    it('rejects missing url field', () => {
      const result = auditRequestSchema.safeParse({});
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.url).toBeDefined();
      }
    });

    it('rejects empty string', () => {
      const result = auditRequestSchema.safeParse({ url: '' });
      expect(result.success).toBe(false);
    });

    it('rejects non-URL string', () => {
      const result = auditRequestSchema.safeParse({ url: 'not-a-url' });
      expect(result.success).toBe(false);
    });

    it('rejects ftp:// protocol', () => {
      const result = auditRequestSchema.safeParse({ url: 'ftp://example.com' });
      expect(result.success).toBe(false);
      if (!result.success) {
        const issues = result.error.issues.map((i) => i.message);
        expect(issues.some((m) => m.includes('http'))).toBe(true);
      }
    });

    it('rejects javascript: protocol', () => {
      const result = auditRequestSchema.safeParse({ url: 'javascript:alert(1)' });
      expect(result.success).toBe(false);
    });

    it('rejects non-string types', () => {
      const result = auditRequestSchema.safeParse({ url: 12345 });
      expect(result.success).toBe(false);
    });
  });
});
