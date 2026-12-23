import rateLimit from '@fastify/rate-limit';
import {
  createAuthToken,
  hashAuthToken,
  SESSION_TTL_MS,
  SIGN_IN_LINK_TTL_MS,
  signInRequestSchema,
  verifyTokenParamsSchema,
} from '@job-alerts/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { errorBody } from '../errors.ts';
import { MAX_AUTH_REQUESTS_PER_MINUTE, type AuthStore, type EnqueueSignInLink } from './auth.ts';
import { sessionCookie } from './cookie.ts';
import { renderConfirmPage, renderInvalidPage, renderSpentPage } from './pages.ts';

export type AuthRoutesOptions = {
  store: AuthStore;
  enqueueSignInLink: EnqueueSignInLink;
  appUrl: string;
  clock: () => Date;
};

function sendPage(reply: FastifyReply, statusCode: number, html: string) {
  return reply
    .code(statusCode)
    .type('text/html; charset=utf-8')
    .header('cache-control', 'no-store')
    .send(html);
}

export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions) {
  const { store, enqueueSignInLink, clock } = options;
  const homeUrl = `${options.appUrl.replace(/\/+$/, '')}/`;

  // A flood limit, counted per IP across every route here. Awaited so it covers the routes below.
  await app.register(rateLimit, { max: MAX_AUTH_REQUESTS_PER_MINUTE, timeWindow: '1 minute' });

  /** The token in the params and its hash, when a row has that hash; else null. */
  const resolve = async (params: unknown) => {
    const parsed = verifyTokenParamsSchema.safeParse(params);
    if (!parsed.success) return null;
    const hash = await hashAuthToken(parsed.data.token);
    return (await store.findSignInToken(hash)) ? { token: parsed.data.token, hash } : null;
  };

  // Changes nothing: mail scanners open links.
  app.get('/auth/verify/:token', async (request, reply) => {
    const found = await resolve(request.params);
    if (!found) return sendPage(reply, 404, renderInvalidPage(homeUrl));
    return sendPage(reply, 200, renderConfirmPage(`/auth/verify/${found.token}`, homeUrl));
  });

  // Takes the confirm page's form; the body is never read.
  app.post('/auth/verify/:token', async (request, reply) => {
    const found = await resolve(request.params);
    if (!found) return sendPage(reply, 404, renderInvalidPage(homeUrl));
    const now = clock();
    const sessionToken = createAuthToken();
    const started = await store.startSession({
      signInTokenHash: found.hash,
      sessionTokenHash: await hashAuthToken(sessionToken),
      now,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    });
    if (!started) return sendPage(reply, 410, renderSpentPage(homeUrl));
    return reply
      .header('cache-control', 'no-store')
      .header('set-cookie', sessionCookie(sessionToken))
      .redirect(homeUrl, 303);
  });

  // A child scope, so dropping the form parsers leaves the verify routes able to take a form.
  app.register(async (jsonOnly) => {
    // Only JSON bodies, so a cross-site form can't request a link.
    jsonOnly.removeContentTypeParser(['application/x-www-form-urlencoded', 'multipart/form-data']);

    jsonOnly.post('/auth/sign-in', async (request, reply) => {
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
  });
}
