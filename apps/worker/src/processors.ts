import {
  matchPosting,
  SCHEDULE_CHECKS_QUEUE,
  scheduleChecksPayloadSchema,
  SEND_ALERTS_QUEUE,
  SEND_SIGN_IN_LINK_QUEUE,
  sendAlertsPayloadSchema,
  sendSignInLinkPayloadSchema,
  WATCH_CHECK_QUEUE,
  watchCheckPayloadSchema,
} from '@job-alerts/shared';
import { extract } from './extract/index.ts';
import type { FetchPage } from './fetch/types.ts';
import type { EnqueueSendAlerts } from './jobs/enqueue-send-alerts.ts';
import type { EnqueueWatchCheck } from './jobs/enqueue-watch-check.ts';
import { processScheduleChecks } from './jobs/schedule-checks.ts';
import { processSendAlerts } from './jobs/send-alerts.ts';
import { processSendSignInLink } from './jobs/send-sign-in-link.ts';
import { processWatchCheck } from './jobs/watch-check.ts';
import type { SendSignInEmail } from './notify/send-alert-email.ts';
import type { DeliverAlerts } from './notify/types.ts';
import { defineProcessor, type Registry } from './registry.ts';
import { createAlertOutbox } from './store/alert-outbox.ts';
import { createDueWatches } from './store/due-watches.ts';
import { createSignInTokenStore } from './store/sign-in-token-store.ts';
import { createWatchCheckStore } from './store/watch-check-store.ts';

/** What the processors need that is built once per process from env (see `main.ts`). */
export interface Services {
  /** One shared fetcher: the robots.txt cache and the per-host gap live in it. */
  fetchPage: FetchPage;
  enqueueSendAlerts: EnqueueSendAlerts;
  enqueueWatchCheck: EnqueueWatchCheck;
  deliverAlerts: DeliverAlerts;
  sendSignInEmail: SendSignInEmail;
  /** APP_URL: sign-in links live under it. */
  appUrl: string;
}

/** Every product processor, keyed by queue name (docs/specs/watch-check.md, Decision 5). */
export function createRegistry({
  fetchPage,
  enqueueSendAlerts,
  enqueueWatchCheck,
  deliverAlerts,
  sendSignInEmail,
  appUrl,
}: Services): Registry {
  return {
    [SCHEDULE_CHECKS_QUEUE]: defineProcessor({
      schema: scheduleChecksPayloadSchema,
      process: (_payload, { db, clock, logger }) =>
        processScheduleChecks({
          listDueWatchIds: createDueWatches(db),
          enqueueWatchCheck,
          clock,
          logger,
        }),
    }),
    [WATCH_CHECK_QUEUE]: defineProcessor({
      schema: watchCheckPayloadSchema,
      process: (payload, { db, clock, logger }) =>
        processWatchCheck(payload, {
          store: createWatchCheckStore(db),
          outbox: createAlertOutbox(db),
          fetchPage,
          extract,
          match: matchPosting,
          enqueueSendAlerts,
          clock,
          logger,
        }),
    }),
    [SEND_ALERTS_QUEUE]: defineProcessor({
      schema: sendAlertsPayloadSchema,
      process: (payload, { db, clock, logger }) =>
        processSendAlerts(payload, {
          outbox: createAlertOutbox(db),
          deliverAlerts,
          clock,
          logger,
        }),
    }),
    [SEND_SIGN_IN_LINK_QUEUE]: defineProcessor({
      schema: sendSignInLinkPayloadSchema,
      process: (payload, { db, clock, logger }, { attempt }) =>
        processSendSignInLink(
          payload,
          { store: createSignInTokenStore(db), sendSignInEmail, appUrl, clock, logger },
          attempt,
        ),
    }),
  };
}
