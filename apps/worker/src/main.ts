import { createDb } from '@job-alerts/db';
import {
  SCHEDULE_CHECKS_QUEUE,
  SEND_ALERTS_QUEUE,
  WATCH_CHECK_QUEUE,
  type ScheduleChecksPayload,
  type SendAlertsPayload,
  type WatchCheckPayload,
} from '@job-alerts/shared';
import { Queue } from 'bullmq';
import { pino } from 'pino';
import { parseEnv } from './env.ts';
import { createPageFetcher } from './fetch/fetch-page.ts';
import { createEnqueueSendAlerts } from './jobs/enqueue-send-alerts.ts';
import { createEnqueueWatchCheck } from './jobs/enqueue-watch-check.ts';
import { registerScheduleChecks } from './jobs/schedule-checks.ts';
import { createDeliverAlerts } from './notify/deliver-alerts.ts';
import { createAlertEmailSender, createSignInEmailSender } from './notify/send-alert-email.ts';
import { createRegistry } from './processors.ts';
import { redisConnectionOptions } from './redis.ts';
import { registerShutdown, startWorkers } from './runtime.ts';

let env;
try {
  env = parseEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid environment.');
  process.exit(1);
}

const logger = pino({ level: env.LOG_LEVEL });
const { db, close: closeDb } = createDb(env.DATABASE_URL);
const connection = redisConnectionOptions(env.REDIS_URL);

const scheduleChecksQueue = new Queue<ScheduleChecksPayload>(SCHEDULE_CHECKS_QUEUE, { connection });
const watchCheckQueue = new Queue<WatchCheckPayload>(WATCH_CHECK_QUEUE, { connection });
const sendAlertsQueue = new Queue<SendAlertsPayload>(SEND_ALERTS_QUEUE, { connection });
const queues = [scheduleChecksQueue, watchCheckQueue, sendAlertsQueue];
for (const queue of queues) {
  queue.on('error', (error) => logger.error({ err: error, queue: queue.name }, 'queue error'));
}

const resend = { apiKey: env.RESEND_API_KEY, from: env.ALERT_FROM_EMAIL };
const registry = createRegistry({
  fetchPage: createPageFetcher({ botInfoUrl: env.BOT_INFO_URL }).fetchPage,
  enqueueSendAlerts: createEnqueueSendAlerts(sendAlertsQueue),
  enqueueWatchCheck: createEnqueueWatchCheck(watchCheckQueue),
  deliverAlerts: createDeliverAlerts({
    sendAlertEmail: createAlertEmailSender(resend),
    appUrl: env.APP_URL,
    unsubscribeSecret: env.UNSUBSCRIBE_SECRET,
  }),
  sendSignInEmail: createSignInEmailSender(resend),
  appUrl: env.APP_URL,
});

const runtime = await startWorkers({
  connection,
  registry,
  deps: { db, logger, clock: () => new Date() },
});

await registerScheduleChecks(scheduleChecksQueue);

logger.info({ queues: runtime.queues }, 'worker ready');

registerShutdown(
  process,
  async () => {
    logger.info('shutting down');
    await runtime.close();
    await Promise.all(queues.map((queue) => queue.close()));
    await closeDb();
  },
  (code) => process.exit(code),
);
