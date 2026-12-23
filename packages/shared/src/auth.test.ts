import { describe, expect, it } from 'vitest';
import {
  createAuthToken,
  hashAuthToken,
  SIGN_IN_LINK_TTL_MS,
  signInRequestSchema,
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
});
