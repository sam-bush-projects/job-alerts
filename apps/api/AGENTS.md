# apps/api — AGENTS.md

Fastify HTTP API. It handles magic-link auth, watch CRUD (URL, include/exclude keywords, pause/delete), unsubscribe, and dashboard reads (last checked, last change, status).

Package: `@job-alerts/api`. Root rules in `/AGENTS.md` still apply.

## Commands

```bash
pnpm --filter @job-alerts/api dev
pnpm --filter @job-alerts/api test
```

## Map

- `src/env.ts`: validates the environment (`parseEnv`); errors name variables, never values.
- `src/app.ts`: `buildApiApp({ logger, clock, unsubscribe, auth, watchStore, trustProxy? })` is what `main.ts` runs: the watch routes authenticate by session. It calls `buildApp({ logger, clock, unsubscribe, watches?, auth?, trustProxy? })`, which builds Fastify with the request log, the error and not-found handlers, and the routes. `GET /healthz` (the Kubernetes probes) answers `{"status":"ok"}` without the database or Redis, and is logged at `debug`. `trustProxy` (env `TRUST_PROXY`, comma-separated addresses or CIDR ranges) names the proxies whose `X-Forwarded-For` sets `request.ip`, which the per-IP sign-in and watch limits count; unset, `request.ip` is the socket address. Watch routes register only when `watches` is given, sign-in routes only when `auth` is. A 500 logs the error's name, code, route and stack frames, never its message.
- `src/errors.ts`: `errorBody(code, message)`, the one JSON error shape.
- `src/html.ts`: `page` and `escapeHtml`, for the HTML the link routes answer with.
- `src/unsubscribe/`: `routes.ts` (thin plugin), `unsubscribe.ts` (token check, its pages), `store.ts` (`createPauseWatch`, SQL).
- `src/watches/`: `routes.ts` (thin plugin: auth hook, JSON-only bodies, `GET/POST /watches`, `PATCH/DELETE /watches/:id`; a per-IP flood limit, checked before the session), `watches.ts` (`MAX_WATCHES_PER_USER`, `MAX_WATCH_REQUESTS_PER_MINUTE`, 120 across all the watch routes, `Authenticate`, `WatchStore`, `toWatch`, which picks the `health` fields one by one so `lastError` is never returned), `store.ts` (`createWatchStore`, SQL scoped by user id).
- `src/auth/` (spec `auth-magic-link`): `routes.ts` (`POST /auth/sign-in`, JSON only; `GET/POST /auth/verify/:token`, where only the POST uses the link and takes a form; `POST /auth/sign-out`, no body needed; `DELETE /auth/account`, which deletes the signed-in user and by cascade everything stored for them, spec `launch-pages`), `pages.ts` (the link's pages), `cookie.ts` (sets, clears and reads `ja_session`; `Secure` when `APP_URL` is https), `authenticate.ts` (`createAuthenticate`, the `Authenticate` the watch routes take), `enqueue-sign-in-link.ts` (the queue's connection, which fails while Redis is down and keeps reconnecting; `createEnqueueSignInLink`, `closeSignInQueue`), `auth.ts` (`AuthStore`, `EnqueueSignInLink`, the hourly link limits, where the per-IP one counts IPv6 by /56 and `routes.ts` stores that network as `requestIp`, and the per-IP flood limit of 60 a minute on all `/auth/*` routes), `store.ts` (`createAuthStore`; counts and inserts in one locked transaction, returns `null` over a limit; uses a link and starts its session in one transaction; finds and ends sessions; deletes a user; its errors drop Drizzle's message).
- `src/main.ts`: reads env (`APP_URL` and `REDIS_URL` included), creates the logger, database and sign-in queue, starts the server with `buildApiApp`; on SIGTERM/SIGINT closes the app, the queue, then the database.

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
