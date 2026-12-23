import { SESSION_TTL_MS } from '@job-alerts/shared';

/** The `set-cookie` value that holds a new session's token. */
export function sessionCookie(token: string): string {
  return `ja_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`;
}
