import { randomUUID } from 'node:crypto';
import { createAuthToken, hashAuthToken } from '@job-alerts/shared';
import type { LightMyRequestResponse } from 'fastify';
import pino from 'pino';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { buildApp } from '../app.ts';
import type { AuthStore } from './auth.ts';

function setup() {
  const rows: {
    id: string;
    email: string;
    requestIp: string;
    createdAt: Date;
    expiresAt: Date;
    tokenHash: string | null;
    usedAt: Date | null;
  }[] = [];
  const sessions: { email: string; tokenHash: string; createdAt: Date; expiresAt: Date }[] = [];
  const jobs: unknown[] = [];
  let now = Date.parse('2026-12-05T10:00:00.000Z');
  // The store's contract in memory: 5 links per address and 20 per IP in a rolling hour.
  const store: AuthStore = {
    async createSignInToken({ email, requestIp, createdAt, expiresAt }) {
      const recent = rows.filter(
        (row) => createdAt.getTime() - row.createdAt.getTime() < 3_600_000,
      );
      const sameEmail = recent.filter((row) => row.email.toLowerCase() === email.toLowerCase());
      const sameIp = recent.filter((row) => row.requestIp === requestIp);
      if (sameEmail.length >= 5 || sameIp.length >= 20) return null;
      const id = randomUUID();
      rows.push({ id, email, requestIp, createdAt, expiresAt, tokenHash: null, usedAt: null });
      return { id };
    },
    async findSignInToken(tokenHash) {
      const row = rows.find((candidate) => candidate.tokenHash === tokenHash);
      return row ? { usedAt: row.usedAt, expiresAt: row.expiresAt } : null;
    },
    async startSession({ signInTokenHash, sessionTokenHash, now: at, expiresAt }) {
      const row = rows.find((candidate) => candidate.tokenHash === signInTokenHash);
      if (!row || row.usedAt || row.expiresAt <= at) return false;
      row.usedAt = at;
      sessions.push({ email: row.email, tokenHash: sessionTokenHash, createdAt: at, expiresAt });
      return true;
    },
  };
  const app = buildApp({
    logger: pino({ enabled: false }),
    clock: () => new Date(now),
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    auth: {
      store,
      enqueueSignInLink: async (payload) => void jobs.push(payload),
      // Trailing slashes are stripped from redirects and links.
      appUrl: `${APP_URL}//`,
    },
  });
  const signIn = (payload: object, remoteAddress = '203.0.113.7') =>
    app.inject({ method: 'POST', url: '/auth/sign-in', remoteAddress, payload });
  const wait = (minutes: number) => void (now += minutes * 60_000);
  // A requested link, with the hash the worker would have stored.
  const link = async () => {
    await signIn({ email: 'a@example.com' });
    const token = createAuthToken();
    rows.at(-1)!.tokenHash = await hashAuthToken(token);
    return token;
  };
  const open = (token: string) => app.inject({ method: 'GET', url: `/auth/verify/${token}` });
  // What a browser sends for the confirm page's form.
  const post = (url: string, payload = '') =>
    app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload,
    });
  const press = (token: string) => post(`/auth/verify/${token}`);
  const clock = () => new Date(now);
  return { app, store, rows, sessions, jobs, signIn, wait, link, open, post, press, clock };
}

const APP_URL = 'http://app.example.com';

/** An HTML answer that is not cached, links back to sign in and sets no cookie. */
function expectPage(response: LightMyRequestResponse, statusCode: number) {
  expect(response.statusCode).toBe(statusCode);
  expect(response.headers['content-type']).toContain('text/html');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body).toContain(`href="${APP_URL}/"`);
  expect(response.headers['set-cookie']).toBeUndefined();
}

/** setup() with Date frozen, after one client IP has made 60 requests spread over the auth routes. */
async function flood() {
  // The flood limit counts by Date.now; everything else keeps real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());
  const context = setup();
  const { rows, signIn, open, press } = context;
  // open() and press() send from inject's default address, so sign-in does too.
  const ip = '127.0.0.1';
  const statuses = [(await signIn({ email: 'a@example.com' }, ip)).statusCode];
  const token = createAuthToken();
  rows[0]!.tokenHash = await hashAuthToken(token);
  for (let i = 1; i < 60; i++) {
    const response = await (i % 2 ? open : press)('A'.repeat(43));
    statuses.push(response.statusCode);
  }
  expect(statuses).toEqual([202, ...Array<number>(59).fill(404)]);
  return { ...context, ip, token };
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

  it('AC-8: opening a link shows one button that posts to the same path, and changes nothing', async () => {
    const { rows, sessions, link, open } = setup();
    const token = await link();

    const response = await open(token);

    expectPage(response, 200);
    const form = /<form[^>]*>/.exec(response.body)?.[0];
    expect(form).toContain('method="post"');
    expect(form).toContain(`action="/auth/verify/${token}"`);
    expect(response.body.match(/<button/g)).toHaveLength(1);
    expect(rows[0]!.usedAt).toBeNull();
    expect(sessions).toEqual([]);
  });

  it('AC-9: posting the form redirects to the app with a session cookie', async () => {
    const { rows, sessions, link, press, post, clock } = setup();
    const token = await link();

    const response = await press(token);

    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe(`${APP_URL}/`);
    const [cookie, ...attributes] = String(response.headers['set-cookie']).split('; ');
    expect(cookie).toMatch(/^ja_session=[A-Za-z0-9_-]{43}$/);
    expect(attributes).toEqual(
      expect.arrayContaining(['HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=2592000']),
    );
    expect(rows[0]!.usedAt).toEqual(clock());
    expect(sessions).toEqual([
      {
        email: 'a@example.com',
        tokenHash: await hashAuthToken(cookie!.slice('ja_session='.length)),
        createdAt: clock(),
        expiresAt: new Date(clock().getTime() + 30 * 24 * 60 * 60_000),
      },
    ]);
    // Only the verify routes take a form: a cross-site one still can't request a link.
    expect((await post('/auth/sign-in', 'email=a%40example.com')).statusCode).toBe(415);
  });

  it('AC-10: posting a used link again gets 410, no cookie and no second session', async () => {
    const { sessions, link, press } = setup();
    const token = await link();
    await press(token);

    const response = await press(token);

    expectPage(response, 410);
    expect(sessions).toHaveLength(1);
  });

  it('AC-11: a link posted 15 minutes and 1 second after its request gets 410', async () => {
    const { sessions, link, press, wait } = setup();
    const token = await link();
    wait(15 + 1 / 60);

    const response = await press(token);

    expectPage(response, 410);
    expect(sessions).toEqual([]);
  });

  it('AC-11: a link posted 14 minutes and 59 seconds after its request signs in', async () => {
    const { sessions, link, press, wait } = setup();
    const token = await link();
    wait(15 - 1 / 60);

    expect((await press(token)).statusCode).toBe(303);
    expect(sessions).toHaveLength(1);
  });

  it.each([
    ['an unknown token', 'A'.repeat(43)],
    ['a short token', 'abc'],
    ['a token with a bad character', `${'A'.repeat(42)}.`],
  ])('AC-12: %s gets 404 and no cookie, fetched or posted', async (_label, token) => {
    const { sessions, link, open, press } = setup();
    await link();

    expectPage(await open(token), 404);
    expectPage(await press(token), 404);
    expect(sessions).toEqual([]);
  });

  it('AC-21: the 61st auth request in a minute from one IP gets 429 on any auth route', async () => {
    const { app, store, rows, sessions, jobs, signIn, open, press, ip, token } = await flood();
    const calls = [
      vi.spyOn(store, 'createSignInToken'),
      vi.spyOn(store, 'findSignInToken'),
      vi.spyOn(store, 'startSession'),
    ];

    const held = [
      await signIn({ email: 'b@example.com' }, ip),
      await open(token),
      await press(token),
    ];

    for (const response of held) {
      expect(response.statusCode).toBe(429);
      expect(response.json()).toEqual({
        error: { code: 'too_many_requests', message: expect.any(String) },
      });
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    for (const call of calls) expect(call).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(jobs).toHaveLength(1);
    expect(sessions).toEqual([]);
    // Only the auth routes are limited.
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });

  it('AC-21: another IP is still served, and so is the first IP one minute later', async () => {
    const { jobs, signIn, wait, ip } = await flood();
    expect((await signIn({ email: 'b@example.com' }, ip)).statusCode).toBe(429);

    expect((await signIn({ email: 'c@example.com' }, '198.51.100.9')).statusCode).toBe(202);
    wait(1);
    vi.advanceTimersByTime(60_000);
    expect((await signIn({ email: 'b@example.com' }, ip)).statusCode).toBe(202);
    expect(jobs).toHaveLength(3);
  });
});
