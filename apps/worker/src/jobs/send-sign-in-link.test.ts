import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createSignInEmailSender } from '../notify/send-alert-email.ts';
import type { SignInTokenStore } from '../store/sign-in-token-store.ts';
import { processSendSignInLink } from './send-sign-in-link.ts';

const ROW_ID = '0194f3a2-7c1e-7b52-9d4a-3f6e8a1b2c3d';
const NOW = new Date('2026-12-05T10:00:00.000Z');

describe('auth-magic-link', () => {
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
});
