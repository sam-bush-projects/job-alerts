import { z } from 'zod';
import { watchKeywordsSchema } from './keywords.ts';

// What a user enters to create a watch (docs/specs/watch-management.md).

/** A career page: http(s), at most 2048 characters, no username or password. */
export const watchUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/ }))
  .refine(
    (value) => {
      // Runs even when the checks above failed, so it must not throw on a bad URL.
      if (!URL.canParse(value)) return false;
      const { username, password } = new URL(value);
      return username === '' && password === '';
    },
    { message: 'URL must not contain a username or password' },
  );

export const newWatchSchema = z.strictObject({
  url: watchUrlSchema,
  ...watchKeywordsSchema.shape,
});

export type NewWatch = z.infer<typeof newWatchSchema>;
