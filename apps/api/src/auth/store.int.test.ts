import { randomUUID } from 'node:crypto';
import { createDb, eq, schema, sql } from '@job-alerts/db';
import { createAuthToken, hashAuthToken } from '@job-alerts/shared';
import pino from 'pino';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { buildApp } from '../app.ts';
import { createAuthStore } from './store.ts';

describe('auth-magic-link', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());

  it('AC-1: a new address creates one user and one token row without a hash', async () => {
    const email = `sign-in-${randomUUID()}@example.com`;
    const now = new Date('2026-12-05T10:00:00.000Z');
    const jobs: unknown[] = [];
    const app = buildApp({
      logger: pino({ enabled: false }),
      clock: () => now,
      unsubscribe: {
        secret: 'test-unsubscribe-secret-0123456789abcdef',
        pauseWatch: async () => {},
      },
      auth: {
        store: createAuthStore(db),
        enqueueSignInLink: async (payload) => void jobs.push(payload),
        appUrl: 'http://app.example.com',
      },
    });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/sign-in',
        remoteAddress: '203.0.113.7',
        payload: { email },
      });
      expect(response.statusCode).toBe(202);

      const users = await db.select().from(schema.user).where(eq(schema.user.email, email));
      expect(users).toHaveLength(1);
      const rows = await db
        .select()
        .from(schema.signInToken)
        .where(eq(schema.signInToken.userId, users[0]!.id));
      expect(rows).toEqual([
        {
          id: expect.any(String),
          userId: users[0]!.id,
          tokenHash: null,
          requestIp: '203.0.113.7',
          createdAt: now,
          expiresAt: new Date('2026-12-05T10:15:00.000Z'),
          usedAt: null,
        },
      ]);
      expect(jobs).toEqual([{ signInTokenId: rows[0]!.id }]);
    } finally {
      await db.delete(schema.user).where(eq(schema.user.email, email));
    }
  });

  // Unique addresses and IPs per test: the rolling counts read the shared test database.
  const address = () => `limit-${randomUUID()}@example.com`;
  const store = createAuthStore(db);
  const request = (email: string, requestIp: string, minutes = 0) => {
    const createdAt = new Date(Date.parse('2026-12-05T10:00:00.000Z') + minutes * 60_000);
    const expiresAt = new Date(createdAt.getTime() + 15 * 60_000);
    return store.createSignInToken({ email, requestIp, createdAt, expiresAt });
  };
  const usersNamed = (email: string) =>
    db
      .select()
      .from(schema.user)
      .where(sql`lower(${schema.user.email}) = lower(${email})`);
  const rowsFrom = (requestIp: string) =>
    db.select().from(schema.signInToken).where(eq(schema.signInToken.requestIp, requestIp));

  it('AC-2: another case of an address adds a row to the same user', async () => {
    const email = address();
    const ip = randomUUID();

    await request(email, ip);
    await request(email.toUpperCase(), ip);

    const users = await usersNamed(email);
    expect(users).toHaveLength(1);
    expect((await rowsFrom(ip)).map((row) => row.userId)).toEqual([users[0]!.id, users[0]!.id]);
  });

  it('AC-4: an address gets 5 rows in any rolling hour', async () => {
    const email = address();
    const ip = randomUUID();
    for (const minutes of [0, 10, 20, 30, 40]) await request(email, ip, minutes);

    expect(await request(email.toUpperCase(), ip, 50)).toBeNull();
    expect(await rowsFrom(ip)).toHaveLength(5);
    expect(await request(email, ip, 61)).not.toBeNull();
    expect(await request(email, ip, 62)).toBeNull();
  });

  it('AC-4: an IP gets 20 rows, and a held unknown address creates no user', async () => {
    const ip = randomUUID();
    for (let i = 0; i < 20; i++) expect(await request(address(), ip)).not.toBeNull();
    const unknown = address();

    expect(await request(unknown, ip)).toBeNull();
    expect(await usersNamed(unknown)).toEqual([]);
    expect(await rowsFrom(ip)).toHaveLength(20);
  });

  it.each([
    ['one address', 5, 12, address(), () => randomUUID()],
    [
      'one IP',
      20,
      30,
      undefined,
      (
        (ip) => () =>
          ip
      )(randomUUID()),
    ],
  ])('AC-4: parallel requests for %s stop at %i', async (_label, limit, count, email, ip) => {
    const results = await Promise.all(
      Array.from({ length: count }, () => request(email ?? address(), ip())),
    );

    expect(results.filter((result) => result !== null)).toHaveLength(limit);
  });

  // A user with one unused link, as the worker leaves it; deleting the user removes the rest.
  const now = new Date('2026-12-05T10:00:00.000Z');
  const sessionExpiry = new Date('2027-01-04T10:00:00.000Z');
  async function withLink(
    run: (link: { userId: string; token: string; tokenHash: string }) => Promise<void>,
  ) {
    const [user] = await db.insert(schema.user).values({ email: address() }).returning();
    const token = createAuthToken();
    const tokenHash = await hashAuthToken(token);
    const expiresAt = new Date(now.getTime() + 60_000);
    const row = { userId: user!.id, tokenHash, requestIp: randomUUID(), createdAt: now, expiresAt };
    await db.insert(schema.signInToken).values(row);
    try {
      await run({ userId: user!.id, token, tokenHash });
    } finally {
      await db.delete(schema.user).where(eq(schema.user.id, user!.id));
    }
  }
  const linkRow = async (userId: string) =>
    (await db.select().from(schema.signInToken).where(eq(schema.signInToken.userId, userId)))[0]!;
  const sessionsOf = (userId: string) =>
    db.select().from(schema.session).where(eq(schema.session.userId, userId));

  it('AC-9: starting a session uses the link and stores one session for its user', () =>
    withLink(async ({ userId, tokenHash }) => {
      const expiresAt = new Date(now.getTime() + 60_000);
      expect(await store.findSignInToken(tokenHash)).toEqual({ usedAt: null, expiresAt });
      const sessionTokenHash = await hashAuthToken(createAuthToken());
      const input = { signInTokenHash: tokenHash, sessionTokenHash, now, expiresAt: sessionExpiry };

      expect(await store.startSession(input)).toBe(true);

      expect((await linkRow(userId)).usedAt).toEqual(now);
      expect(await sessionsOf(userId)).toMatchObject([
        { userId, tokenHash: sessionTokenHash, createdAt: now, expiresAt: sessionExpiry },
      ]);
    }));

  it('AC-10: two posts of one link at the same time make one session', () =>
    withLink(async ({ userId, token }) => {
      const app = buildApp({
        logger: pino({ enabled: false }),
        clock: () => now,
        unsubscribe: {
          secret: 'test-unsubscribe-secret-0123456789abcdef',
          pauseWatch: async () => {},
        },
        auth: { store, enqueueSignInLink: async () => {}, appUrl: 'http://app.example.com' },
      });
      const press = () => app.inject({ method: 'POST', url: `/auth/verify/${token}` });

      const responses = await Promise.all([press(), press()]);

      expect(responses.map((response) => response.statusCode).sort()).toEqual([303, 410]);
      expect(await sessionsOf(userId)).toHaveLength(1);
    }));

  it('AC-11: a link is not used from the moment it expires', () =>
    withLink(async ({ userId, tokenHash }) => {
      const input = { signInTokenHash: tokenHash, sessionTokenHash: tokenHash };
      const at = new Date(now.getTime() + 60_000);

      expect(await store.startSession({ ...input, now: at, expiresAt: sessionExpiry })).toBe(false);

      expect((await linkRow(userId)).usedAt).toBeNull();
      expect(await sessionsOf(userId)).toEqual([]);
    }));

  it('AC-12: a hash that matches no row is not found and starts no session', async () => {
    const unknown = await hashAuthToken(createAuthToken());
    const input = { signInTokenHash: unknown, sessionTokenHash: unknown };

    expect(await store.findSignInToken(unknown)).toBeNull();
    expect(await store.startSession({ ...input, now, expiresAt: sessionExpiry })).toBe(false);
  });
});

describe('launch-pages', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  afterAll(() => close());
  const { user, watch, posting, alert, signInToken, session } = schema;

  /** A user with one row in every table that holds their data. */
  async function seed() {
    const now = new Date('2026-12-05T10:00:00.000Z');
    const [owner] = await db
      .insert(user)
      .values({ email: `delete-${randomUUID()}@example.com` })
      .returning();
    const userId = owner!.id;
    const [watched] = await db
      .insert(watch)
      .values({ userId, url: 'https://example.com/careers' })
      .returning();
    const watchId = watched!.id;
    await db.insert(posting).values({
      watchId,
      key: 'job-1',
      title: 'Engineer',
      url: 'https://example.com/careers/1',
      firstSeenAt: now,
      lastSeenAt: now,
    });
    await db.insert(alert).values({ watchId, postingKey: 'job-1' });
    await db.insert(signInToken).values({ userId, requestIp: randomUUID(), expiresAt: now });
    await db.insert(session).values({ userId, tokenHash: randomUUID(), expiresAt: now });
    return { userId, watchId };
  }
  /** Every row of one user, table by table. */
  const rowsOf = async ({ userId, watchId }: { userId: string; watchId: string }) => ({
    user: await db.select().from(user).where(eq(user.id, userId)),
    watch: await db.select().from(watch).where(eq(watch.userId, userId)),
    posting: await db.select().from(posting).where(eq(posting.watchId, watchId)),
    alert: await db.select().from(alert).where(eq(alert.watchId, watchId)),
    signInToken: await db.select().from(signInToken).where(eq(signInToken.userId, userId)),
    session: await db.select().from(session).where(eq(session.userId, userId)),
  });
  const counts = (rows: Awaited<ReturnType<typeof rowsOf>>) =>
    Object.values(rows).map((table) => table.length);

  it("AC-5: deleting a user removes all their rows and leaves another user's unchanged", async () => {
    const a = await seed();
    const b = await seed();
    try {
      const before = await rowsOf(b);
      expect(counts(await rowsOf(a))).toEqual([1, 1, 1, 1, 1, 1]);

      await createAuthStore(db).deleteUser(a.userId);

      expect(counts(await rowsOf(a))).toEqual([0, 0, 0, 0, 0, 0]);
      expect(await rowsOf(b)).toEqual(before);
    } finally {
      for (const { userId } of [a, b]) await db.delete(user).where(eq(user.id, userId));
    }
  });
});
