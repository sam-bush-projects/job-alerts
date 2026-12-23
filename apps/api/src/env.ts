import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Same secret as the worker, which signs the links (docs/specs/watch-management.md).
  UNSUBSCRIBE_SECRET: z.string().min(32),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Where sign-in redirects to; https makes the session cookie Secure. Until apps/web exists,
  // it must reach this HOST/PORT, because emailed links point here (watch-management Decision 7).
  APP_URL: z.url({ protocol: /^https?$/ }),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  HOST: z.string().min(1).default('127.0.0.1'),
  // Comma-separated proxy addresses or CIDR ranges. Unset: request.ip is the socket address.
  TRUST_PROXY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validate the API's environment. The error names each invalid variable and never
 * includes its value, because the URLs carry passwords and UNSUBSCRIBE_SECRET
 * signs tokens.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
  throw new Error(`Invalid or missing environment variables: ${names.join(', ')}`);
}
