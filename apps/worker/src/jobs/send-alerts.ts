import type { SendAlertsPayload } from '@job-alerts/shared';
import { UnrecoverableError } from 'bullmq';
import type { DeliverAlerts } from '../notify/types.ts';
import type { Logger } from '../registry.ts';
import type { AlertOutbox } from '../store/types.ts';

export interface SendAlertsDeps {
  outbox: AlertOutbox;
  deliverAlerts: DeliverAlerts;
  clock: () => Date;
  logger: Logger;
}

/** Most emails one send-alerts job sends: the first plus alerts added while it ran. */
export const MAX_SEND_ROUNDS = 3;

/**
 * Emails one watch's unsent alerts in one message, then sets their `sentAt` (spec Decision 8).
 * A temporary send failure throws so BullMQ retries; a permanent one throws `UnrecoverableError`.
 * Either way `sentAt` stays null. A deleted or paused watch, or no unsent alerts, sends nothing.
 * Alerts a check adds while the job runs go out in a follow-up email from the same job (AC-28).
 */
export async function processSendAlerts(
  { watchId }: SendAlertsPayload,
  deps: SendAlertsDeps,
): Promise<void> {
  // A check can add alerts while this job runs. BullMQ deduplication by watch id drops the
  // enqueue it makes then, so pick those alerts up here instead of waiting for the next
  // successful check (AC-28). Bounded, so a check that keeps adding alerts can't hold the job.
  for (let round = 0; round < MAX_SEND_ROUNDS; round++) {
    const sent = await sendUnsentOnce(watchId, deps);
    if (!sent) return;
  }
}

/** Sends the watch's unsent alerts in one email and marks them sent. False when nothing was sent. */
async function sendUnsentOnce(
  watchId: string,
  { outbox, deliverAlerts, clock, logger }: SendAlertsDeps,
): Promise<boolean> {
  const unsent = await outbox.loadUnsentAlerts(watchId);
  if (!unsent) {
    logger.info({ watchId }, 'send-alerts: watch not found, nothing sent');
    return false;
  }
  if (unsent.watch.pausedAt) {
    logger.info({ watchId }, 'send-alerts: watch paused, nothing sent');
    return false;
  }
  if (unsent.alerts.length === 0) return false;

  const result = await deliverAlerts({
    to: unsent.to,
    watch: { id: unsent.watch.id, url: unsent.watch.url },
    postings: unsent.alerts.map(({ postingKey, title, url, matchedKeywords }) => ({
      key: postingKey,
      title,
      url,
      matchedKeywords,
    })),
  });

  if (!result.ok) {
    if (result.permanent) {
      logger.error(
        { watchId, alerts: unsent.alerts.length, error: result.message },
        'send-alerts: permanent email failure, not retrying',
      );
      throw new UnrecoverableError(`send-alerts: ${result.message}`);
    }
    throw new Error(`send-alerts: temporary email failure: ${result.message}`);
  }

  await outbox.markAlertsSent(
    watchId,
    unsent.alerts.map((a) => a.postingKey),
    clock(),
  );
  return true;
}
