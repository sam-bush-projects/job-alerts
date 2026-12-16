import { unsubscribeTokenParamsSchema } from '@job-alerts/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { errorBody } from '../errors.ts';
import { checkToken, renderConfirmPage, renderDonePage, type PauseWatch } from './unsubscribe.ts';

export type UnsubscribeRoutesOptions = {
  secret: string;
  pauseWatch: PauseWatch;
  clock: () => Date;
};

function notFound(reply: FastifyReply) {
  return reply.code(404).send(errorBody('not_found', 'This link is not valid.'));
}

export async function unsubscribeRoutes(app: FastifyInstance, options: UnsubscribeRoutesOptions) {
  const { secret, pauseWatch, clock } = options;

  /** The watch id for a valid token in the request params, else null. */
  const resolve = async (params: unknown) => {
    const parsed = unsubscribeTokenParamsSchema.safeParse(params);
    if (!parsed.success) return null;
    const watchId = await checkToken(parsed.data.token, secret);
    return watchId === null ? null : { token: parsed.data.token, watchId };
  };

  app.get('/unsubscribe/:token', async (request, reply) => {
    const found = await resolve(request.params);
    if (!found) return notFound(reply);
    return reply
      .code(200)
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(renderConfirmPage(`/unsubscribe/${found.token}`));
  });

  app.post('/unsubscribe/:token', async (request, reply) => {
    const found = await resolve(request.params);
    if (!found) return notFound(reply);
    await pauseWatch(found.watchId, clock());
    return reply
      .code(200)
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(renderDonePage());
  });
}
