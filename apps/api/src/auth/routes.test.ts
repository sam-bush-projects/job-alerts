import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import type { AuthStore } from './auth.ts';

function setup() {
  const rows: { id: string; email: string; requestIp: string; createdAt: Date }[] = [];
  const jobs: unknown[] = [];
  let now = Date.parse('2026-12-05T10:00:00.000Z');
  // The store's contract in memory: 5 links per address and 20 per IP in a rolling hour.
  const store: AuthStore = {
    async createSignInToken({ email, requestIp, createdAt }) {
      const recent = rows.filter(
        (row) => createdAt.getTime() - row.createdAt.getTime() < 3_600_000,
      );
      const sameEmail = recent.filter((row) => row.email.toLowerCase() === email.toLowerCase());
      const sameIp = recent.filter((row) => row.requestIp === requestIp);
      if (sameEmail.length >= 5 || sameIp.length >= 20) return null;
      const id = randomUUID();
      rows.push({ id, email, requestIp, createdAt });
      return { id };
    },
  };
  const app = buildApp({
    logger: pino({ enabled: false }),
    clock: () => new Date(now),
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    auth: { store, enqueueSignInLink: async (payload) => void jobs.push(payload) },
  });
  const signIn = (payload: object, remoteAddress = '203.0.113.7') =>
    app.inject({ method: 'POST', url: '/auth/sign-in', remoteAddress, payload });
  const wait = (minutes: number) => void (now += minutes * 60_000);
  return { rows, jobs, signIn, wait };
}

describe('auth-magic-link', () => {
  it("AC-1: a new address gets 202 { ok: true } and one job with the new row's id", async () => {
    const { rows, jobs, signIn } = setup();

    const response = await signIn({ email: 'new@example.com' });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ ok: true });
    expect(rows).toHaveLength(1);
    expect(jobs).toEqual([{ signInTokenId: rows[0]!.id }]);
  });

  it.each([
    ['a missing email', {}],
    ['an invalid address', { email: 'not-an-address' }],
    [
      'an address over 254 characters',
      { email: `${'a'.repeat(64)}@${`${'b'.repeat(63)}.`.repeat(3)}com` },
    ],
  ])('AC-3: %s gets 400, with no row, no job and no echo', async (_label, body) => {
    const { rows, jobs, signIn } = setup();

    const response = await signIn(body);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: expect.any(String), message: expect.any(String) },
    });
    for (const value of Object.values(body)) expect(response.body).not.toContain(value);
    expect(rows).toEqual([]);
    expect(jobs).toEqual([]);
  });

  it("AC-2: another case of an address gets 202 and one job for that user's new row", async () => {
    const { rows, jobs, signIn } = setup();
    await signIn({ email: 'a@example.com' });

    const response = await signIn({ email: 'A@Example.com ' });

    expect(response.statusCode).toBe(202);
    expect(rows[1]!.email).toBe('A@Example.com');
    expect(jobs).toEqual(rows.map((row) => ({ signInTokenId: row.id })));
    expect(jobs).toHaveLength(2);
  });

  it('AC-4: the 6th link for an address gets the same 202 and no job, until an hour passes', async () => {
    const { jobs, signIn, wait } = setup();
    const email = 'a@example.com';
    for (let i = 0; i < 5; i++) {
      await signIn({ email });
      wait(1);
    }

    const held = await signIn({ email });

    expect([held.statusCode, held.json()]).toEqual([202, { ok: true }]);
    expect(jobs).toHaveLength(5);
    wait(56); // 61 minutes after the first
    await signIn({ email });
    expect(jobs).toHaveLength(6);
  });

  it('AC-4: the 21st link from one IP gets the same 202 and no job', async () => {
    const { jobs, signIn } = setup();
    for (let i = 0; i < 20; i++) await signIn({ email: `u${i}@example.com` });

    const held = await signIn({ email: 'u20@example.com' });

    expect([held.statusCode, held.json()]).toEqual([202, { ok: true }]);
    expect(jobs).toHaveLength(20);
    await signIn({ email: 'u20@example.com' }, '198.51.100.9');
    expect(jobs).toHaveLength(21);
  });
});
