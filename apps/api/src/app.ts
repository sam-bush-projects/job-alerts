import Fastify, { type FastifyError } from 'fastify';
import type { Logger } from 'pino';
import { errorBody } from './errors.ts';
import { unsubscribeRoutes } from './unsubscribe/routes.ts';
import type { PauseWatch } from './unsubscribe/unsubscribe.ts';

export type AppDeps = {
  logger: Logger;
  clock: () => Date;
  unsubscribe: { secret: string; pauseWatch: PauseWatch };
};

export function buildApp({ logger, clock, unsubscribe }: AppDeps) {
  // A long param would get Fastify's own 414 at the default 100; let the params schema answer 404.
  const app = Fastify({
    loggerInstance: logger,
    disableRequestLogging: true,
    routerOptions: { maxParamLength: 512 },
  });

  // The route pattern, never request.url: the URL carries the unsubscribe token.
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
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

  app.setErrorHandler((err: FastifyError, request, reply) => {
    const statusCode =
      typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500
        ? err.statusCode
        : 500;
    request.log.error(
      { code: err.code, message: err.message, route: request.routeOptions.url ?? 'unmatched' },
      'request failed',
    );
    return reply
      .code(statusCode)
      .send(
        statusCode === 500
          ? errorBody('internal_error', 'Something went wrong.')
          : errorBody('bad_request', 'The request could not be processed.'),
      );
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(errorBody('not_found', 'Not found.')),
  );

  app.register(unsubscribeRoutes, { ...unsubscribe, clock });

  return app;
}
