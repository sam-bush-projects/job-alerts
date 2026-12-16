import { createDb } from '@job-alerts/db';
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

const { db, close: closeDb } = createDb(env.DATABASE_URL);
// The watch routes wait for auth-magic-link (docs/specs/watch-management.md): unsubscribe only.
const app = buildApp({
  unsubscribeSecret: env.UNSUBSCRIBE_SECRET,
  pauseWatch: createPauseWatch(db, () => new Date()),
  logger: { level: env.LOG_LEVEL },
});
app.addHook('onClose', () => closeDb());

await app.listen({ host: env.API_HOST, port: env.API_PORT });

let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    if (closing) return;
    closing = true;
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
