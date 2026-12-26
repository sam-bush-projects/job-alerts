import { z } from 'zod';
import { findJobBoard } from './job-board.ts';
import { keywordListSchema, watchKeywordsSchema } from './keywords.ts';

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
  // A link to one job is refused (docs/specs/platform-feeds.md).
  url: watchUrlSchema.refine((value) => !findJobBoard(value)?.singleJob, {
    message: "This link is for one job. Paste the link to the company's job list.",
    params: { reason: 'single-job' },
  }),
  ...watchKeywordsSchema.shape,
});

export type NewWatch = z.infer<typeof newWatchSchema>;

export const watchIdParamsSchema = z.object({ id: z.uuid() });

/** A change to a watch: keywords and the paused flag, never the URL (AC-17). */
export const watchPatchSchema = z
  .strictObject({
    include: keywordListSchema.optional(),
    exclude: keywordListSchema.optional(),
    paused: z.boolean().optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'Provide at least one of include, exclude or paused',
  });

export type WatchPatch = z.infer<typeof watchPatchSchema>;

/** How the last checks went (watch-dashboard). `lastError` is internal and never included. */
export const watchHealthSchema = z.object({
  status: z.enum(['ok', 'failing', 'empty', 'unsupported']),
  consecutiveFailures: z.number().int().min(0),
  lastCheckedAt: z.iso.datetime().nullable(),
  lastSucceededAt: z.iso.datetime().nullable(),
  lastChangedAt: z.iso.datetime().nullable(),
  lastPostingCount: z.number().int().min(0).nullable(),
});

/** A watch as the API returns it. The owner is never included. */
export const watchSchema = z.object({
  id: z.uuid(),
  url: z.string(),
  include: z.array(z.string()),
  exclude: z.array(z.string()),
  paused: z.boolean(),
  createdAt: z.iso.datetime(),
  health: watchHealthSchema,
});

export type Watch = z.infer<typeof watchSchema>;
