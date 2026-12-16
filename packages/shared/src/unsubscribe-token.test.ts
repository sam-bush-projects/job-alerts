import { describe, expect, it } from 'vitest';
import {
  createUnsubscribeToken,
  unsubscribeTokenParamsSchema,
  verifyUnsubscribeToken,
} from './unsubscribe-token.ts';

const secret = 'a-test-secret-that-is-at-least-32-characters-long';
const otherSecret = 'another-test-secret-at-least-32-characters-long!';
const watchId = '3f2b8c1e-7a4d-4e9b-9c21-5d6e7f8a9b0c';

function changeOneChar(s: string, index: number): string {
  const c = s[index]!;
  const replacement = c === 'A' ? 'B' : 'A';
  return s.slice(0, index) + replacement + s.slice(index + 1);
}

describe('alert-email', () => {
  it('AC-14: a token made for watch W with secret S verifies to W with S', async () => {
    const token = await createUnsubscribeToken(watchId, secret);

    expect(await verifyUnsubscribeToken(token, secret)).toBe(watchId);
  });

  it('AC-14: the token is <watchId>.<base64url signature>', async () => {
    const token = await createUnsubscribeToken(watchId, secret);

    expect(token.startsWith(`${watchId}.`)).toBe(true);
    expect(token.slice(watchId.length + 1)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('AC-14: the same watch and secret always give the same token (no expiry)', async () => {
    expect(await createUnsubscribeToken(watchId, secret)).toBe(
      await createUnsubscribeToken(watchId, secret),
    );
  });

  it('AC-15: a token whose watch id was changed by one character verifies to null', async () => {
    const token = await createUnsubscribeToken(watchId, secret);

    expect(await verifyUnsubscribeToken(changeOneChar(token, 0), secret)).toBeNull();
  });

  it('AC-15: a token whose signature was changed by one character verifies to null', async () => {
    const token = await createUnsubscribeToken(watchId, secret);

    expect(await verifyUnsubscribeToken(changeOneChar(token, token.length - 2), secret)).toBeNull();
    expect(
      await verifyUnsubscribeToken(changeOneChar(token, watchId.length + 1), secret),
    ).toBeNull();
  });

  it('AC-15: a token made with another secret verifies to null', async () => {
    const token = await createUnsubscribeToken(watchId, otherSecret);

    expect(await verifyUnsubscribeToken(token, secret)).toBeNull();
  });

  it.each([
    ['an empty string', ''],
    ['no separator', 'just-a-watch-id'],
    ['an empty signature', `${watchId}.`],
    ['an empty watch id', '.c2lnbmF0dXJl'],
  ])('AC-15: a malformed token (%s) verifies to null', async (_label, token) => {
    expect(await verifyUnsubscribeToken(token, secret)).toBeNull();
  });

  it('AC-14: createUnsubscribeToken and verifyUnsubscribeToken are exported from the package index', async () => {
    const index = await import('./index.ts');

    expect(index.createUnsubscribeToken).toBe(createUnsubscribeToken);
    expect(index.verifyUnsubscribeToken).toBe(verifyUnsubscribeToken);
  });
});

describe('watch-management', () => {
  it('unsubscribeTokenParamsSchema accepts a real token and rejects empty or oversized ones', async () => {
    const token = await createUnsubscribeToken(
      '5f0c3a52-6b8e-4d7a-9c1e-2f4b6d8a0c13',
      'x'.repeat(32),
    );
    expect(unsubscribeTokenParamsSchema.safeParse({ token }).success).toBe(true);
    expect(unsubscribeTokenParamsSchema.safeParse({ token: '' }).success).toBe(false);
    expect(unsubscribeTokenParamsSchema.safeParse({ token: 'a'.repeat(129) }).success).toBe(false);
  });
});
