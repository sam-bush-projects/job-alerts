import { randomUUID } from 'node:crypto';
import { createDb, eq, schema } from '@job-alerts/db';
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
});
