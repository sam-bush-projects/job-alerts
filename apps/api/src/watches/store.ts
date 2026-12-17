import { and, desc, eq, schema, sql, type DbExecutor, type SQL } from '@job-alerts/db';
import type { Watch } from '@job-alerts/shared';
import { MAX_WATCHES_PER_USER, toWatch, type WatchStore } from './watches.ts';

const { watch } = schema;

export function createWatchStore(db: DbExecutor): WatchStore {
  return {
    async list(userId) {
      const rows = await db
        .select()
        .from(watch)
        .where(eq(watch.userId, userId))
        .orderBy(desc(watch.createdAt), desc(watch.id));
      return rows.map(toWatch);
    },

    async create(userId, input): Promise<Watch | 'limit'> {
      return db.transaction(async (tx) => {
        // Serialise creates per user so the count and the insert can't race.
        const locked = await tx
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.id, userId))
          .for('update');
        if (locked.length === 0) throw new Error('Authenticated user does not exist');
        const [counted] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(watch)
          .where(eq(watch.userId, userId));
        if ((counted?.count ?? 0) >= MAX_WATCHES_PER_USER) return 'limit';
        const [row] = await tx
          .insert(watch)
          .values({
            userId,
            url: input.url,
            includeKeywords: input.include,
            excludeKeywords: input.exclude,
          })
          .returning();
        return toWatch(row!);
      });
    },

    async update(userId, id, patch, now) {
      const set: Partial<Record<'includeKeywords' | 'excludeKeywords', string[]>> & {
        pausedAt?: Date | SQL | null;
      } = {};
      if (patch.include !== undefined) set.includeKeywords = patch.include;
      if (patch.exclude !== undefined) set.excludeKeywords = patch.exclude;
      if (patch.paused === true)
        set.pausedAt = sql`coalesce(${watch.pausedAt}, ${now.toISOString()}::timestamptz)`;
      if (patch.paused === false) set.pausedAt = null;
      const [row] = await db
        .update(watch)
        .set(set)
        .where(and(eq(watch.id, id), eq(watch.userId, userId)))
        .returning();
      return row ? toWatch(row) : null;
    },

    async remove(userId, id) {
      const rows = await db
        .delete(watch)
        .where(and(eq(watch.id, id), eq(watch.userId, userId)))
        .returning({ id: watch.id });
      return rows.length > 0;
    },
  };
}
