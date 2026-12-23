import { SIGN_IN_LINK_TTL_MS, signInRequestSchema } from '@job-alerts/shared';
import type { FastifyInstance } from 'fastify';
import { errorBody } from '../errors.ts';
import type { AuthStore, EnqueueSignInLink } from './auth.ts';

export type AuthRoutesOptions = {
  store: AuthStore;
  enqueueSignInLink: EnqueueSignInLink;
  clock: () => Date;
};

export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions) {
  const { store, enqueueSignInLink, clock } = options;

  // Only JSON bodies, so a cross-site form can't request a link.
  app.removeContentTypeParser(['application/x-www-form-urlencoded', 'multipart/form-data']);

  app.post('/auth/sign-in', async (request, reply) => {
    const body = signInRequestSchema.safeParse(request.body);
    if (!body.success)
      return reply.code(400).send(errorBody('bad_request', 'Enter a valid email address.'));
    const createdAt = clock();
    const row = await store.createSignInToken({
      email: body.data.email,
      requestIp: request.ip,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + SIGN_IN_LINK_TTL_MS),
    });
    // A held request gets the same answer, so the caller can't tell which addresses exist.
    if (row) await enqueueSignInLink({ signInTokenId: row.id });
    return reply.code(202).send({ ok: true });
  });
}
