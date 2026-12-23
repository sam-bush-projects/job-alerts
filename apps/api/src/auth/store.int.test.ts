import { randomUUID } from 'node:crypto';
import { createDb, eq, schema, sql } from '@job-alerts/db';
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
});
