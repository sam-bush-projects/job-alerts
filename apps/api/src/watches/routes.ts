import rateLimit from '@fastify/rate-limit';
import { newWatchSchema, watchIdParamsSchema, watchPatchSchema } from '@job-alerts/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { errorBody } from '../errors.ts';
import { MAX_WATCH_REQUESTS_PER_MINUTE, type Authenticate, type WatchStore } from './watches.ts';

export type WatchRoutesOptions = {
  authenticate: Authenticate;
  store: WatchStore;
  clock: () => Date;
};

/** Field paths only, never the values: a rejected body holds the user's keywords. */
function describeIssues(error: z.ZodError) {
  const paths = [...new Set(error.issues.map((issue) => issue.path.join('.') || 'body'))];
  return `Invalid request: ${paths.join(', ')}.`;
}

const notFound = (reply: FastifyReply) =>
  reply.code(404).send(errorBody('not_found', 'Watch not found.'));

export async function watchRoutes(app: FastifyInstance, options: WatchRoutesOptions) {
  const { authenticate, store, clock } = options;
  const users = new WeakMap<FastifyRequest, string>();

  // Only JSON bodies: drop the form and multipart parsers the app registers for unsubscribe.
  app.removeContentTypeParser(['application/x-www-form-urlencoded', 'multipart/form-data']);

  // A flood limit, counted per IP across every route here. Added as a hook of this scope, ahead of
  // the one below: the plugin's own per-route hooks would run after the session lookup.
  await app.register(rateLimit, {
    global: false,
    max: MAX_WATCH_REQUESTS_PER_MINUTE,
    timeWindow: '1 minute',
  });
  app.addHook('onRequest', app.rateLimit());

  // Runs before body parsing, so an unauthenticated caller gets 401 whatever it sends.
  app.addHook('onRequest', async (request, reply) => {
    const userId = await authenticate(request);
    if (userId === null)
      return reply.code(401).send(errorBody('unauthorized', 'Sign in to continue.'));
    users.set(request, userId);
  });

  const userOf = (request: FastifyRequest) => users.get(request)!;

  app.get('/watches', async (request, reply) =>
    reply.code(200).send(await store.list(userOf(request))),
  );

  app.post('/watches', async (request, reply) => {
    const body = newWatchSchema.safeParse(request.body);
    if (!body.success)
      return reply.code(400).send(errorBody('bad_request', describeIssues(body.error)));
    const created = await store.create(userOf(request), body.data);
    if (created === 'limit')
      return reply
        .code(409)
        .send(errorBody('watch_limit_reached', 'You have reached the limit of 20 watches.'));
    return reply.code(201).send(created);
  });

  app.patch('/watches/:id', async (request, reply) => {
    const params = watchIdParamsSchema.safeParse(request.params);
    if (!params.success) return notFound(reply);
    const body = watchPatchSchema.safeParse(request.body);
    if (!body.success)
      return reply.code(400).send(errorBody('bad_request', describeIssues(body.error)));
    const updated = await store.update(userOf(request), params.data.id, body.data, clock());
    return updated ? reply.code(200).send(updated) : notFound(reply);
  });

  app.delete('/watches/:id', async (request, reply) => {
    const params = watchIdParamsSchema.safeParse(request.params);
    if (!params.success) return notFound(reply);
    const removed = await store.remove(userOf(request), params.data.id);
    return removed ? reply.code(204).send() : notFound(reply);
  });
}
