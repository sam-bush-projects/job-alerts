import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Same secret as the worker, which signs the links (docs/specs/watch-management.md).
  UNSUBSCRIBE_SECRET: z.string().min(32),
  // APP_URL points at the API until apps/web exists (watch-management Decision 7).
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  HOST: z.string().min(1).default('127.0.0.1'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validate the API's environment. The error names each invalid variable and never
 * includes its value, because DATABASE_URL carries a password and UNSUBSCRIBE_SECRET
 * signs tokens.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
  throw new Error(`Invalid or missing environment variables: ${names.join(', ')}`);
}
