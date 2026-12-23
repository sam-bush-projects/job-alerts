import { createDb } from '@job-alerts/db';
import { pino } from 'pino';
import { buildApp } from './app.ts';
import { parseEnv } from './env.ts';
import { createPauseWatch } from './unsubscribe/store.ts';

let env;
try {
  env = parseEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid environment.');
  process.exit(1);
}

const logger = pino({ level: env.LOG_LEVEL });
const { db, close: closeDb } = createDb(env.DATABASE_URL);

// Only unsubscribe is registered until auth-magic-link adds the rest.
const app = buildApp({
  logger,
  clock: () => new Date(),
  unsubscribe: { secret: env.UNSUBSCRIBE_SECRET, pauseWatch: createPauseWatch(db) },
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
    await closeDb();
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'shutdown failed');
    process.exit(1);
  }
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
