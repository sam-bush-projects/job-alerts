import { randomUUID } from 'node:crypto';
import { createAuthToken, hashAuthToken } from '@job-alerts/shared';
import type { LightMyRequestResponse } from 'fastify';
import pino from 'pino';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { buildApp } from '../app.ts';
import type { AuthStore } from './auth.ts';
import { createAuthenticate } from './authenticate.ts';

function setup(appUrl = `${APP_URL}//`, logger = pino({ enabled: false })) {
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
    async findSession(tokenHash) {
      const found = sessions.find((session) => session.tokenHash === tokenHash);
      return found ? { userId: found.email, expiresAt: found.expiresAt } : null;
    },
    async endSession(tokenHash) {
      const index = sessions.findIndex((session) => session.tokenHash === tokenHash);
      if (index >= 0) sessions.splice(index, 1);
    },
    // A user's id is their address here.
    async deleteUser(userId) {
      const others = <T extends { email: string }>(list: T[]) =>
        list.splice(0, list.length, ...list.filter((item) => item.email !== userId));
      others(rows);
      others(sessions);
    },
  };
  const app = buildApp({
    logger,
    clock: () => new Date(now),
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    auth: {
      store,
      enqueueSignInLink: async (payload) => void jobs.push(payload),
      // The default has trailing slashes, which are stripped from redirects and links.
      appUrl,
    },
  });
  const signIn = (payload: object, remoteAddress = '203.0.113.7') =>
    app.inject({ method: 'POST', url: '/auth/sign-in', remoteAddress, payload });
  const wait = (minutes: number) => void (now += minutes * 60_000);
  // A requested link, with the hash the worker would have stored.
  const link = async (email = 'a@example.com') => {
    await signIn({ email });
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
  const signOut = (cookie?: string, type?: string, payload?: string) => {
    const headers = { ...(cookie && { cookie }), ...(type && { 'content-type': type }) };
    const body = payload === undefined ? {} : { payload };
    return app.inject({ method: 'POST', url: '/auth/sign-out', headers, ...body });
  };
  // A signed-in browser's `cookie` header.
  const session = async (email?: string) => {
    const response = await press(await link(email));
    return String(response.headers['set-cookie']).split('; ')[0]!;
  };
  // Who the real `authenticate` says a `cookie` header belongs to.
  app.get('/test/me', async (request) => {
    return { userId: await createAuthenticate({ store, clock })(request) };
  });
  const whoIs = async (cookie: string) =>
    (await app.inject({ url: '/test/me', headers: { cookie } })).json().userId;
  const api = {
    app,
    store,
    signIn,
    signOut,
    session,
    whoIs,
    link,
    open,
    post,
    press,
    wait,
    clock,
  };
  return { rows, sessions, jobs, ...api };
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

/** setup() after 20 links, for different addresses, from 20 /64s of one /56. */
async function fillOneNetwork() {
  const context = setup();
  for (let i = 0; i < 20; i++) {
    const subnet = (0x100 + i).toString(16); // 2001:db8:5:100::1 to 2001:db8:5:113::1
    await context.signIn({ email: `u${i}@example.com` }, `2001:db8:5:${subnet}::1`);
  }
  expect(context.jobs).toHaveLength(20);
  return context;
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
    const { app, rows, sessions, link, press, post, clock } = setup();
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
    const text = { 'content-type': 'text/plain' };
    const plain = await app.inject({
      method: 'POST',
      url: '/auth/sign-in',
      headers: text,
      payload: '{}',
    });
    expect(plain.statusCode).toBe(415);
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

  it('AC-14: signing out ends that session only and clears the cookie', async () => {
    const { sessions, session, signOut, whoIs } = setup();
    const cookie = await session();
    const other = await session();
    expect(await whoIs(cookie)).toBe('a@example.com');

    const response = await signOut(cookie);

    expect(response.statusCode).toBe(204);
    const [cleared, ...attributes] = String(response.headers['set-cookie']).split('; ');
    expect(cleared).toBe('ja_session=');
    expect(attributes).toEqual(
      expect.arrayContaining(['Max-Age=0', 'HttpOnly', 'SameSite=Lax', 'Path=/']),
    );
    expect(sessions).toHaveLength(1);
    expect(await whoIs(cookie)).toBeNull();
    expect(await whoIs(other)).toBe('a@example.com');
  });

  it.each([
    ['no cookie', undefined],
    ['an unknown cookie', `ja_session=${'A'.repeat(43)}`],
    ['a malformed cookie', 'ja_session=%E0%A4%A'],
  ])('AC-14: signing out with %s still gets 204', async (_label, cookie) => {
    const { sessions, session, signOut } = setup();
    await session();

    const response = await signOut(cookie);

    expect(response.statusCode).toBe(204);
    expect(String(response.headers['set-cookie'])).toContain('Max-Age=0');
    expect(sessions).toHaveLength(1);
  });

  it.each(['', '{}'])('AC-14: sign-out with JSON body "%s" ends the session', async (body) => {
    const { sessions, session, signOut } = setup();
    const response = await signOut(await session(), 'application/json', body);
    expect(response.statusCode).toBe(204);
    expect(String(response.headers['set-cookie'])).toContain('Max-Age=0');
    expect(sessions).toEqual([]);
  });

  const formTypes = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
  it.each(formTypes)('AC-14: a cross-site %s post signs no one out', async (type) => {
    const { sessions, session, signOut, whoIs } = setup();
    const cookie = await session();
    const response = await signOut(cookie, type, 'a=1');
    expect(response.statusCode).toBe(415);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(sessions).toHaveLength(1);
    expect(await whoIs(cookie)).toBe('a@example.com');
  });

  it.each([
    ['https://app.example.com', true],
    ['http://localhost:3001', false],
  ])('AC-15: with APP_URL %s, Secure on the session cookie is %s', async (appUrl, secure) => {
    const { link, press, signOut } = setup(appUrl);

    const signedIn = await press(await link());
    const signedOut = await signOut();

    for (const response of [signedIn, signedOut]) {
      const attributes = String(response.headers['set-cookie']).split('; ');
      expect(attributes.includes('Secure')).toBe(secure);
    }
  });

  it.each([
    ['used', 0],
    ['expired', 15 + 1 / 60],
  ])('AC-20: opening a %s link gets 410 with no form and no cookie', async (state, minutes) => {
    const { link, open, press, wait } = setup();
    const token = await link();
    if (state === 'used') await press(token);
    wait(minutes);

    const response = await open(token);

    expectPage(response, 410);
    expect(response.body).not.toMatch(/<form|<button/);
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });

  it('every verify page sends referrer-policy: no-referrer', async () => {
    const { link, open, press } = setup();
    const token = await link();
    const unknown = 'A'.repeat(43);

    const pages = [await open(token), await open(unknown), await press(unknown)];
    await press(token);
    pages.push(await press(token));

    expect(pages.map((page) => page.statusCode)).toEqual([200, 404, 404, 410]);
    for (const page of pages) expect(page.headers['referrer-policy']).toBe('no-referrer');
  });

  it('AC-17: no token, cookie value, hash, email or IP reaches a trace-level log', async () => {
    let output = '';
    const sink = { write: (line: string) => void (output += line) };
    const logger = pino({ level: 'trace' }, sink);
    const { app, store, jobs, signIn, signOut, session, whoIs, link, open, press, wait } = setup(
      undefined,
      logger,
    );
    const email = 'a@example.com';
    await signIn({ email: 'new@example.com' });
    await signIn({ email: 'A@Example.com ' });
    await signIn({ email: 'bad-address@@example.com' });
    for (let i = 0; i < 21; i++) await signIn({ email: `u${i % 3}@example.com` });
    wait(61);
    const token = await link();
    await open(token);
    const cookie = String((await press(token)).headers['set-cookie']).split('; ')[0]!;
    await whoIs(cookie);
    await open(token);
    await press(token);
    const expired = await link();
    wait(16);
    await press(expired);
    const unknown = 'B'.repeat(43);
    await open(unknown);
    await press(unknown);
    await signOut(cookie);
    await whoIs(cookie);
    await signOut();
    const other = await session();
    // A query error quotes its parameters, in the message and on the object.
    const failure = () =>
      Object.assign(new Error(`Failed query: insert\nparams: ${email},203.0.113.7`), {
        query: 'insert',
        params: [email, '203.0.113.7'],
        cause: new Error(`Key (email)=(${email}) from 203.0.113.7`),
      });
    const { createSignInToken } = store;
    store.createSignInToken = async () => Promise.reject(failure());
    const storeFailed = await signIn({ email });
    store.createSignInToken = createSignInToken;
    wait(61);
    const queued = jobs.length;
    jobs.push = () => {
      throw failure();
    };
    const enqueueFailed = await signIn({ email });

    expect([storeFailed.statusCode, enqueueFailed.statusCode]).toEqual([500, 500]);
    expect(jobs).toHaveLength(queued);
    await app.close();
    const errors = output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { level: number; route?: string })
      .filter(({ level }) => level === 50);
    expect(errors.map(({ route }) => route)).toEqual(['/auth/sign-in', '/auth/sign-in']);
    const secrets = [token, expired, unknown, cookie.split('=')[1]!, other.split('=')[1]!];
    const hashes = await Promise.all(secrets.map((secret) => hashAuthToken(secret)));
    const personal = ['@example.com', '%40example.com', '203.0.113.7', '127.0.0.1'];
    for (const secret of [...secrets, ...hashes, ...personal])
      expect(output.toLowerCase()).not.toContain(secret.toLowerCase());
  });

  it('AC-21: the 61st auth request in a minute from one IP gets 429 on any auth route', async () => {
    const { app, store, rows, sessions, jobs, signIn, signOut, open, press, ip, token } =
      await flood();
    const calls = [
      vi.spyOn(store, 'createSignInToken'),
      vi.spyOn(store, 'findSignInToken'),
      vi.spyOn(store, 'startSession'),
      vi.spyOn(store, 'endSession'),
    ];

    const held = [
      await signIn({ email: 'b@example.com' }, ip),
      await open(token),
      await press(token),
      // A well-formed cookie, so an unheld sign-out would reach the store.
      await signOut(`ja_session=${'A'.repeat(43)}`),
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

  it('AC-22: the 21st link from one IPv6 /56 gets the same 202 and no job, unlike the next /56', async () => {
    const { jobs, signIn } = await fillOneNetwork();

    // The last address of the /56, in a /64 that has asked for nothing.
    const last = '2001:db8:5:1ff:ffff:ffff:ffff:ffff';
    const held = await signIn({ email: 'u20@example.com' }, last);

    expect([held.statusCode, held.json()]).toEqual([202, { ok: true }]);
    expect(jobs).toHaveLength(20);
    await signIn({ email: 'u20@example.com' }, '2001:db8:5:200::1');
    expect(jobs).toHaveLength(21);
  });

  it('AC-22: an IPv6 request is stored as its /56 network', async () => {
    const { rows } = await fillOneNetwork();

    expect(rows.map((row) => row.requestIp)).toEqual(Array<string>(20).fill('2001:db8:5:100::'));
  });

  it('AC-22: an IPv4 client shares one count in its plain and IPv4-mapped forms', async () => {
    const { jobs, signIn } = setup();
    const forms = ['203.0.113.7', '::ffff:203.0.113.7'];
    for (let i = 0; i < 20; i++) await signIn({ email: `u${i}@example.com` }, forms[i % 2]);
    expect(jobs).toHaveLength(20);

    for (const form of forms) {
      const held = await signIn({ email: 'u20@example.com' }, form);
      expect([held.statusCode, held.json()]).toEqual([202, { ok: true }]);
    }

    expect(jobs).toHaveLength(20);
    // Mapped clients are not lumped together as one IPv6 network.
    await signIn({ email: 'u20@example.com' }, '::ffff:198.51.100.9');
    expect(jobs).toHaveLength(21);
  });
});

describe('launch-pages', () => {
  const account = () => {
    const context = setup();
    const deleteUser = vi.spyOn(context.store, 'deleteUser');
    const remove = (cookie?: string) =>
      context.app.inject({
        method: 'DELETE',
        url: '/auth/account',
        headers: cookie ? { cookie } : {},
      });
    return { ...context, deleteUser, remove };
  };

  it('AC-6: a valid session deletes exactly that user and clears the cookie', async () => {
    const { rows, sessions, session, whoIs, deleteUser, remove } = account();
    const cookie = await session('a@example.com');
    const other = await session('b@example.com');

    const response = await remove(cookie);

    expect(response.statusCode).toBe(204);
    const [cleared, ...attributes] = String(response.headers['set-cookie']).split('; ');
    expect(cleared).toBe('ja_session=');
    expect(attributes).toEqual(
      expect.arrayContaining(['Max-Age=0', 'HttpOnly', 'SameSite=Lax', 'Path=/']),
    );
    expect(deleteUser.mock.calls).toEqual([['a@example.com']]);
    expect([...rows, ...sessions].map((item) => item.email)).toEqual([
      'b@example.com',
      'b@example.com',
    ]);
    expect(await whoIs(other)).toBe('b@example.com');
  });

  it.each([
    ['no cookie', () => undefined, 0],
    ['an unknown token', () => `ja_session=${'A'.repeat(43)}`, 0],
    ['an expired session', (cookie: string) => cookie, 30 * 24 * 60 + 1],
  ])('AC-6: %s gets 401 and deletes nothing', async (_label, sent, minutes) => {
    const { rows, sessions, session, wait, deleteUser, remove } = account();
    const cookie = await session();
    wait(minutes);

    const response = await remove(sent(cookie));

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: { code: 'unauthorized', message: expect.any(String) },
    });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(deleteUser).not.toHaveBeenCalled();
    expect([rows.length, sessions.length]).toEqual([1, 1]);
  });

  it("AC-6: a store failure gets 500 and doesn't clear the cookie", async () => {
    const { session, deleteUser, remove } = account();
    const cookie = await session();
    deleteUser.mockRejectedValue(new Error('auth store: could not delete a user'));

    const response = await remove(cookie);

    expect(response.statusCode).toBe(500);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(deleteUser).toHaveBeenCalledTimes(1);
  });
});
