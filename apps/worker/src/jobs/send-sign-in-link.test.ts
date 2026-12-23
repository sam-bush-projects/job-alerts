import { createHash } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createSignInEmailSender } from '../notify/send-alert-email.ts';
import type { Logger } from '../registry.ts';
import type { SignInTokenStore } from '../store/sign-in-token-store.ts';
import { processSendSignInLink } from './send-sign-in-link.ts';

const ROW_ID = '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3d';
const NOW = new Date('2026-12-05T10:00:00.000Z');

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const sent = () => Response.json({ id: 'email-1' });
// Resend's error messages can quote the address.
const refused = (status: number) => () =>
  Response.json({ name: 'error', message: 'refused dev@example.com' }, { status });

function setup(
  respond: () => Response,
  state: { usedAt?: Date; expiresAt?: Date } = {},
  logger?: Logger,
) {
  const saved: string[] = [];
  const logs: { level: string; args: unknown[] }[] = [];
  const log =
    (level: string) =>
    (...args: unknown[]) =>
      void logs.push({ level, args });
  const resend = vi.fn<typeof fetch>(async () => respond());
  const run = (attempt: number) =>
    processSendSignInLink(
      { signInTokenId: ROW_ID },
      {
        store: {
          async loadSignInToken(id) {
            const expiresAt = new Date(NOW.getTime() + 60_000);
            return { id, email: 'dev@example.com', expiresAt, usedAt: null, ...state };
          },
          saveTokenHash: async (_id, hash) => void saved.push(hash),
        },
        sendSignInEmail: createSignInEmailSender({
          apiKey: 'test-key',
          from: 'Job Alerts <alerts@example.com>',
          fetch: resend,
        }),
        appUrl: 'https://app.example.com',
        clock: () => NOW,
        logger: logger ?? {
          info: log('info'),
          warn: log('warn'),
          error: log('error'),
          debug: log('debug'),
        },
      },
      attempt,
    );
  return { run, resend, saved, logs };
}

describe('auth-magic-link', () => {
  it.each([
    ['used', { usedAt: NOW }],
    ['expired', { expiresAt: NOW }],
  ])('AC-6: a row that is %s sends nothing and the job completes', async (_label, state) => {
    const { run, resend, saved } = setup(sent, state);

    await expect(run(1)).resolves.toBeUndefined();

    expect(resend).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
  });

  it('AC-7: a 503 throws an error that BullMQ retries, without the address', async () => {
    const { run } = setup(refused(503));

    const error = await run(1).catch((thrown: Error) => thrown);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).not.toBe('UnrecoverableError');
    expect((error as Error).message).not.toContain('dev@example.com');
  });

  it('AC-7: a 422 completes the job and logs one warning without the address', async () => {
    const { run, resend, logs } = setup(refused(422));

    await expect(run(1)).resolves.toBeUndefined();

    expect(resend).toHaveBeenCalledTimes(1);
    expect(logs.filter(({ level }) => level === 'warn')).toHaveLength(1);
    const token = /verify\/([\w-]{43})/.exec(String(resend.mock.calls[0]![1]!.body))![1]!;
    for (const secret of ['dev@example.com', 'refused', token]) {
      expect(JSON.stringify(logs)).not.toContain(secret);
    }
  });

  it('AC-19: the attempt after a timeout sends a new token under a new key', async () => {
    let calls = 0;
    const { run, resend, saved } = setup(() => {
      if (++calls === 1) throw new DOMException('timed out', 'TimeoutError');
      return sent();
    });

    await expect(run(1)).rejects.toThrow();
    await run(2);

    const requests = resend.mock.calls.map(([, init]) => ({
      key: new Headers(init!.headers).get('idempotency-key'),
      token: /verify\/([\w-]{43})/.exec(String(init!.body))![1]!,
    }));
    expect(requests.map(({ key }) => key)).toEqual([`sign-in/${ROW_ID}/1`, `sign-in/${ROW_ID}/2`]);
    expect(saved.at(-1)).toBe(sha256(requests[1]!.token));
    expect(saved.at(-1)).not.toBe(sha256(requests[0]!.token));
  });

  it('AC-5: emails the link for a new row and stores only the hash of its token', async () => {
    const bytes = new Uint8Array(32).fill(0xfb);
    const token = Buffer.from(bytes).toString('base64url');
    const saved: [string, string][] = [];
    const store: SignInTokenStore = {
      async loadSignInToken(id) {
        if (id !== ROW_ID) return null;
        const expiresAt = new Date(NOW.getTime() + 15 * 60_000);
        return { id, email: 'dev@example.com', expiresAt, usedAt: null };
      },
      async saveTokenHash(id, tokenHash) {
        saved.push([id, tokenHash]);
      },
    };
    const resend = vi.fn<typeof fetch>(async () => Response.json({ id: 'email-1' }));

    await processSendSignInLink(
      { signInTokenId: ROW_ID },
      {
        store,
        sendSignInEmail: createSignInEmailSender({
          apiKey: 'test-key',
          from: 'Job Alerts <alerts@example.com>',
          fetch: resend,
        }),
        appUrl: 'https://app.example.com',
        randomBytes: () => bytes,
        clock: () => NOW,
        logger: { info() {}, warn() {}, error() {}, debug() {} },
      },
      1,
    );

    expect(token).toHaveLength(43);
    expect(saved).toEqual([[ROW_ID, createHash('sha256').update(token).digest('hex')]]);
    expect(resend).toHaveBeenCalledTimes(1);
    const init = resend.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get('idempotency-key')).toBe(`sign-in/${ROW_ID}/1`);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect([body.to].flat()).toEqual(['dev@example.com']);
    for (const part of [body.text, body.html]) {
      expect(part).toContain(`https://app.example.com/auth/verify/${token}`);
      expect(part).toContain('It expires in 15 minutes and works once');
      expect(part).toMatch(/ignore this email\./);
    }
    // Neither as a mail header in the body nor on the request.
    expect(JSON.stringify([init.headers, body])).not.toContain('List-Unsubscribe');
  });

  it('AC-17: sent, skipped and failed sends log no token, hash or address', async () => {
    let output = '';
    const sink = { write: (line: string) => void (output += line) };
    const logger = pino({ level: 'trace' }, sink);
    const runs = [
      setup(sent, {}, logger),
      setup(sent, { usedAt: NOW }, logger),
      setup(refused(503), {}, logger),
      setup(refused(422), {}, logger),
    ];

    // What the job throws is logged by the runtime, so log it the same way.
    for (const { run } of runs) await run(1).catch((err: unknown) => logger.error({ err }));

    expect(output).toContain('temporary email failure');
    const tokens = runs
      .flatMap(({ resend }) => resend.mock.calls)
      .map(([, init]) => /verify\/([\w-]{43})/.exec(String(init!.body))![1]!);
    expect(tokens).toHaveLength(3);
    for (const secret of ['dev@example.com', ...tokens, ...tokens.map(sha256)])
      expect(output).not.toContain(secret);
  });
});
