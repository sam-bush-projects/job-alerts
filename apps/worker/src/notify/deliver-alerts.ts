import { createUnsubscribeToken } from '@job-alerts/shared';
import { alertIdempotencyKey } from './idempotency-key.ts';
import { renderAlertEmail } from './render-alert-email.ts';
import type { SendAlertEmail } from './send-alert-email.ts';
import type { DeliverAlerts } from './types.ts';

export interface DeliverAlertsOptions {
  sendAlertEmail: SendAlertEmail;
  /** Public URL of the web app (APP_URL). Unsubscribe links live under it. */
  appUrl: string;
  /** Signs unsubscribe tokens (UNSUBSCRIBE_SECRET). Never logged. */
  unsubscribeSecret: string;
}

/** The `deliverAlerts` that send-alerts calls: renders one email and sends it (alert-email spec). */
export function createDeliverAlerts(options: DeliverAlertsOptions): DeliverAlerts {
  const { sendAlertEmail, unsubscribeSecret } = options;
  const appUrl = options.appUrl.replace(/\/+$/, '');

  return async ({ to, watch, postings }) => {
    const token = await createUnsubscribeToken(watch.id, unsubscribeSecret);
    const unsubscribeUrl = `${appUrl}/unsubscribe/${token}`;
    return sendAlertEmail({
      to,
      email: renderAlertEmail({ watch, postings, unsubscribeUrl }),
      unsubscribeUrl,
      idempotencyKey: alertIdempotencyKey(
        watch.id,
        postings.map((posting) => posting.key),
      ),
    });
  };
}
