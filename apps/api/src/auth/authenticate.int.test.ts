import { randomUUID } from 'node:crypto';
import { createDb, eq, schema } from '@job-alerts/db';
import { createAuthToken, hashAuthToken } from '@job-alerts/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createAuthenticate } from './authenticate.ts';
import { createAuthStore } from './store.ts';

describe('auth-magic-link', () => {
  const { db, close } = createDb(inject('databaseUrl'));
  const store = createAuthStore(db);
  const now = new Date('2026-12-05T10:00:00.000Z');
  const authenticate = createAuthenticate({ store, clock: () => now });
  const app = Fastify();
  app.get('/me', async (request) => ({ userId: await authenticate(request) }));
  const whoIs = async (cookie?: string) => {
    const response = await app.inject({ url: '/me', headers: cookie ? { cookie } : {} });
    expect(response.statusCode).toBe(200);
    return response.json().userId;
  };

  let userId: string;
  beforeAll(async () => {
    const email = `session-${randomUUID()}@example.com`;
    const [user] = await db.insert(schema.user).values({ email }).returning();
    userId = user!.id;
  });
  afterAll(async () => {
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await close();
  });

  /** A stored session that expires `ms` after now; returns its cookie value. */
  async function startSession(ms = 60_000) {
    const token = createAuthToken();
    const tokenHash = await hashAuthToken(token);
    const expiresAt = new Date(now.getTime() + ms);
    await db.insert(schema.session).values({ userId, tokenHash, createdAt: now, expiresAt });
    return token;
  }

  it("AC-13: a valid session cookie gives the session's user id", async () => {
    const token = await startSession();

    expect(await whoIs(`ja_session=${token}`)).toBe(userId);
    expect(await whoIs(`theme=dark; ja_session=${token}; other=1`)).toBe(userId);
  });

  it('AC-13: no, unknown, malformed or expired cookies give null', async () => {
    const token = await startSession();

    for (const cookie of [
      undefined,
      `ja_session=${createAuthToken()}`,
      `other_ja_session=${token}`,
      'ja_session=',
      'ja_session=abc',
      'ja_session=%E0%A4%A',
      ';;=;ja_session',
      `ja_session=${await startSession(0)}`,
      `ja_session=${await startSession(-1000)}`,
    ]) {
      expect(await whoIs(cookie), cookie).toBeNull();
    }
  });

  it('AC-14: ending a session deletes its row and no other', async () => {
    const [ended, kept] = [await startSession(), await startSession()];

    await store.endSession(await hashAuthToken(ended));

    expect(await store.findSession(await hashAuthToken(ended))).toBeNull();
    expect(await whoIs(`ja_session=${ended}`)).toBeNull();
    expect(await whoIs(`ja_session=${kept}`)).toBe(userId);
  });
});
