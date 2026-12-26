# packages/shared — AGENTS.md

Code shared by web, API and worker: Zod schemas, inferred types, queue job names and payloads, and pure domain logic such as keyword matching and posting-key generation.

Package: `@job-alerts/shared`. Root rules in `/AGENTS.md` still apply.

## Commands

```bash
pnpm --filter @job-alerts/shared test
pnpm --filter @job-alerts/shared typecheck
```

## Map

- `src/keywords.ts`: `keywordListSchema` / `watchKeywordsSchema` (trimmed, deduplicated keyword lists) and `matchPosting(posting, keywords)`, the include/exclude title matching rules.
- `src/queue.ts`: queue names and job payload schemas (`WATCH_CHECK_QUEUE`, `watchCheckPayloadSchema`, `SEND_ALERTS_QUEUE`, `sendAlertsPayloadSchema`, `SCHEDULE_CHECKS_QUEUE`, `scheduleChecksPayloadSchema`, `SEND_SIGN_IN_LINK_QUEUE`, `sendSignInLinkPayloadSchema`).
- `src/auth.ts`: `signInRequestSchema`, `createAuthToken`, `hashAuthToken` (SHA-256 hex), `signInTokenState` (valid, used or expired), `authTokenSchema` / `verifyTokenParamsSchema`, `SESSION_TTL_MS` and `SIGN_IN_LINK_TTL_MS` (spec: `docs/specs/auth-magic-link.md`).
- `src/watch.ts`: `watchUrlSchema`, `newWatchSchema` (what a user enters to create a watch; refuses a single-job link with `params.reason: 'single-job'`), `watchPatchSchema` (keywords and `paused`, never the URL), `watchIdParamsSchema` and `watchSchema` / `Watch` (the API response shape, with `watchHealthSchema` as its `health`).
- `src/job-board.ts`: `findJobBoard(url)` (platform, feed address, `singleJob` and `filtered` of a hiring platform's job-list or single-job link, else `null`; a single job has no feed address) and `jobFeedPlatform(url)` (the reverse, for a feed address). The only list of platform hosts (spec: `docs/specs/platform-feeds.md`).
- `src/watch-state.ts`: `watchState(watch, now)`, the one rule for the state a user sees, `OVERDUE_AFTER_MS` (spec: `docs/specs/watch-dashboard.md`) and `UNSUPPORTED_CHECK_INTERVAL_MS`, which the worker's schedule uses too (spec: `docs/specs/unsupported-sites.md`).
- `src/posting.ts`: `postingSchema` / `Posting` (key, title, absolute http(s) URL) and `postingKey(url)`, the stable key from the normalised URL.
- `src/unsubscribe-token.ts`: `createUnsubscribeToken(watchId, secret)` and `verifyUnsubscribeToken(token, secret)` (async, Web Crypto HMAC-SHA256, `<watchId>.<base64url signature>`, `null` when invalid; spec: `docs/specs/alert-email.md`), and `unsubscribeTokenParamsSchema` for the `/unsubscribe/:token` route params (spec: `docs/specs/watch-management.md`).

## Conventions

- ESLint enforces that this package imports no Node built-ins, no `process` and no other workspace packages.
- Code here is pure and isomorphic. It has no Node-only APIs, no I/O, no DB, no Redis and no env access, because it runs in the browser too.
- Define the Zod schema first and derive types with `z.infer`. Don't hand-write duplicate interfaces.
- Queue job payloads are defined here so that producer and consumer can't drift apart.
- Breaking changes to a schema affect every app. Update all consumers in the same change.

## Testing

- Every pure function has table-driven Vitest tests. Keyword matching and posting-key stability need edge cases (case, punctuation, Unicode, empty lists).

## Done also means

- `pnpm check` passes across the whole repo, not just this package, because every app consumes it.
