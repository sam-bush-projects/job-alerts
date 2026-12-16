import { randomUUID } from 'node:crypto';
import { createDb, eq, schema } from '@job-alerts/db';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { createPauseWatch } from './store.ts';

describe('watch-management', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
  class Rollback extends Error {}
  const inTransaction = async (body: (tx: Tx) => Promise<void>) => {
    try {
      await db.transaction(async (tx) => {
        await body(tx);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  };

  it('AC-19: pausing sets pausedAt once; pausing again keeps the first value', () =>
    inTransaction(async (tx) => {
      const [owner] = await tx
        .insert(schema.user)
        .values({ email: `unsubscribe-${randomUUID()}@example.com` })
        .returning();
      const [watch] = await tx
        .insert(schema.watch)
        .values({ userId: owner!.id, url: 'https://example.com/careers' })
        .returning();
      const t0 = new Date('2026-12-01T10:00:00.000Z');
      const t1 = new Date('2026-12-01T11:00:00.000Z');
      const pausedAt = async () =>
        (await tx.select().from(schema.watch).where(eq(schema.watch.id, watch!.id)))[0]!.pausedAt;

      expect(await createPauseWatch(tx, () => t0)(watch!.id)).toBe('paused');
      expect(await pausedAt()).toEqual(t0);

      expect(await createPauseWatch(tx, () => t1)(watch!.id)).toBe('paused');
      expect(await pausedAt()).toEqual(t0);
    }));

  it('AC-21: a watch that doesn’t exist is reported missing', () =>
    inTransaction(async (tx) => {
      expect(await createPauseWatch(tx, () => new Date())(randomUUID())).toBe('missing');
    }));
});
