import { hashAuthToken } from '@job-alerts/shared';
import type { Authenticate } from '../watches/watches.ts';
import type { AuthStore } from './auth.ts';
import { readSessionToken } from './cookie.ts';

/** The user of an unexpired session. A bad cookie gives null; a database failure rejects. */
export function createAuthenticate({
  store,
  clock,
}: {
  store: AuthStore;
  clock: () => Date;
}): Authenticate {
  return async (request) => {
    const token = readSessionToken(request.headers.cookie);
    if (!token) return null;
    const session = await store.findSession(await hashAuthToken(token));
    return session && session.expiresAt > clock() ? session.userId : null;
  };
}
