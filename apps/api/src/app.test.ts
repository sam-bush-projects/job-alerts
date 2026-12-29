import { randomUUID } from 'node:crypto';
import { createAuthToken, hashAuthToken, type Watch } from '@job-alerts/shared';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { buildApiApp } from './app.ts';
import type { AuthStore } from './auth/auth.ts';
import type { WatchStore } from './watches/watches.ts';

const NOW = new Date('2026-12-05T10:00:00.000Z');
const USER_ID = '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3d';
const WATCH: Watch = {
  id: '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3e',
  url: 'https://example.com/careers',
  include: ['engineer'],
  exclude: [],
  paused: false,
  createdAt: NOW.toISOString(),
  health: {
    status: 'ok',
    consecutiveFailures: 0,
    lastCheckedAt: null,
    lastSucceededAt: null,
    lastChangedAt: null,
    lastPostingCount: null,
  },
};

/** The app as main.ts wires it, over in-memory stores that hold one user with one watch. */
function setup() {
  const links = new Map<string, { tokenHash?: string; expiresAt: Date; usedAt: Date | null }>();
  const sessions = new Map<string, { userId: string; expiresAt: Date }>();
  const findLink = (hash: string) => [...links.values()].find((link) => link.tokenHash === hash);
  const store: AuthStore = {
    async createSignInToken({ expiresAt }) {
      const id = randomUUID();
      links.set(id, { expiresAt, usedAt: null });
      return { id };
    },
    findSignInToken: async (hash) => findLink(hash) ?? null,
    async startSession({ signInTokenHash, sessionTokenHash, now, expiresAt }) {
      findLink(signInTokenHash)!.usedAt = now;
      sessions.set(sessionTokenHash, { userId: USER_ID, expiresAt });
      return true;
    },
    findSession: async (hash) => sessions.get(hash) ?? null,
    endSession: async (hash) => void sessions.delete(hash),
    deleteUser: async () => {},
  };
  const watchStore: WatchStore = {
    list: async (userId) => (userId === USER_ID ? [WATCH] : []),
    create: async () => 'limit',
    update: async () => null,
    remove: async () => false,
  };
  const jobs: { signInTokenId: string }[] = [];
  const app = buildApiApp({
    logger: pino({ enabled: false }),
    clock: () => NOW,
    unsubscribe: { secret: 'test-unsubscribe-secret-0123456789abcdef', pauseWatch: async () => {} },
    auth: {
      store,
      enqueueSignInLink: async (payload) => void jobs.push(payload),
      appUrl: 'http://app.example.com',
    },
    watchStore,
  });
  /** Signs in through the routes and returns the browser's `cookie` header. */
  const signIn = async () => {
    const payload = { email: 'a@example.com' };
    await app.inject({ method: 'POST', url: '/auth/sign-in', payload });
    const token = createAuthToken();
    links.get(jobs[0]!.signInTokenId)!.tokenHash = await hashAuthToken(token);
    const response = await app.inject({ method: 'POST', url: `/auth/verify/${token}` });
    return String(response.headers['set-cookie']).split('; ')[0]!;
  };
  return { app, signIn };
}

describe('auth-magic-link', () => {
  it("AC-16: GET /watches with a session cookie answers 200 with that user's watches", async () => {
    const { app, signIn } = setup();

    const response = await app.inject({ url: '/watches', headers: { cookie: await signIn() } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([WATCH]);
  });

  it.each([
    ['no cookie', {}],
    ['an unknown cookie', { cookie: `ja_session=${'A'.repeat(43)}` }],
  ])('AC-16: GET /watches with %s answers 401', async (_label, headers) => {
    const { app, signIn } = setup();
    await signIn();

    const response = await app.inject({ url: '/watches', headers });

    expect(response.statusCode).toBe(401);
  });

  it('AC-16: buildApiApp passes trustProxy through, so the sign-in limit counts the forwarded address', async () => {
    const createSignInToken = vi.fn<AuthStore['createSignInToken']>(async () => null);
    const app = buildApiApp({
      logger: pino({ enabled: false }),
      clock: () => NOW,
      unsubscribe: {
        secret: 'test-unsubscribe-secret-0123456789abcdef',
        pauseWatch: async () => {},
      },
      auth: {
        store: { createSignInToken } as unknown as AuthStore,
        enqueueSignInLink: async () => {},
        appUrl: 'http://app.example.com',
      },
      watchStore: {} as WatchStore,
      trustProxy: '10.0.0.0/8',
    });

    await app.inject({
      method: 'POST',
      url: '/auth/sign-in',
      remoteAddress: '10.1.2.3',
      headers: { 'x-forwarded-for': '203.0.113.7' },
      payload: { email: 'a@example.com' },
    });

    expect(createSignInToken).toHaveBeenCalledWith(
      expect.objectContaining({ requestIp: '203.0.113.7' }),
    );
  });
});
