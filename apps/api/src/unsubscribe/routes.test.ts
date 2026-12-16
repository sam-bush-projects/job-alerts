import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { createUnsubscribeToken } from '@job-alerts/shared';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import type { PauseWatch } from './unsubscribe.ts';

const SECRET = 'test-unsubscribe-secret-0123456789abcdef';
const T1 = new Date('2026-12-01T10:00:00.000Z');
const T2 = new Date('2026-12-02T10:00:00.000Z');
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** In-memory store that behaves like the SQL: sets pausedAt only when null, no-op for unknown ids. */
function setup(options: { logger?: pino.Logger } = {}) {
  const watches = new Map<string, { pausedAt: Date | null }>();
  const calls: string[] = [];
  let now = T1;
  const pauseWatch: PauseWatch = async (watchId, at) => {
    calls.push(watchId);
    const row = watches.get(watchId);
    if (row && row.pausedAt === null) row.pausedAt = at;
  };
  const app = buildApp({
    logger: options.logger ?? pino({ enabled: false }),
    clock: () => now,
    unsubscribe: { secret: SECRET, pauseWatch },
  });
  const addWatch = () => {
    const id = randomUUID();
    watches.set(id, { pausedAt: null });
    return id;
  };
  return {
    app,
    watches,
    calls,
    addWatch,
    setNow: (date: Date) => (now = date),
  };
}

function changeLastChar(token: string): string {
  const last = token.at(-1)!;
  return token.slice(0, -1) + (last === 'A' ? 'B' : 'A');
}

function expectErrorShape(body: string) {
  const parsed = JSON.parse(body) as { error: { code: unknown; message: unknown } };
  expect(typeof parsed.error.code).toBe('string');
  expect(typeof parsed.error.message).toBe('string');
}

describe('watch-management', () => {
  it('AC-18: GET with a valid token answers 200 HTML with a form posting to the same path and pauses nothing', async () => {
    const { app, addWatch, watches, calls } = setup();
    const id = addWatch();
    const token = await createUnsubscribeToken(id, SECRET);

    const response = await app.inject({ method: 'GET', url: `/unsubscribe/${token}` });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.body).toMatch(/<form[^>]*method="post"/i);
    expect(response.body).toContain(`action="/unsubscribe/${token}"`);
    expect(response.body).toMatch(/<button[^>]*type="submit"|<input[^>]*type="submit"/i);
    expect(calls).toHaveLength(0);
    expect(watches.get(id)!.pausedAt).toBeNull();
  });

  it('AC-19: POST with List-Unsubscribe=One-Click and no cookie pauses the watch; a second POST keeps pausedAt', async () => {
    const { app, addWatch, watches, setNow } = setup();
    const id = addWatch();
    const token = await createUnsubscribeToken(id, SECRET);
    const request = () =>
      app.inject({
        method: 'POST',
        url: `/unsubscribe/${token}`,
        headers: FORM,
        payload: 'List-Unsubscribe=One-Click',
      });

    const first = await request();
    expect(first.statusCode).toBe(200);
    expect(watches.get(id)!.pausedAt).toEqual(T1);

    setNow(T2);
    const second = await request();
    expect(second.statusCode).toBe(200);
    expect(watches.get(id)!.pausedAt).toEqual(T1);
  });

  it('AC-19: POST with a multipart/form-data List-Unsubscribe=One-Click part pauses the watch', async () => {
    const { app, addWatch, watches } = setup();
    const id = addWatch();
    const token = await createUnsubscribeToken(id, SECRET);
    const boundary = '----job-alerts-test-boundary';
    const payload =
      `--${boundary}\r\n` +
      'Content-Disposition: form-data; name="List-Unsubscribe"\r\n\r\n' +
      'One-Click\r\n' +
      `--${boundary}--\r\n`;

    const response = await app.inject({
      method: 'POST',
      url: `/unsubscribe/${token}`,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });

    expect(response.statusCode).toBe(200);
    expect(watches.get(id)!.pausedAt).toEqual(T1);
  });

  it('AC-19: POST with an empty form body (the page button) pauses the watch', async () => {
    const { app, addWatch, watches } = setup();
    const id = addWatch();
    const token = await createUnsubscribeToken(id, SECRET);

    const response = await app.inject({
      method: 'POST',
      url: `/unsubscribe/${token}`,
      headers: FORM,
      payload: '',
    });

    expect(response.statusCode).toBe(200);
    expect(watches.get(id)!.pausedAt).toEqual(T1);
  });

  it('AC-20: a token with a changed signature answers 404 on GET and POST and changes nothing', async () => {
    const { app, addWatch, watches, calls } = setup();
    const id = addWatch();
    const token = changeLastChar(await createUnsubscribeToken(id, SECRET));

    const get = await app.inject({ method: 'GET', url: `/unsubscribe/${token}` });
    const post = await app.inject({
      method: 'POST',
      url: `/unsubscribe/${token}`,
      headers: FORM,
      payload: 'List-Unsubscribe=One-Click',
    });

    expect(get.statusCode).toBe(404);
    expect(post.statusCode).toBe(404);
    expectErrorShape(get.body);
    expectErrorShape(post.body);
    expect(calls).toHaveLength(0);
    expect(watches.get(id)!.pausedAt).toBeNull();
  });

  it('AC-20: tokens signed with another secret or malformed answer 404 and change nothing', async () => {
    const { app, addWatch, watches, calls } = setup();
    const id = addWatch();
    const tokens = [
      await createUnsubscribeToken(id, 'another-secret-0123456789abcdef-xyz'),
      id,
      'no-dot-here',
      `${id}.`,
      `${id}.${'a'.repeat(200)}`,
    ];

    for (const token of tokens) {
      const get = await app.inject({ method: 'GET', url: `/unsubscribe/${token}` });
      const post = await app.inject({
        method: 'POST',
        url: `/unsubscribe/${token}`,
        headers: FORM,
        payload: 'List-Unsubscribe=One-Click',
      });
      expect(get.statusCode).toBe(404);
      expect(post.statusCode).toBe(404);
      expectErrorShape(post.body);
    }
    expect(calls).toHaveLength(0);
    expect(watches.get(id)!.pausedAt).toBeNull();
  });

  it('AC-21: a valid token for a deleted watch answers 200 on POST', async () => {
    const { app } = setup();
    const token = await createUnsubscribeToken(randomUUID(), SECRET);

    const response = await app.inject({
      method: 'POST',
      url: `/unsubscribe/${token}`,
      headers: FORM,
      payload: 'List-Unsubscribe=One-Click',
    });

    expect(response.statusCode).toBe(200);
  });

  it('AC-22: logs contain neither the token, its signature nor an email address', async () => {
    const chunks: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(String(chunk));
        callback();
      },
    });
    const { app, addWatch } = setup({ logger: pino({ level: 'trace' }, sink) });
    const validToken = await createUnsubscribeToken(addWatch(), SECRET);
    const deletedToken = await createUnsubscribeToken(randomUUID(), SECRET);
    const badToken = changeLastChar(await createUnsubscribeToken(randomUUID(), SECRET));
    const tokens = [validToken, deletedToken, badToken];

    for (const token of tokens) {
      await app.inject({ method: 'GET', url: `/unsubscribe/${token}` });
      await app.inject({
        method: 'POST',
        url: `/unsubscribe/${token}`,
        headers: FORM,
        payload: 'List-Unsubscribe=One-Click',
      });
    }
    await app.inject({ method: 'GET', url: '/no-such-route' });

    const output = chunks.join('');
    expect(output.length).toBeGreaterThan(0);
    for (const token of tokens) {
      expect(output).not.toContain(token);
      expect(output).not.toContain(token.slice(token.lastIndexOf('.') + 1));
    }
    expect(output).not.toMatch(/[^\s"@]+@[^\s"@]+\.[^\s"@]+/);
  });
});
