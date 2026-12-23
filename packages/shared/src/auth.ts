// Magic-link sign-in rules (docs/specs/auth-magic-link.md). Web Crypto only.

import { z } from 'zod';
import { toBase64Url } from './unsubscribe-token.ts';

/** How long a sign-in link works, from the moment its row is created. */
export const SIGN_IN_LINK_TTL_MS = 15 * 60_000;

/** How long a session lasts from its creation; it is not renewed. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;

/** A sign-in or session token: exactly 43 base64url characters. */
export const authTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Path params of `/auth/verify/:token`. */
export const verifyTokenParamsSchema = z.object({ token: authTokenSchema });

/** Whether a token row can still be used: only unused, and only while `expiresAt` is ahead. */
export function signInTokenState(
  row: { usedAt: Date | null; expiresAt: Date },
  now: Date,
): 'valid' | 'used' | 'expired' {
  if (row.usedAt) return 'used';
  return row.expiresAt > now ? 'valid' : 'expired';
}

/** Body of `POST /auth/sign-in`. */
export const signInRequestSchema = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
});

/** A new token: 32 random bytes as 43 base64url characters. */
export function createAuthToken(bytes = crypto.getRandomValues(new Uint8Array(32))): string {
  return toBase64Url(bytes);
}

/** The SHA-256 of a token as lowercase hex: the only form that is stored. */
export async function hashAuthToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
