import rateLimit, { normalizeIP } from '@fastify/rate-limit';
import {
  createAuthToken,
  hashAuthToken,
  SESSION_TTL_MS,
  SIGN_IN_LINK_TTL_MS,
  signInRequestSchema,
  signInTokenState,
  verifyTokenParamsSchema,
} from '@job-alerts/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { errorBody } from '../errors.ts';
import {
  IPV6_LINK_LIMIT_PREFIX,
  MAX_AUTH_REQUESTS_PER_MINUTE,
  type AuthStore,
  type EnqueueSignInLink,
} from './auth.ts';
import { createAuthenticate } from './authenticate.ts';
import { clearedSessionCookie, readSessionToken, sessionCookie } from './cookie.ts';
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
    .header('referrer-policy', 'no-referrer') // the page's URL holds the token
    .send(html);
}

export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions) {
  const { store, enqueueSignInLink, clock } = options;
  const homeUrl = `${options.appUrl.replace(/\/+$/, '')}/`;

  const secure = new URL(homeUrl).protocol === 'https:';

  // A flood limit, counted per IP across every route here. Awaited so it covers the routes below.
  await app.register(rateLimit, { max: MAX_AUTH_REQUESTS_PER_MINUTE, timeWindow: '1 minute' });

  /** The token in the params, its hash and the row with that hash; null when there is none. */
  const resolve = async (params: unknown) => {
    const parsed = verifyTokenParamsSchema.safeParse(params);
    if (!parsed.success) return null;
    const hash = await hashAuthToken(parsed.data.token);
    const row = await store.findSignInToken(hash);
    return row ? { token: parsed.data.token, hash, row } : null;
  };

  // Changes nothing: mail scanners open links.
  app.get('/auth/verify/:token', async (request, reply) => {
    const found = await resolve(request.params);
    if (!found) return sendPage(reply, 404, renderInvalidPage(homeUrl));
    if (signInTokenState(found.row, clock()) !== 'valid')
      return sendPage(reply, 410, renderSpentPage(homeUrl));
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
      .header('set-cookie', sessionCookie(sessionToken, secure))
      .redirect(homeUrl, 303);
  });

  const authenticate = createAuthenticate({ store, clock });

  // The body is never read, so an empty one sent as JSON is fine. Other types get 415, so a
  // cross-site form can't sign anyone out.
  app.register(async (bodiless) => {
    bodiless.removeAllContentTypeParsers();
    bodiless.addContentTypeParser(
      'application/json',
      { parseAs: 'string', bodyLimit: 1024 },
      (_request, _body, done) => done(null),
    );

    // The answer is the same whether or not there was a session.
    bodiless.post('/auth/sign-out', async (request, reply) => {
      const token = readSessionToken(request.headers.cookie);
      if (token) await store.endSession(await hashAuthToken(token));
      return reply.code(204).header('set-cookie', clearedSessionCookie(secure)).send();
    });

    // The SameSite=Lax cookie isn't sent with a cross-site DELETE.
    bodiless.delete('/auth/account', async (request, reply) => {
      const userId = await authenticate(request);
      if (!userId)
        return reply.code(401).send(errorBody('unauthorized', 'Sign in to delete your account.'));
      await store.deleteUser(userId);
      // Only after the delete: a failure leaves the user signed in.
      return reply.code(204).header('set-cookie', clearedSessionCookie(secure)).send();
    });
  });

  // A child scope, so dropping the form parsers leaves the verify routes able to take a form.
  app.register(async (jsonOnly) => {
    // Only JSON bodies, so a cross-site form can't request a link.
    jsonOnly.removeContentTypeParser([
      'application/x-www-form-urlencoded',
      'multipart/form-data',
      'text/plain',
    ]);

    jsonOnly.post('/auth/sign-in', async (request, reply) => {
      const body = signInRequestSchema.safeParse(request.body);
      if (!body.success)
        return reply.code(400).send(errorBody('bad_request', 'Enter a valid email address.'));
      const createdAt = clock();
      const row = await store.createSignInToken({
        email: body.data.email,
        requestIp: normalizeIP(request.ip, IPV6_LINK_LIMIT_PREFIX),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + SIGN_IN_LINK_TTL_MS),
      });
      // A held request gets the same answer, so the caller can't tell which addresses exist.
      if (row) await enqueueSignInLink({ signInTokenId: row.id });
      return reply.code(202).send({ ok: true });
    });
  });
}
