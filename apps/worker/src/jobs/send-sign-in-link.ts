import { createAuthToken, hashAuthToken, type SendSignInLinkPayload } from '@job-alerts/shared';
import { UnrecoverableError } from 'bullmq';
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

/** A failed send throws, without Resend's message: it can quote the address. */
export async function processSendSignInLink(
  { signInTokenId }: SendSignInLinkPayload,
  { store, sendSignInEmail, appUrl, randomBytes, logger }: SendSignInLinkDeps,
  attempt = 1,
): Promise<void> {
  const row = await store.loadSignInToken(signInTokenId);
  if (!row) {
    logger.info({ signInTokenId }, 'send-sign-in-link: row not found, nothing sent');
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
  if (result.permanent) throw new UnrecoverableError('send-sign-in-link: permanent email failure');
  throw new Error('send-sign-in-link: temporary email failure');
}
