import Fastify, { type FastifyServerOptions } from 'fastify';
import { unsubscribeRoutes, type UnsubscribeOptions } from './unsubscribe/routes.ts';

export interface AppOptions extends UnsubscribeOptions {
  /** Fastify logger options, such as `{ level }`; leave out to log nothing. */
  logger?: Exclude<FastifyServerOptions['logger'], boolean>;
}

/** Hides the token in `/unsubscribe/<token>` and drops the query string (AC-22). */
export function redactUrl(url: string): string {
  return (url.split('?')[0] ?? '').replace(/^\/unsubscribe\/[^/]+/, '/unsubscribe/[token]');
}

/** The API's Fastify app. `main.ts` starts it; tests call `inject`. */
export function buildApp({ logger, ...options }: AppOptions) {
  const app = Fastify({
    logger: logger
      ? {
          ...logger,
          serializers: {
            req: (request: { method: string; url: string }) => ({
              method: request.method,
              url: redactUrl(request.url),
            }),
          },
        }
      : false,
  });
  app.register(unsubscribeRoutes, options);
  return app;
}
