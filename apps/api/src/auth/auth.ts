import type { SendSignInLinkPayload } from '@job-alerts/shared';

/** Links that may be requested in any rolling window, per address and per client IP. */
export const MAX_LINKS_PER_EMAIL = 5;
export const MAX_LINKS_PER_IP = 20;
export const SIGN_IN_LIMIT_WINDOW_MS = 60 * 60_000;

export interface AuthStore {
  /**
   * Finds the user by `lower(email)` or creates it, then inserts a token row with no hash.
   * Null, with no row, when a limit holds the request; the window ends at `createdAt`.
   * A request held by the IP limit creates no user.
   */
  createSignInToken(input: {
    email: string;
    requestIp: string;
    createdAt: Date;
    expiresAt: Date;
  }): Promise<{ id: string } | null>;
}

export type EnqueueSignInLink = (payload: SendSignInLinkPayload) => Promise<void>;
