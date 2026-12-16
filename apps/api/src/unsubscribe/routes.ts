import { verifyUnsubscribeToken } from '@job-alerts/shared';
import type { FastifyInstance } from 'fastify';
import type { PauseWatch } from './store.ts';

// GET shows a page and changes nothing, because mail scanners open links. POST pauses the watch:
// the page's button and the inbox's RFC 8058 one-click request both use it. The signed token is
// the only proof needed (docs/specs/watch-management.md, AC-18 to AC-22).

export interface UnsubscribeOptions {
  unsubscribeSecret: string;
  pauseWatch: PauseWatch;
}

const page = (title: string, body: string) =>
  [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title></head><body>`,
    `<h1>${title}</h1>`,
    body,
    '</body></html>',
  ].join('\n');

/** TOKEN_SHAPE already rules out these characters; escaping keeps the page safe if it changes. */
const escapeAttribute = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

// Tokens are `<uuid>.<base64url>`, so a valid one needs no escaping; anything else is a 404.
const TOKEN_SHAPE = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]+$/;

export async function unsubscribeRoutes(
  app: FastifyInstance,
  { unsubscribeSecret, pauseWatch }: UnsubscribeOptions,
): Promise<void> {
  // Form posts: the one-click body is `List-Unsubscribe=One-Click`, the page's button sends
  // nothing. Neither body changes what happens, so it is read and ignored.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: 1024 },
    (_request, _body, done) => done(null, {}),
  );

  const watchIdOf = async (token: string) =>
    TOKEN_SHAPE.test(token) ? verifyUnsubscribeToken(token, unsubscribeSecret) : null;

  const notFound = page('Link not found', '<p>This unsubscribe link isn’t valid.</p>');

  app.get<{ Params: { token: string } }>('/unsubscribe/:token', async (request, reply) => {
    const { token } = request.params;
    reply.type('text/html; charset=utf-8').header('cache-control', 'no-store');
    if (!(await watchIdOf(token))) return reply.code(404).send(notFound);
    return page(
      'Stop these job alerts?',
      [
        '<p>You will get no more emails for this watched page.</p>',
        `<form method="post" action="/unsubscribe/${escapeAttribute(token)}">`,
        '<button type="submit">Unsubscribe</button>',
        '</form>',
      ].join('\n'),
    );
  });

  app.post<{ Params: { token: string } }>('/unsubscribe/:token', async (request, reply) => {
    reply.type('text/html; charset=utf-8').header('cache-control', 'no-store');
    const watchId = await watchIdOf(request.params.token);
    if (!watchId) return reply.code(404).send(notFound);
    // A deleted watch sends nothing more, so it is unsubscribed too (AC-21).
    await pauseWatch(watchId);
    return page('Unsubscribed', '<p>You will get no more emails for this watched page.</p>');
  });
}
