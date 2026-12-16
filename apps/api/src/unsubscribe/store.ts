import { eq, schema, sql, type DbExecutor } from '@job-alerts/db';

/** Pauses the watch, keeping an earlier `pausedAt`. `missing` if it doesn't exist (deleted). */
export type PauseWatch = (watchId: string) => Promise<'paused' | 'missing'>;

/** The Postgres `PauseWatch`. Takes the client or a transaction. */
export function createPauseWatch(db: DbExecutor, clock: () => Date): PauseWatch {
  const { watch } = schema;
  return async (watchId) => {
    const rows = await db
      .update(watch)
      .set({ pausedAt: sql`coalesce(${watch.pausedAt}, ${clock()})` })
      .where(eq(watch.id, watchId))
      .returning({ id: watch.id });
    return rows.length > 0 ? 'paused' : 'missing';
  };
}
