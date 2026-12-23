import type { SendSignInLinkPayload } from '@job-alerts/shared';

export interface AuthStore {
  /** Finds the user by `lower(email)` or creates it, then inserts a token row with no hash. */
  createSignInToken(input: {
    email: string;
    requestIp: string;
    createdAt: Date;
    expiresAt: Date;
  }): Promise<{ id: string }>;
}

export type EnqueueSignInLink = (payload: SendSignInLinkPayload) => Promise<void>;
