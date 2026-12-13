import { createDb } from '@job-alerts/db';
import { SEND_ALERTS_QUEUE, type SendAlertsPayload } from '@job-alerts/shared';
import { Queue } from 'bullmq';
import { pino } from 'pino';
import { parseEnv } from './env.ts';
import { createPageFetcher } from './fetch/fetch-page.ts';
import { createEnqueueSendAlerts } from './jobs/enqueue-send-alerts.ts';
import { createDeliverAlerts } from './notify/deliver-alerts.ts';
import { createAlertEmailSender } from './notify/send-alert-email.ts';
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

const sendAlertsQueue = new Queue<SendAlertsPayload>(SEND_ALERTS_QUEUE, { connection });
sendAlertsQueue.on('error', (error) =>
  logger.error({ err: error, queue: SEND_ALERTS_QUEUE }, 'queue error'),
);

const registry = createRegistry({
  fetchPage: createPageFetcher({ botInfoUrl: env.BOT_INFO_URL }).fetchPage,
  enqueueSendAlerts: createEnqueueSendAlerts(sendAlertsQueue),
  deliverAlerts: createDeliverAlerts({
    sendAlertEmail: createAlertEmailSender({
      apiKey: env.RESEND_API_KEY,
      from: env.ALERT_FROM_EMAIL,
    }),
    appUrl: env.APP_URL,
    unsubscribeSecret: env.UNSUBSCRIBE_SECRET,
  }),
});

const runtime = await startWorkers({
  connection,
  registry,
  deps: { db, logger, clock: () => new Date() },
});

logger.info({ queues: runtime.queues }, 'worker ready');

registerShutdown(
  process,
  async () => {
    logger.info('shutting down');
    await runtime.close();
    await sendAlertsQueue.close();
    await closeDb();
  },
  (code) => process.exit(code),
);
