import {
  createAuthToken,
  hashAuthToken,
  signInTokenState,
  type SendSignInLinkPayload,
} from '@job-alerts/shared';
import { renderSignInEmail } from '../notify/render-sign-in-email.ts';
import type { SendSignInEmail } from '../notify/send-alert-email.ts';
import type { Logger } from '../registry.ts';
import type { SignInTokenStore } from '../store/sign-in-token-store.ts';

export interface SendSignInLinkDeps {
  store: SignInTokenStore;
  sendSignInEmail: SendSignInEmail;
  appUrl: string;
  randomBytes?: () => Uint8Array<ArrayBuffer>;
  clock: () => Date;
  logger: Logger;
}

/**
 * A temporary send failure throws, so the job retries with a new token; a permanent one only
 * warns. Neither carries Resend's message: it can quote the address.
 */
export async function processSendSignInLink(
  { signInTokenId }: SendSignInLinkPayload,
  { store, sendSignInEmail, appUrl, randomBytes, clock, logger }: SendSignInLinkDeps,
  attempt: number,
): Promise<void> {
  const row = await store.loadSignInToken(signInTokenId);
  if (!row) {
    logger.info({ signInTokenId }, 'send-sign-in-link: row not found, nothing sent');
    return;
  }
  const state = signInTokenState(row, clock());
  if (state !== 'valid') {
    logger.info({ signInTokenId, state }, 'send-sign-in-link: link not usable, nothing sent');
    return;
  }

  const token = createAuthToken(randomBytes?.());
  // Saved before sending, so a link that arrives always works.
  await store.saveTokenHash(row.id, await hashAuthToken(token));
  const result = await sendSignInEmail({
    to: row.email,
    email: renderSignInEmail(`${appUrl.replace(/\/+$/, '')}/auth/verify/${token}`),
    idempotencyKey: `sign-in/${row.id}/${attempt}`,
  });

  if (result.ok) return;
  if (result.permanent) {
    logger.warn({ signInTokenId }, 'send-sign-in-link: permanent email failure, not retrying');
    return;
  }
  throw new Error('send-sign-in-link: temporary email failure');
}
