import type { SendSignInLinkPayload } from '@job-alerts/shared';

/** Links that may be requested in any rolling window, per address and per client IP,
 * where an IPv6 client is its whole network (`IPV6_LINK_LIMIT_PREFIX`). */
export const MAX_LINKS_PER_EMAIL = 5;
export const MAX_LINKS_PER_IP = 20;
/** Bits of an IPv6 address that name the network counted as one client: home connections often get a /56. */
export const IPV6_LINK_LIMIT_PREFIX = 56;
export const SIGN_IN_LIMIT_WINDOW_MS = 60 * 60_000;
/** Requests to all `/auth/*` routes together that one client IP may make in a minute. */
export const MAX_AUTH_REQUESTS_PER_MINUTE = 60;

export interface AuthStore {
  /**
   * Finds the user by `lower(email)` or creates it, then inserts a token row with no hash.
   * Null, with no row, when a limit holds the request; the window ends at `createdAt`.
   * A request held by the IP limit creates no user.
   */
  createSignInToken(input: {
    email: string;
    /** An IPv4 address, or the first address of an IPv6 client's network. */
    requestIp: string;
    createdAt: Date;
    expiresAt: Date;
  }): Promise<{ id: string } | null>;

  /** The token row with this hash, or null. */
  findSignInToken(tokenHash: string): Promise<{ usedAt: Date | null; expiresAt: Date } | null>;

  /**
   * In one transaction: marks the unused, unexpired token row as used and creates a session for its
   * user. False, with no session, when there is no such row, so parallel calls make one session.
   */
  startSession(input: {
    signInTokenHash: string;
    sessionTokenHash: string;
    now: Date;
    expiresAt: Date;
  }): Promise<boolean>;

  /** The session with this hash, expired or not, or null. */
  findSession(tokenHash: string): Promise<{ userId: string; expiresAt: Date } | null>;

  /** Deletes the session with this hash, if there is one. */
  endSession(tokenHash: string): Promise<void>;

  /** Deletes the user's row. The cascades delete everything stored for them. */
  deleteUser(userId: string): Promise<void>;
}

export type EnqueueSignInLink = (payload: SendSignInLinkPayload) => Promise<void>;
