import { and, asc, isNull, lte, ne, or, schema, sql, type DbExecutor } from '@job-alerts/db';

const { watch } = schema;

/**
 * Ids of unpaused watches that are due: never checked, last checked at or before
 * `unsupportedCheckedBy`, or not `unsupported` and last checked at or before `checkedBy`.
 * `unsupportedCheckedBy` must not be later than `checkedBy`.
 */
export type ListDueWatchIds = (checkedBy: Date, unsupportedCheckedBy: Date) => Promise<string[]>;

/** The Postgres `ListDueWatchIds`, longest waiting first. Takes the client or a transaction. */
export function createDueWatches(db: DbExecutor): ListDueWatchIds {
  return async (checkedBy, unsupportedCheckedBy) => {
    const rows = await db
      .select({ id: watch.id })
      .from(watch)
      .where(
        and(
          isNull(watch.pausedAt),
          or(
            isNull(watch.lastCheckedAt),
            lte(watch.lastCheckedAt, unsupportedCheckedBy),
            and(ne(watch.status, 'unsupported'), lte(watch.lastCheckedAt, checkedBy)),
          ),
        ),
      )
      .orderBy(sql`${watch.lastCheckedAt} asc nulls first`, asc(watch.id));
    return rows.map((row) => row.id);
  };
}
