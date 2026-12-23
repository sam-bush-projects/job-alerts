import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.ts';
import type { AuthStore } from './auth/auth.ts';
import { parseEnv } from './env.ts';

const VALID = {
  DATABASE_URL: 'postgres://user:pw@localhost:5432/db',
  UNSUBSCRIBE_SECRET: 'test-unsubscribe-secret-0123456789abcdef',
  REDIS_URL: 'redis://localhost:6379',
  APP_URL: 'http://localhost:3001',
};

/** request.ip as the sign-in route hands it to the store, for a request relayed for 203.0.113.7. */
async function requestIp(TRUST_PROXY: string | undefined, remoteAddress: string) {
  const createSignInToken = vi.fn<AuthStore['createSignInToken']>(async () => null);
  const trustProxy = parseEnv({ ...VALID, TRUST_PROXY }).TRUST_PROXY;
  const app = buildApp({
    logger: pino({ enabled: false }),
    clock: () => new Date('2026-12-23T10:00:00.000Z'),
    unsubscribe: { secret: VALID.UNSUBSCRIBE_SECRET, pauseWatch: vi.fn() },
    auth: {
      store: { createSignInToken } as unknown as AuthStore,
      enqueueSignInLink: vi.fn(),
      appUrl: 'http://localhost:3001',
    },
    ...(trustProxy === undefined ? {} : { trustProxy }),
  });
  const response = await app.inject({
    method: 'POST',
    url: '/auth/sign-in',
    remoteAddress,
    headers: { 'x-forwarded-for': '203.0.113.7' },
    payload: { email: 'visitor@example.com' },
  });
  expect(response.statusCode).toBe(202);
  return createSignInToken.mock.calls[0]?.[0].requestIp;
}

describe('kubernetes-deploy', () => {
  it('AC-11: request.ip is the forwarded address only behind a TRUST_PROXY range', async () => {
    expect(await requestIp('10.0.0.0/8', '10.1.2.3')).toBe('203.0.113.7');
    expect(await requestIp(undefined, '10.1.2.3')).toBe('10.1.2.3');
    // A sender outside the range can't choose its own address.
    expect(await requestIp('10.0.0.0/8', '198.51.100.9')).toBe('198.51.100.9');
  });
});
