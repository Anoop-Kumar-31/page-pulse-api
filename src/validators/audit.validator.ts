import { z } from 'zod';

/**
 * Zod schema for the POST /audit request body.
 *
 * Using Zod over manual if-checks:
 * 1. Automatic TypeScript type inference — no duplicate type definition.
 * 2. Coercion-free by default — "123" is not a URL.
 * 3. Rich error messages that we can forward in the response body.
 */
export const auditRequestSchema = z.object({
  url: z
    .string({ required_error: 'url is required' })
    .trim()
    .min(1, 'url cannot be empty')
    .url('url must be a valid absolute URL')
    .refine(
      (u) => {
        try {
          const parsed = new URL(u);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'url must use the http or https protocol' },
    ),
});

export type AuditRequest = z.infer<typeof auditRequestSchema>;
