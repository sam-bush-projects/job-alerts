import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import type { AuthStore } from './auth.ts';

function setup() {
  const rows: string[] = [];
  const jobs: unknown[] = [];
  const store: AuthStore = {
    async createSignInToken() {
      const id = randomUUID();
      rows.push(id);
      return { id };
    },
  };
  const app = buildApp({
    logger: pino({ enabled: false }),
    clock: () => new Date('2026-12-05T10:00:00.000Z'),
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    auth: { store, enqueueSignInLink: async (payload) => void jobs.push(payload) },
  });
  const signIn = (payload: object) => app.inject({ method: 'POST', url: '/auth/sign-in', payload });
  return { rows, jobs, signIn };
}

describe('auth-magic-link', () => {
  it("AC-1: a new address gets 202 { ok: true } and one job with the new row's id", async () => {
    const { rows, jobs, signIn } = setup();

    const response = await signIn({ email: 'new@example.com' });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ ok: true });
    expect(rows).toHaveLength(1);
    expect(jobs).toEqual([{ signInTokenId: rows[0] }]);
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
});
