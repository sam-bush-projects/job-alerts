import { and, eq, isNull, schema, type DbExecutor } from '@job-alerts/db';
import { z } from 'zod';
import type { PauseWatch } from './unsubscribe.ts';

const watchIdSchema = z.uuid();

/** Pause a watch once. A second call keeps the first `pausedAt`; an unknown or malformed id does nothing. */
export function createPauseWatch(db: DbExecutor): PauseWatch {
  return async (watchId, now) => {
    if (!watchIdSchema.safeParse(watchId).success) return;
    await db
      .update(schema.watch)
      .set({ pausedAt: now })
      .where(and(eq(schema.watch.id, watchId), isNull(schema.watch.pausedAt)));
  };
}
