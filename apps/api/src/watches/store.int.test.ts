import { randomUUID } from 'node:crypto';
import type { Watch } from '@job-alerts/shared';
import { createDb, eq, schema } from '@job-alerts/db';
import pino from 'pino';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { buildApp } from '../app.ts';
import { createWatchStore } from './store.ts';
import { MAX_WATCHES_PER_USER, type Authenticate } from './watches.ts';

// Real Postgres behind /watches (watch-management AC-14 to AC-16). Unique users per test,
// removed afterwards (watches, postings and alerts cascade from the user).
describe('watch-management watch store', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());

  const authenticate: Authenticate = async (request) => {
    const header = request.headers['x-test-user'];
    return typeof header === 'string' ? header : null;
  };
  const app = buildApp({
    logger: pino({ enabled: false }),
    clock: () => new Date('2026-12-05T10:00:00.000Z'),
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    watches: { authenticate, store: createWatchStore(db) },
  });

  const addUser = async () => {
    const [row] = await db
      .insert(schema.user)
      .values({ email: `watch-store-${randomUUID()}@example.com` })
      .returning();
    return { id: row!.id, headers: { 'x-test-user': row!.id } };
  };
  const removeUsers = async (...ids: string[]) => {
    for (const id of ids) await db.delete(schema.user).where(eq(schema.user.id, id));
  };
  const create = async (headers: Record<string, string>, url = 'https://example.com/careers') => {
    const response = await app.inject({
      method: 'POST',
      url: '/watches',
      headers,
      payload: { url, include: ['engineer'], exclude: [] },
    });
    return response;
  };
  const row = async (id: string) =>
    (await db.select().from(schema.watch).where(eq(schema.watch.id, id)))[0];

  it('AC-14: another user cannot list, patch or delete a watch, and it is unchanged', async () => {
    const a = await addUser();
    const b = await addUser();
    try {
      const { id } = (await create(a.headers)).json<Watch>();
      const before = await row(id);

      const listed = await app.inject({ method: 'GET', url: '/watches', headers: b.headers });
      expect(listed.statusCode).toBe(200);
      expect(listed.json()).toEqual([]);

      const patched = await app.inject({
        method: 'PATCH',
        url: `/watches/${id}`,
        headers: b.headers,
        payload: { paused: true, include: ['hacker'] },
      });
      const removed = await app.inject({
        method: 'DELETE',
        url: `/watches/${id}`,
        headers: b.headers,
      });

      expect(patched.statusCode).toBe(404);
      expect(removed.statusCode).toBe(404);
      const after = await row(id);
      expect(after).toBeDefined();
      expect(after).toEqual(before);
    } finally {
      await removeUsers(a.id, b.id);
    }
  });

  it('AC-15: paused true sets pausedAt once, paused false clears it and keeps baselinedAt', async () => {
    const a = await addUser();
    try {
      const { id } = (await create(a.headers)).json<Watch>();
      const baselinedAt = new Date('2026-12-02T08:00:00.000Z');
      await db.update(schema.watch).set({ baselinedAt }).where(eq(schema.watch.id, id));
      const patch = (payload: object) =>
        app.inject({ method: 'PATCH', url: `/watches/${id}`, headers: a.headers, payload });

      const first = await patch({ paused: true });
      expect(first.statusCode).toBe(200);
      expect(first.json<Watch>().paused).toBe(true);
      const firstPausedAt = (await row(id))!.pausedAt;
      expect(firstPausedAt).toBeInstanceOf(Date);

      // Leave the row's pausedAt in the past so a rewrite with the clock would show.
      const earlier = new Date('2026-12-03T09:00:00.000Z');
      await db.update(schema.watch).set({ pausedAt: earlier }).where(eq(schema.watch.id, id));
      await patch({ paused: true });
      expect((await row(id))!.pausedAt).toEqual(earlier);

      const resumed = await patch({ paused: false });
      expect(resumed.json<Watch>().paused).toBe(false);
      const after = await row(id);
      expect(after!.pausedAt).toBeNull();
      expect(after!.baselinedAt).toEqual(baselinedAt);
    } finally {
      await removeUsers(a.id);
    }
  });

  it('AC-15: pausing stores the clock time', async () => {
    const a = await addUser();
    try {
      const { id } = (await create(a.headers)).json<Watch>();
      await app.inject({
        method: 'PATCH',
        url: `/watches/${id}`,
        headers: a.headers,
        payload: { paused: true },
      });
      expect((await row(id))!.pausedAt).toEqual(new Date('2026-12-05T10:00:00.000Z'));
    } finally {
      await removeUsers(a.id);
    }
  });

  it('AC-16: deleting a watch answers 204 and removes its postings and alerts', async () => {
    const a = await addUser();
    try {
      const { id } = (await create(a.headers)).json<Watch>();
      const seen = new Date('2026-12-02T08:00:00.000Z');
      await db.insert(schema.posting).values({
        watchId: id,
        key: 'job-1',
        title: 'Engineer',
        url: 'https://example.com/jobs/1',
        firstSeenAt: seen,
        lastSeenAt: seen,
      });
      await db.insert(schema.alert).values({ watchId: id, postingKey: 'job-1' });

      const removed = await app.inject({
        method: 'DELETE',
        url: `/watches/${id}`,
        headers: a.headers,
      });

      expect(removed.statusCode).toBe(204);
      expect(await db.select().from(schema.watch).where(eq(schema.watch.id, id))).toHaveLength(0);
      expect(
        await db.select().from(schema.posting).where(eq(schema.posting.watchId, id)),
      ).toHaveLength(0);
      expect(await db.select().from(schema.alert).where(eq(schema.alert.watchId, id))).toHaveLength(
        0,
      );
    } finally {
      await removeUsers(a.id);
    }
  });

  it('AC-13: the 21st create is refused in SQL and the user keeps 20', async () => {
    const a = await addUser();
    const b = await addUser();
    try {
      for (let i = 0; i < MAX_WATCHES_PER_USER; i++) {
        expect((await create(a.headers, `https://example.com/careers/${i}`)).statusCode).toBe(201);
      }
      const refused = await create(a.headers);
      expect(refused.statusCode).toBe(409);
      expect(
        await db.select().from(schema.watch).where(eq(schema.watch.userId, a.id)),
      ).toHaveLength(20);
      expect((await create(b.headers)).statusCode).toBe(201);
    } finally {
      await removeUsers(a.id, b.id);
    }
  });

  it('AC-13: parallel creates at 19 watches never exceed 20', async () => {
    const a = await addUser();
    try {
      for (let i = 0; i < 19; i++) await create(a.headers, `https://example.com/careers/${i}`);
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) => create(a.headers, `https://example.com/race/${i}`)),
      );
      expect(results.filter((r) => r.statusCode === 201)).toHaveLength(1);
      expect(
        await db.select().from(schema.watch).where(eq(schema.watch.userId, a.id)),
      ).toHaveLength(20);
    } finally {
      await removeUsers(a.id);
    }
  });

  it('AC-10: GET /watches lists the newest watch first', async () => {
    const a = await addUser();
    try {
      const first = (await create(a.headers, 'https://example.com/one')).json<Watch>();
      await new Promise((resolve) => setTimeout(resolve, 15));
      const second = (await create(a.headers, 'https://example.com/two')).json<Watch>();

      const listed = await app.inject({ method: 'GET', url: '/watches', headers: a.headers });

      expect(listed.json<Watch[]>().map((w) => w.id)).toEqual([second.id, first.id]);
    } finally {
      await removeUsers(a.id);
    }
  });
});

describe('watch-dashboard', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());

  it('AC-1: GET, PATCH and POST answer with the six health fields and never lastError', async () => {
    const [user] = await db
      .insert(schema.user)
      .values({ email: `watch-health-${randomUUID()}@example.com` })
      .returning();
    const app = buildApp({
      logger: pino({ enabled: false }),
      clock: () => new Date('2026-12-05T10:00:00.000Z'),
      unsubscribe: {
        secret: 'test-unsubscribe-secret-0123456789abcdef',
        pauseWatch: async () => {},
      },
      watches: { authenticate: async () => user!.id, store: createWatchStore(db) },
    });
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/watches',
        payload: { url: 'https://example.com/careers', include: [], exclude: [] },
      });
      expect(created.statusCode).toBe(201);
      const { id, health } = created.json<Watch>();
      expect(health).toEqual({
        status: 'ok',
        consecutiveFailures: 0,
        lastCheckedAt: null,
        lastSucceededAt: null,
        lastChangedAt: null,
        lastPostingCount: null,
      });

      const stored = {
        status: 'failing' as const,
        consecutiveFailures: 4,
        lastCheckedAt: new Date('2026-12-05T09:30:00.000Z'),
        lastSucceededAt: new Date('2026-12-04T09:00:00.000Z'),
        lastChangedAt: new Date('2026-12-02T08:00:00.000Z'),
        lastPostingCount: 14,
      };
      await db
        .update(schema.watch)
        .set({ ...stored, lastError: 'internal detail' })
        .where(eq(schema.watch.id, id));
      const expected = {
        ...stored,
        lastCheckedAt: '2026-12-05T09:30:00.000Z',
        lastSucceededAt: '2026-12-04T09:00:00.000Z',
        lastChangedAt: '2026-12-02T08:00:00.000Z',
      };

      const listed = await app.inject({ method: 'GET', url: '/watches' });
      expect(listed.json<Watch[]>()[0]!.health).toEqual(expected);
      expect(listed.body).not.toContain('internal detail');
      const patched = await app.inject({
        method: 'PATCH',
        url: `/watches/${id}`,
        payload: { paused: true },
      });
      expect(patched.json<Watch>().health).toEqual(expected);
      expect(patched.body).not.toContain('internal detail');
    } finally {
      await db.delete(schema.user).where(eq(schema.user.id, user!.id));
    }
  });
});
