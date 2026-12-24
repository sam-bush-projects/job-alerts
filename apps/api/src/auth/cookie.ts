// The session cookie: how it is set, cleared and read.

import { authTokenSchema, SESSION_TTL_MS } from '@job-alerts/shared';

const NAME = 'ja_session';

function setCookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  const cookie = `${NAME}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
  return secure ? `${cookie}; Secure` : cookie;
}

/** The `set-cookie` value that holds a new session's token. */
export function sessionCookie(token: string, secure: boolean): string {
  return setCookie(token, SESSION_TTL_MS / 1000, secure);
}

/** The `set-cookie` value that removes the session cookie. */
export function clearedSessionCookie(secure: boolean): string {
  return setCookie('', 0, secure);
}

/** The session token in a `cookie` header: the first `ja_session` shaped like one, else null. */
export function readSessionToken(header: string | undefined): string | null {
  for (const pair of header?.split(';') ?? []) {
    const separator = pair.indexOf('=');
    if (separator < 0 || pair.slice(0, separator).trim() !== NAME) continue;
    const token = authTokenSchema.safeParse(pair.slice(separator + 1).trim());
    if (token.success) return token.data;
  }
  return null;
}
