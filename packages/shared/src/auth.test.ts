import { describe, expect, it } from 'vitest';
import {
  authTokenSchema,
  createAuthToken,
  hashAuthToken,
  SESSION_TTL_MS,
  SIGN_IN_LINK_TTL_MS,
  signInRequestSchema,
  signInTokenState,
  verifyTokenParamsSchema,
} from './auth.ts';

describe('auth-magic-link', () => {
  it('AC-3: the sign-in request trims the address and allows 254 characters', () => {
    const longest = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`;
    expect(longest).toHaveLength(254);
    expect(signInRequestSchema.parse({ email: ` ${longest} ` })).toEqual({ email: longest });
    expect(signInRequestSchema.safeParse({ email: `a${longest}` }).success).toBe(false);
  });

  it('AC-5: a token is 32 bytes as 43 base64url characters, random by default', () => {
    const bytes = new Uint8Array(32).fill(0xfb);
    expect(createAuthToken(bytes)).toBe('-_v7'.repeat(10) + '-_s');
    expect(createAuthToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createAuthToken()).not.toBe(createAuthToken());
  });

  it('AC-5: hashes a token with SHA-256 as hex, and a link lives 15 minutes', async () => {
    await expect(hashAuthToken('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(SIGN_IN_LINK_TTL_MS).toBe(15 * 60_000);
  });

  it.each([
    ['unused, 1 ms before expiry', null, 1, 'valid'],
    ['unused, at expiry', null, 0, 'expired'],
    ['unused, past expiry', null, -1, 'expired'],
    ['used, before expiry', new Date(0), 1, 'used'],
  ])('AC-6: a row that is %s', (_label, usedAt, msLeft, state) => {
    const now = new Date('2026-12-05T10:00:00.000Z');
    const expiresAt = new Date(now.getTime() + msLeft);
    expect(signInTokenState({ usedAt, expiresAt }, now)).toBe(state);
  });

  it('AC-12: only 43 base64url characters are a token', () => {
    const token = createAuthToken();
    expect(verifyTokenParamsSchema.parse({ token })).toEqual({ token });
    for (const bad of [token.slice(1), `${token}a`, `${token.slice(1)}.`, `${token.slice(1)}=`]) {
      expect(authTokenSchema.safeParse(bad).success).toBe(false);
      expect(verifyTokenParamsSchema.safeParse({ token: bad }).success).toBe(false);
    }
  });

  it('AC-9: a session lives 30 days', () => {
    expect(SESSION_TTL_MS).toBe(2_592_000_000);
  });
});
