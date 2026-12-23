import { createDb } from '@job-alerts/db';
import { SEND_SIGN_IN_LINK_QUEUE, type SendSignInLinkPayload } from '@job-alerts/shared';
import { Queue } from 'bullmq';
import { pino } from 'pino';
import { buildApiApp } from './app.ts';
import {
  closeSignInQueue,
  createEnqueueSignInLink,
  signInQueueConnection,
} from './auth/enqueue-sign-in-link.ts';
import { createAuthStore } from './auth/store.ts';
import { parseEnv } from './env.ts';
import { createPauseWatch } from './unsubscribe/store.ts';
import { createWatchStore } from './watches/store.ts';

let env;
try {
  env = parseEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid environment.');
  process.exit(1);
}

const logger = pino({ level: env.LOG_LEVEL });
const { db, close: closeDb } = createDb(env.DATABASE_URL);

const queue = new Queue<SendSignInLinkPayload>(SEND_SIGN_IN_LINK_QUEUE, {
  connection: signInQueueConnection(env.REDIS_URL),
});
// Name and code only: a Redis error carries the failed command, AUTH's password included.
queue.on('error', (err: Error & { code?: string }) => {
  logger.error({ errorName: err.name, code: err.code }, 'sign-in queue error');
});

const app = buildApiApp({
  logger,
  clock: () => new Date(),
  unsubscribe: { secret: env.UNSUBSCRIBE_SECRET, pauseWatch: createPauseWatch(db) },
  auth: {
    store: createAuthStore(db),
    enqueueSignInLink: createEnqueueSignInLink(queue),
    appUrl: env.APP_URL,
  },
  watchStore: createWatchStore(db),
  ...(env.TRUST_PROXY === undefined ? {} : { trustProxy: env.TRUST_PROXY }),
});

await app.listen({ host: env.HOST, port: env.PORT });
logger.info({ port: env.PORT }, 'api ready');

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  logger.info('shutting down');
  try {
    await app.close();
    await closeSignInQueue(queue);
    await closeDb();
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'shutdown failed');
    process.exit(1);
  }
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
