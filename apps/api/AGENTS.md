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
- `src/app.ts`: `buildApp({ logger, clock, unsubscribe, watches?, auth?, trustProxy? })` builds Fastify with the request log, the error and not-found handlers, and the routes. `GET /healthz` (the Kubernetes probes) answers `{"status":"ok"}` without the database or Redis, and is logged at `debug`. `trustProxy` (env `TRUST_PROXY`, comma-separated addresses or CIDR ranges) names the proxies whose `X-Forwarded-For` sets `request.ip`, which the per-IP sign-in limit counts; unset, `request.ip` is the socket address. Watch routes register only when `watches` is given, sign-in routes only when `auth` is.
- `src/errors.ts`: `errorBody(code, message)`, the one JSON error shape.
- `src/html.ts`: `page` and `escapeHtml`, for the HTML the link routes answer with.
- `src/unsubscribe/`: `routes.ts` (thin plugin), `unsubscribe.ts` (token check, its pages), `store.ts` (`createPauseWatch`, SQL).
- `src/watches/`: `routes.ts` (thin plugin: auth hook, JSON-only bodies, `GET/POST /watches`, `PATCH/DELETE /watches/:id`), `watches.ts` (`MAX_WATCHES_PER_USER`, `Authenticate`, `WatchStore`, `toWatch`), `store.ts` (`createWatchStore`, SQL scoped by user id).
- `src/auth/` (spec `auth-magic-link`): `routes.ts` (`POST /auth/sign-in`, JSON only; `GET/POST /auth/verify/:token`, where only the POST uses the link and takes a form; `POST /auth/sign-out`, no body needed), `pages.ts` (the link's pages), `cookie.ts` (sets, clears and reads `ja_session`; `Secure` when `APP_URL` is https), `authenticate.ts` (`createAuthenticate`, the `Authenticate` the watch routes take), `auth.ts` (`AuthStore`, `EnqueueSignInLink`, the hourly link limits and the per-IP flood limit of 60 a minute on all `/auth/*` routes), `store.ts` (`createAuthStore`; counts and inserts in one locked transaction, returns `null` over a limit; uses a link and starts its session in one transaction; finds and ends sessions; its errors drop Drizzle's message). `main.ts` doesn't register it yet.
- `src/main.ts`: reads env, creates the logger and database, starts the server, closes on SIGTERM/SIGINT. It registers only unsubscribe (not the watch routes) until `auth-magic-link` adds the rest.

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
