import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.ts';
import type { AuthStore } from './auth/auth.ts';
import type { WatchStore } from './watches/watches.ts';

describe('kubernetes-deploy', () => {
  it('AC-1: GET /healthz answers 200 ok with no credentials, no database call and no info log', async () => {
    const logs: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        logs.push(String(chunk));
        done();
      },
    });
    // Every way to the database: each fake records a call, and the empty store throws on any.
    const database = vi.fn();
    const app = buildApp({
      logger: pino({ level: 'info' }, stream),
      clock: () => new Date('2026-12-23T10:00:00.000Z'),
      unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: database },
      watches: { authenticate: database, store: {} as WatchStore },
      auth: {
        store: { createSignInToken: database } as unknown as AuthStore,
        enqueueSignInLink: database,
        appUrl: 'http://localhost:3001',
      },
    });

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(database).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
    // Guards the capture: other requests are still logged at info.
    await app.inject({ method: 'GET', url: '/not-a-route' });
    expect(logs).toHaveLength(1);
  });
});
