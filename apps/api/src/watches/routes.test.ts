import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { NewWatch, Watch, WatchPatch } from '@job-alerts/shared';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { MAX_WATCHES_PER_USER, type Authenticate, type WatchStore } from './watches.ts';

const T1 = new Date('2026-12-01T10:00:00.000Z');
const ALICE = randomUUID();
const BOB = randomUUID();
const asAlice = { 'x-test-user': ALICE };
const asBob = { 'x-test-user': BOB };
const VALID = { url: 'https://example.com/careers', include: ['engineer'], exclude: ['senior'] };

/** In-memory store that behaves like the SQL: scoped to the user, limit of 20, newest first. */
function setup(options: { logger?: pino.Logger } = {}) {
  const rows: (Watch & { userId: string })[] = [];
  const storeCalls: string[] = [];
  const authCalls: string[] = [];
  let sequence = 0;

  const authenticate: Authenticate = async (request) => {
    authCalls.push(request.method);
    const header = request.headers['x-test-user'];
    return typeof header === 'string' ? header : null;
  };
  const strip = ({ userId: _userId, ...watch }: Watch & { userId: string }): Watch => watch;
  const store: WatchStore = {
    async list(userId) {
      storeCalls.push('list');
      return rows
        .filter((row) => row.userId === userId)
        .toReversed()
        .map(strip);
    },
    async create(userId, input: NewWatch) {
      storeCalls.push('create');
      if (rows.filter((row) => row.userId === userId).length >= MAX_WATCHES_PER_USER)
        return 'limit';
      const row = {
        id: randomUUID(),
        userId,
        url: input.url,
        include: input.include,
        exclude: input.exclude,
        paused: false,
        createdAt: new Date(T1.getTime() + sequence++ * 1000).toISOString(),
        health: {
          status: 'ok' as const,
          consecutiveFailures: 0,
          lastCheckedAt: null,
          lastSucceededAt: null,
          lastChangedAt: null,
          lastPostingCount: null,
        },
      };
      rows.push(row);
      return strip(row);
    },
    async update(userId, id, patch: WatchPatch) {
      storeCalls.push('update');
      const row = rows.find((r) => r.id === id && r.userId === userId);
      if (!row) return null;
      if (patch.include) row.include = patch.include;
      if (patch.exclude) row.exclude = patch.exclude;
      if (patch.paused !== undefined) row.paused = patch.paused;
      return strip(row);
    },
    async remove(userId, id) {
      storeCalls.push('remove');
      const index = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    },
  };
  const app = buildApp({
    logger: options.logger ?? pino({ enabled: false }),
    clock: () => T1,
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    watches: { authenticate, store },
  });
  const create = async (headers: Record<string, string>, body: unknown = VALID) =>
    app.inject({ method: 'POST', url: '/watches', headers, payload: body as object });
  return { app, rows, storeCalls, authCalls, create };
}

function expectErrorShape(body: string, code: string) {
  const parsed = JSON.parse(body) as { error: { code: unknown; message: unknown } };
  expect(parsed.error.code).toBe(code);
  expect(typeof parsed.error.message).toBe('string');
}

describe('watch-management', () => {
  it('AC-10: POST /watches with a valid body answers 201 with the watch, not paused, and GET lists it', async () => {
    const { app, create } = setup();

    const created = await create(asAlice);

    expect(created.statusCode).toBe(201);
    const watch = created.json<Watch>();
    expect(watch).toMatchObject({ ...VALID, paused: false });
    expect(typeof watch.id).toBe('string');
    expect(typeof watch.createdAt).toBe('string');

    const listed = await app.inject({ method: 'GET', url: '/watches', headers: asAlice });
    expect(listed.statusCode).toBe(200);
    expect(listed.json<Watch[]>()).toEqual([watch]);
  });

  it('AC-10: the response never exposes the owner', async () => {
    const { create } = setup();
    const created = await create(asAlice);
    expect(created.json()).not.toHaveProperty('userId');
  });

  it('AC-10: PATCH pauses and resumes the watch and DELETE answers 204', async () => {
    const { app, create } = setup();
    const { id } = (await create(asAlice)).json<Watch>();

    const paused = await app.inject({
      method: 'PATCH',
      url: `/watches/${id}`,
      headers: asAlice,
      payload: { paused: true },
    });
    expect(paused.statusCode).toBe(200);
    expect(paused.json<Watch>().paused).toBe(true);

    const keywords = await app.inject({
      method: 'PATCH',
      url: `/watches/${id}`,
      headers: asAlice,
      payload: { include: ['designer'] },
    });
    expect(keywords.statusCode).toBe(200);
    expect(keywords.json<Watch>()).toMatchObject({ include: ['designer'], paused: true });

    const removed = await app.inject({
      method: 'DELETE',
      url: `/watches/${id}`,
      headers: asAlice,
    });
    expect(removed.statusCode).toBe(204);
    const listed = await app.inject({ method: 'GET', url: '/watches', headers: asAlice });
    expect(listed.json()).toEqual([]);
  });

  it('AC-11: every /watches route answers 401 with the error shape and touches no store', async () => {
    const { app, storeCalls } = setup();
    const id = randomUUID();
    const requests = [
      { method: 'GET', url: '/watches' },
      { method: 'POST', url: '/watches', payload: VALID },
      { method: 'PATCH', url: `/watches/${id}`, payload: { paused: true } },
      { method: 'DELETE', url: `/watches/${id}` },
    ] as const;

    for (const request of requests) {
      const response = await app.inject(request);
      expect(response.statusCode, `${request.method} ${request.url}`).toBe(401);
      expectErrorShape(response.body, 'unauthorized');
    }
    expect(storeCalls).toHaveLength(0);
  });

  it('AC-11: an unauthenticated request with an invalid body still answers 401', async () => {
    const { app, storeCalls } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/watches',
      payload: { url: 'ftp://example.com' },
    });
    expect(response.statusCode).toBe(401);
    expect(storeCalls).toHaveLength(0);
  });

  const longUrl = `https://example.com/${'a'.repeat(2048)}`;
  const tooMany = Array.from({ length: 21 }, (_, i) => `word${i}`);
  it.each([
    ['a non-http scheme', { ...VALID, url: 'ftp://example.com/jobs' }],
    ['a script URL', { ...VALID, url: 'javascript:alert(1)' }],
    ['a URL over 2048 characters', { ...VALID, url: longUrl }],
    ['a username in the URL', { ...VALID, url: 'https://user@example.com/jobs' }],
    ['a password in the URL', { ...VALID, url: 'https://user:pw@example.com/jobs' }],
    ['more than 20 include keywords', { ...VALID, include: tooMany }],
    ['more than 20 exclude keywords', { ...VALID, exclude: tooMany }],
    ['no url', { include: [], exclude: [] }],
    ['an unknown key', { ...VALID, userId: randomUUID() }],
  ])('AC-12: POST with %s answers 400 and creates nothing', async (_case, body) => {
    const { app, rows, storeCalls, create } = setup();

    const response = await create(asAlice, body);

    expect(response.statusCode).toBe(400);
    expectErrorShape(response.body, 'bad_request');
    expect(rows).toHaveLength(0);
    expect(storeCalls).toHaveLength(0);
    const listed = await app.inject({ method: 'GET', url: '/watches', headers: asAlice });
    expect(listed.json()).toEqual([]);
  });

  it('AC-13: the 21st watch answers 409 and the user still has 20', async () => {
    const { app, create } = setup();
    for (let i = 0; i < MAX_WATCHES_PER_USER; i++) {
      expect((await create(asAlice)).statusCode).toBe(201);
    }

    const refused = await create(asAlice);

    expect(MAX_WATCHES_PER_USER).toBe(20);
    expect(refused.statusCode).toBe(409);
    expectErrorShape(refused.body, 'watch_limit_reached');
    const listed = await app.inject({ method: 'GET', url: '/watches', headers: asAlice });
    expect(listed.json<Watch[]>()).toHaveLength(20);
    expect((await create(asBob)).statusCode).toBe(201);
  });

  it('AC-17: a patch containing url answers 400 and the watch is unchanged', async () => {
    const { app, create, storeCalls } = setup();
    const created = (await create(asAlice)).json<Watch>();
    storeCalls.length = 0;

    for (const payload of [
      { url: 'https://example.com/other' },
      { url: 'https://example.com/other', paused: true },
    ]) {
      const response = await app.inject({
        method: 'PATCH',
        url: `/watches/${created.id}`,
        headers: asAlice,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expectErrorShape(response.body, 'bad_request');
    }

    expect(storeCalls).toHaveLength(0);
    const listed = await app.inject({ method: 'GET', url: '/watches', headers: asAlice });
    expect(listed.json<Watch[]>()).toEqual([created]);
  });

  it('PATCH with an id that is not a uuid answers 404 and does not call the store', async () => {
    const { app, storeCalls } = setup();

    const response = await app.inject({
      method: 'PATCH',
      url: '/watches/not-a-uuid',
      headers: asAlice,
      payload: { paused: true },
    });

    expect(response.statusCode).toBe(404);
    expectErrorShape(response.body, 'not_found');
    expect(storeCalls).toHaveLength(0);
  });

  it('PATCH with an empty object answers 400', async () => {
    const { app, create } = setup();
    const { id } = (await create(asAlice)).json<Watch>();

    const response = await app.inject({
      method: 'PATCH',
      url: `/watches/${id}`,
      headers: asAlice,
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expectErrorShape(response.body, 'bad_request');
  });

  it('PATCH and DELETE of an unknown or foreign watch answer 404', async () => {
    const { app, create } = setup();
    const { id } = (await create(asAlice)).json<Watch>();

    for (const [headers, target] of [
      [asAlice, randomUUID()],
      [asBob, id],
    ] as const) {
      const patch = await app.inject({
        method: 'PATCH',
        url: `/watches/${target}`,
        headers,
        payload: { paused: true },
      });
      const remove = await app.inject({ method: 'DELETE', url: `/watches/${target}`, headers });
      expect(patch.statusCode).toBe(404);
      expect(remove.statusCode).toBe(404);
      expectErrorShape(remove.body, 'not_found');
    }
  });

  it('POST with a form body answers 415 and does not call the store', async () => {
    const { app, storeCalls } = setup();

    const response = await app.inject({
      method: 'POST',
      url: '/watches',
      headers: { ...asAlice, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'url=https%3A%2F%2Fexample.com&include=engineer',
    });

    expect(response.statusCode).toBe(415);
    expectErrorShape(response.body, 'unsupported_media_type');
    expect(storeCalls).toHaveLength(0);
  });

  it('logs do not contain the keywords of an invalid or rejected request', async () => {
    const chunks: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(String(chunk));
        callback();
      },
    });
    const { app } = setup({ logger: pino({ level: 'trace' }, sink) });
    const secret = 'zxqv-private-keyword';

    await app.inject({
      method: 'POST',
      url: '/watches',
      headers: { ...asAlice, 'content-type': 'application/json' },
      payload: `{"url":"https://example.com","include":["${secret}"],"exclude":[`,
    });
    await app.inject({
      method: 'POST',
      url: '/watches',
      headers: asAlice,
      payload: { url: 'ftp://example.com', include: [secret], exclude: [] },
    });

    const output = chunks.join('');
    expect(output.length).toBeGreaterThan(0);
    expect(output).not.toContain(secret);
  });
});
