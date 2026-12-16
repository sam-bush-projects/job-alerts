import { randomUUID } from 'node:crypto';
import { createDb, eq, schema } from '@job-alerts/db';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { createPauseWatch } from './store.ts';

// Real Postgres for the SQL behind POST /unsubscribe/:token (watch-management AC-19, AC-21).
// Unique email per test, no truncate; the rows are removed afterwards.
describe('watch-management unsubscribe store', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());
  const pauseWatch = createPauseWatch(db);

  const t1 = new Date('2026-12-01T10:00:00.000Z');
  const t2 = new Date('2026-12-02T10:00:00.000Z');

  const addWatch = async () => {
    const [owner] = await db
      .insert(schema.user)
      .values({ email: `unsubscribe-store-${randomUUID()}@example.com` })
      .returning();
    const [row] = await db
      .insert(schema.watch)
      .values({ userId: owner!.id, url: 'https://example.com/careers' })
      .returning();
    return { watchId: row!.id, userId: owner!.id };
  };
  const pausedAt = async (watchId: string) =>
    (await db.select().from(schema.watch).where(eq(schema.watch.id, watchId)))[0]?.pausedAt;

  it('sets pausedAt once and keeps the first value on a second call', async () => {
    const { watchId, userId } = await addWatch();
    try {
      await pauseWatch(watchId, t1);
      expect(await pausedAt(watchId)).toEqual(t1);
      await pauseWatch(watchId, t2);
      expect(await pausedAt(watchId)).toEqual(t1);
    } finally {
      await db.delete(schema.user).where(eq(schema.user.id, userId));
    }
  });

  it('does nothing for a watch that does not exist', async () => {
    await expect(pauseWatch(randomUUID(), t1)).resolves.toBeUndefined();
  });

  it('does nothing for an id that is not a uuid', async () => {
    await expect(pauseWatch('not-a-uuid', t1)).resolves.toBeUndefined();
  });
});
