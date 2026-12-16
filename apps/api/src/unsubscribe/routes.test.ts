import { Writable } from 'node:stream';
import { createUnsubscribeToken } from '@job-alerts/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import type { PauseWatch } from './store.ts';

// The page and one-click endpoint behind every alert email's unsubscribe link
// (docs/specs/watch-management.md). The store is a fake; store.int.test.ts covers Postgres.

const SECRET = 'test-unsubscribe-secret-of-32-characters';
const WATCH_ID = '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3d';
const PAUSED_AT = new Date('2026-12-01T10:00:00.000Z');

/** A watch store with one watch, or none. Records every pause. */
function fakeStore(exists = true) {
  const watch = { pausedAt: null as Date | null };
  const calls: string[] = [];
  const pauseWatch: PauseWatch = async (watchId) => {
    calls.push(watchId);
    if (!exists || watchId !== WATCH_ID) return 'missing';
    watch.pausedAt ??= PAUSED_AT;
    return 'paused';
  };
  return { watch, calls, pauseWatch };
}

const apps: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

function setup(exists = true) {
  const store = fakeStore(exists);
  const lines: string[] = [];
  const logStream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  const app = buildApp({
    unsubscribeSecret: SECRET,
    pauseWatch: store.pauseWatch,
    logger: { level: 'info', stream: logStream },
  });
  apps.push(app);
  return { app, store, lines };
}

const oneClick = {
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  payload: 'List-Unsubscribe=One-Click',
};

describe('watch-management', () => {
  it('AC-18: GET shows a page whose form posts to the same path, and pauses nothing', async () => {
    const { app, store } = setup();
    const token = await createUnsubscribeToken(WATCH_ID, SECRET);

    const response = await app.inject({ method: 'GET', url: `/unsubscribe/${token}` });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.body).toMatch(/<form method="post" action="\/unsubscribe\/[^"]+">/);
    expect(response.body).toContain(`action="/unsubscribe/${token}"`);
    expect(store.calls).toEqual([]);
    expect(store.watch.pausedAt).toBeNull();
  });

  it('AC-19: a one-click POST without a cookie pauses the watch, and a second one changes nothing', async () => {
    const { app, store } = setup();
    const url = `/unsubscribe/${await createUnsubscribeToken(WATCH_ID, SECRET)}`;

    const first = await app.inject({ method: 'POST', url, ...oneClick });
    expect(first.statusCode).toBe(200);
    expect(store.watch.pausedAt).toEqual(PAUSED_AT);

    const second = await app.inject({ method: 'POST', url, ...oneClick });
    expect(second.statusCode).toBe(200);
    expect(store.watch.pausedAt).toEqual(PAUSED_AT);
    expect(store.calls).toEqual([WATCH_ID, WATCH_ID]);
  });

  it('AC-19: the page’s own button (an empty form post) pauses the watch too', async () => {
    const { app, store } = setup();
    const url = `/unsubscribe/${await createUnsubscribeToken(WATCH_ID, SECRET)}`;

    const response = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: '',
    });

    expect(response.statusCode).toBe(200);
    expect(store.watch.pausedAt).toEqual(PAUSED_AT);
  });

  it.each(['GET', 'POST'] as const)(
    'AC-20: %s with a changed signature answers 404 and changes nothing',
    async (method) => {
      const { app, store } = setup();
      const token = await createUnsubscribeToken(WATCH_ID, SECRET);
      const last = token.at(-1) === 'A' ? 'B' : 'A';
      const tampered = `${token.slice(0, -1)}${last}`;

      const response = await app.inject({
        method,
        url: `/unsubscribe/${tampered}`,
        ...(method === 'POST' ? oneClick : {}),
      });

      expect(response.statusCode).toBe(404);
      expect(store.calls).toEqual([]);
    },
  );

  it('AC-20: a token made with another secret answers 404', async () => {
    const { app, store } = setup();
    const token = await createUnsubscribeToken(WATCH_ID, 'another-secret-that-is-32-characters!');

    const response = await app.inject({
      method: 'POST',
      url: `/unsubscribe/${token}`,
      ...oneClick,
    });

    expect(response.statusCode).toBe(404);
    expect(store.calls).toEqual([]);
  });

  it('AC-21: a valid token for a deleted watch answers 200', async () => {
    const { app } = setup(false);
    const url = `/unsubscribe/${await createUnsubscribeToken(WATCH_ID, SECRET)}`;

    const response = await app.inject({ method: 'POST', url, ...oneClick });

    expect(response.statusCode).toBe(200);
  });

  it('AC-22: request logs contain neither the token nor an email address', async () => {
    const { app, lines } = setup();
    const token = await createUnsubscribeToken(WATCH_ID, SECRET);

    await app.inject({ method: 'GET', url: `/unsubscribe/${token}?email=me@example.com` });
    await app.inject({ method: 'POST', url: `/unsubscribe/${token}`, ...oneClick });
    await app.inject({ method: 'POST', url: `/unsubscribe/${token}x`, ...oneClick });

    const log = lines.join('');
    expect(lines.length).toBeGreaterThan(0);
    expect(log).not.toContain(token.split('.')[1]);
    expect(log).not.toContain('@');
  });
});
