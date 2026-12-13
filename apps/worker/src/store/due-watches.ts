import { and, asc, isNull, lte, or, schema, sql, type DbExecutor } from '@job-alerts/db';

const { watch } = schema;

/** Ids of unpaused watches never checked, or last checked at or before `checkedBy`. */
export type ListDueWatchIds = (checkedBy: Date) => Promise<string[]>;

/** The Postgres `ListDueWatchIds`, longest waiting first. Takes the client or a transaction. */
export function createDueWatches(db: DbExecutor): ListDueWatchIds {
  return async (checkedBy) => {
    const rows = await db
      .select({ id: watch.id })
      .from(watch)
      .where(
        and(
          isNull(watch.pausedAt),
          or(isNull(watch.lastCheckedAt), lte(watch.lastCheckedAt, checkedBy)),
        ),
      )
      .orderBy(sql`${watch.lastCheckedAt} asc nulls first`, asc(watch.id));
    return rows.map((row) => row.id);
  };
}
