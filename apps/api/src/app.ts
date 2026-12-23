import Fastify, { LogController, type FastifyError } from 'fastify';
import type { Logger } from 'pino';
import type { AuthStore, EnqueueSignInLink } from './auth/auth.ts';
import { createAuthenticate } from './auth/authenticate.ts';
import { authRoutes } from './auth/routes.ts';
import { errorBody } from './errors.ts';
import { watchRoutes } from './watches/routes.ts';
import type { Authenticate, WatchStore } from './watches/watches.ts';
import { unsubscribeRoutes } from './unsubscribe/routes.ts';
import type { PauseWatch } from './unsubscribe/unsubscribe.ts';

export type AppDeps = {
  logger: Logger;
  clock: () => Date;
  unsubscribe: { secret: string; pauseWatch: PauseWatch };
  watches?: { authenticate: Authenticate; store: WatchStore };
  auth?: { store: AuthStore; enqueueSignInLink: EnqueueSignInLink; appUrl: string };
  /** Proxy addresses or CIDR ranges whose X-Forwarded-For sets `request.ip`. */
  trustProxy?: string;
};

/** The full API, as main.ts runs it: the watch routes authenticate by the auth store's sessions. */
export function buildApiApp({
  auth,
  watchStore,
  ...deps
}: Omit<AppDeps, 'auth' | 'watches'> & {
  auth: NonNullable<AppDeps['auth']>;
  watchStore: WatchStore;
}) {
  const authenticate = createAuthenticate({ store: auth.store, clock: deps.clock });
  return buildApp({ ...deps, auth, watches: { authenticate, store: watchStore } });
}

/** Where an error was thrown, without its message, which may span lines and quote parameters. */
function stackFrames({ message, stack = '' }: Error): string[] {
  const start = stack.indexOf(message);
  if (start < 0) return [];
  return stack
    .slice(start + message.length)
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .map((line) => line.trim());
}

export function buildApp(deps: AppDeps) {
  const { logger, clock, unsubscribe, watches, auth, trustProxy } = deps;
  // A long param would get Fastify's own 414 at the default 100; let the params schema answer 404.
  const app = Fastify({
    loggerInstance: logger,
    // Default request logs include req.url, which carries an unsubscribe or sign-in token.
    logController: new LogController({ disableRequestLogging: true }),
    routerOptions: { maxParamLength: 512 },
    ...(trustProxy === undefined ? {} : { trustProxy }),
  });

  // The route pattern, never request.url: the URL carries an unsubscribe or sign-in token.
  app.addHook('onResponse', async (request, reply) => {
    // The probes call /healthz every few seconds.
    const level = request.routeOptions.url === '/healthz' ? 'debug' : 'info';
    request.log[level](
      {
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        statusCode: reply.statusCode,
        responseTime: reply.elapsedTime,
      },
      'request completed',
    );
  });

  // Browsers and mail providers post a form; the body is never used, so keep the limit small.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: 1024 },
    (_request, body, done) => done(null, body),
  );

  // RFC 8058 one-click POSTs may arrive as multipart/form-data; the body is ignored too.
  app.addContentTypeParser(
    'multipart/form-data',
    { parseAs: 'string', bodyLimit: 1024 },
    (_request, body, done) => done(null, body),
  );

  app.setErrorHandler((err: FastifyError, request, reply) => {
    const statusCode =
      typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500
        ? err.statusCode
        : 500;
    const route = request.routeOptions.url ?? 'unmatched';
    // No message, params or cause: a query error quotes emails and IPs, and a bad-JSON one the body.
    if (statusCode < 500) request.log.warn({ code: err.code, route }, 'request failed');
    else
      request.log.error(
        { errorName: err.name, code: err.code, route, stack: stackFrames(err) },
        'request failed',
      );
    if (statusCode === 500)
      return reply.code(500).send(errorBody('internal_error', 'Something went wrong.'));
    const code =
      statusCode === 413
        ? 'payload_too_large'
        : statusCode === 415
          ? 'unsupported_media_type'
          : statusCode === 429
            ? 'too_many_requests'
            : 'bad_request';
    return reply.code(statusCode).send(errorBody(code, 'The request could not be processed.'));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(errorBody('not_found', 'Not found.')),
  );

  // For the probes. No database or Redis: an outage there must not restart every API pod.
  app.get('/healthz', () => ({ status: 'ok' }));

  app.register(unsubscribeRoutes, { ...unsubscribe, clock });

  if (watches) app.register(watchRoutes, { ...watches, clock });
  if (auth) app.register(authRoutes, { ...auth, clock });

  return app;
}
