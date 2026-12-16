# apps/api — AGENTS.md

Fastify HTTP API. It handles magic-link auth, watch CRUD (URL, include/exclude keywords, pause/delete), unsubscribe, and dashboard reads (last checked, last change, status).

Package: `@job-alerts/api`. Root rules in `/AGENTS.md` still apply.

## Commands

```bash
pnpm dev:api                             # watch mode on 127.0.0.1:3001 (API_HOST, API_PORT)
pnpm --filter @job-alerts/api test
```

## Map

- `main.ts`: reads env (`env.ts`: `DATABASE_URL`, `UNSUBSCRIBE_SECRET`, `API_HOST`, `API_PORT`, `LOG_LEVEL`), opens the DB, starts Fastify, closes on SIGTERM or SIGINT. Only `main.ts` reads `process.env`.
- `app.ts`: `buildApp(options)`, the Fastify app tests `inject` into. Its request log serializer hides unsubscribe tokens and query strings (`redactUrl`).
- `unsubscribe/` (spec: `docs/specs/watch-management.md`): `GET /unsubscribe/:token` shows a page with one button and changes nothing; `POST` pauses the watch (`store.ts`: `createPauseWatch`, keeps an earlier `pausedAt`). A bad token is 404; a deleted watch is 200.
- Watch routes: not built yet (delivery 3, after `auth-magic-link`).

## Conventions

- Every route validates its body, params and query with a Zod schema from `packages/shared`. Responses are typed from the same schemas.
- One route plugin per resource. Handlers stay thin, and logic lives in plain functions that can be tested without Fastify.
- Scope every query to the authenticated user. Never return another user's watches.
- The API never fetches career pages or sends alert emails. That is worker work: enqueue or persist, then return.
- Log with Pino (the request logger), never `console`. Don't log email addresses, tokens or keywords.
- Errors use one consistent JSON error shape. Don't leak stack traces.

## Testing

- Test routes through `fastify.inject()`, covering success, validation failure and auth failure.
- Mock the queue. Use a test database for integration tests, never a shared one.

## Done also means

- Every new or changed route has an auth test and a validation test.
