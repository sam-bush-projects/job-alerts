# apps/worker — AGENTS.md

A long-running Node process that consumes BullMQ jobs. For each watch check it runs: fetch → extract → diff → match → email. This is where the product's correctness lives.

Package: `@job-alerts/worker`. Root rules in `/AGENTS.md` still apply.

## Commands

```bash
pnpm --filter @job-alerts/worker dev        # run against local Redis/Postgres
pnpm --filter @job-alerts/worker test       # Vitest
pnpm exec vitest run --project worker extract      # extractor fixture tests only
```

## Map

- `main.ts`: reads env, wires logger, DB, Redis, the page fetcher and the email sender, starts the workers, logs `worker ready`. `env.ts`: `parseEnv` (errors name variables, never print values). `runtime.ts`: `startWorkers` and `registerShutdown`. `registry.ts`: queue name to `{ schema, process(payload, deps, { attempt }) }` (`attempt` is BullMQ's `attemptsStarted`). `processors.ts`: `createRegistry({ fetchPage, enqueueWatchCheck, enqueueSendAlerts, deliverAlerts, sendSignInEmail, appUrl })` registers `schedule-checks`, `watch-check`, `send-alerts` and `send-sign-in-link`; `processors.int.test.ts` runs both end to end against Postgres and Redis.
- `extract/`: `extract({ body, url, contentType, requestedUrl? })` in `index.ts`, pure and synchronous (spec: `docs/specs/posting-extraction.md`). A platform feed address goes only to `json-feed.ts` (spec `platform-feeds`). Otherwise tries `schema-org.ts` (JSON-LD `JobPosting`), then `css-selectors.ts` with the host's rule from `rules.ts`; `normalise.ts` cleans titles, resolves URLs and keys postings. Returns `ok: false` (`unsupported-page`, `layout-changed`, `extraction-error` when its own code throws) instead of throwing. Add a site rule with the `add-extractor` skill.
- `fetch/`: `createPageFetcher({ botInfoUrl, now?, sleep?, lookup?, allowLocal? })` returns `fetchPage({ url, validators, accept? })` (spec `page-fetching`): plain HTTP with Node's `fetch`; URL guard (`url-guard.ts`: http(s) only, and before every request, robots.txt and redirect hops included, the host is resolved through DNS and refused if any address is loopback, private, link-local, IPv4-mapped or NAT64; the connection isn't pinned, so DNS rebinding remains a v1 gap; in the cluster, `deploy/k8s/worker-egress.yaml` blocks private addresses except on the pod's own node); robots.txt (cached 24 h per origin), `JobAlertsBot` User-Agent with `BOT_INFO_URL`, a 10 s per-host gap, ETag/Last-Modified plus a body hash, one 20 s budget per `fetchPage` call (robots.txt, hops and body; gap waits don't count), 5 redirects, 5 MB, HTML only (`accept: 'json'`: `application/json` only, 20 MB). Never throws; failures are `kind: 'failed'`. Share one fetcher per process: the robots cache and rate limit live in it. Every outbound page request goes through it. `capture-fixture.ts`: `captureFixture`, the logic of `pnpm fixture:capture` (`json-feed` asks for JSON and writes `page.json`).
- `bin/capture-fixture.ts`: the `pnpm fixture:capture <url> <name> <strategy>` CLI (reads `BOT_INFO_URL` only). Only `src/bin/` and `main.ts` read `process.env`.
- `jobs/` (spec: `docs/specs/watch-check.md`): BullMQ processors, kept thin, with every dependency injected. `watch-check.ts`: `processWatchCheck` fetches (the feed instead of the page for a `findJobBoard` link), extracts, baselines or diffs against stored keys, matches new postings and saves postings and unsent alerts in one `saveCheck`, then queues `send-alerts` after a successful check that leaves unsent alerts. `watch-health.ts`: pure `nextHealth` and `isSuspectEmpty`. `send-alerts.ts`: `processSendAlerts` emails a watch's unsent alerts in one message and sets `sentAt`. `enqueue-send-alerts.ts`: `createEnqueueSendAlerts(queue)`, one job per watch (BullMQ deduplication by watch id) with retries.
- `jobs/send-sign-in-link.ts` (spec: `docs/specs/auth-magic-link.md`): `processSendSignInLink` makes the token, saves only its hash and emails the link (`renderSignInEmail`, `createSignInEmailSender`); `store/sign-in-token-store.ts` holds its queries. Used and expired rows are skipped. A temporary send failure throws without Resend's message (the retry makes a new token); a permanent one logs a warning and completes.
- `store/`: `types.ts` (`WatchCheckStore`, `AlertOutbox`), the Postgres implementations `watch-check-store.ts` and `alert-outbox.ts`, and `memory-store.ts`, an in-memory store with the same contract for job tests.
- `match/types.ts`: `MatchPosting`, the shape of `matchPosting` from `keyword-matching`. `notify/types.ts`: `DeliverAlerts`, implemented by `createDeliverAlerts` in `notify/deliver-alerts.ts`.
- `notify/` (spec: `docs/specs/alert-email.md`): `renderAlertEmail` in `render-alert-email.ts` builds the subject, text and HTML (HTML-escaped, only http(s) links, unsubscribe and watched-page links in both bodies). `alertIdempotencyKey(watchId, postingKeys)` in `idempotency-key.ts` gives `alert/<watchId>/<sha256 of sorted keys>`. `createAlertEmailSender({ apiKey, from, fetch?, timeoutMs? })` in `send-alert-email.ts` returns `sendAlertEmail`, which POSTs to Resend with the idempotency key and `List-Unsubscribe` headers, times out after 10 s, never throws, and marks network errors, timeouts, 408, 429, 5xx and an in-progress 409 as temporary (`permanent: false`). Env: `RESEND_API_KEY`, `ALERT_FROM_EMAIL`, `APP_URL`, `UNSUBSCRIBE_SECRET` (32+ chars) in `env.ts`.

**Scheduling (spec: `docs/specs/watch-management.md`):** `main.ts` registers one repeating job, `schedule-checks`. Every minute `jobs/schedule-checks.ts` reads the due watches (`store/due-watches.ts`: not paused, never checked or last checked 30 minutes ago, or 24 hours ago for an `unsupported` watch) and queues a `watch-check` for each with `jobs/enqueue-watch-check.ts` (deduplicated by watch id). The database alone decides what is due.

**`pnpm watch:add`:** `bin/add-watch.ts` calls `addWatch` in `watches/add-watch.ts`, which creates a watch, and its user if needed, in a local database only. The unsubscribe page is served by `apps/api`, so `APP_URL` must reach it: port 3000 under `pnpm dev` (web forwards to the API), or 3001 with only `pnpm dev:api`.

Planned layout for the watch loop:

- Playwright fallback for JavaScript-rendered pages: v1, not MVP.
- `match/`: applies include/exclude keywords using the rules in `packages/shared`.

## Watch-loop rules

- **First fetch of a watch = baseline.** Store the postings and send no alert.
- Each posting has a **stable key**. Alerts are deduplicated on (watch, posting key).
- Fetch failures update the watch's health status. They never throw past the job, and they never alert users about postings.
- An unchanged page (304, or identical content) exits early without re-extracting.

## Scraping and email safety

- Use plain HTTP first and Playwright only when HTTP can't get the postings. Cap concurrent browser sessions.
- Honour `robots.txt`, send a descriptive `User-Agent`, and enforce per-domain rate limits.
- Extraction order: hiring-platform JSON feed → schema.org `JobPosting` → CSS selectors → LLM (Later tier, don't build yet).
- Before adding a new site type or parser, check the site's terms.
- Every email includes a working one-click unsubscribe.

## Testing

- Extractor tests use saved pages in `test-fixtures/careers-pages/`, loaded with `loadFixture` from `@job-alerts/test-utils`, never live URLs. Format and workflow: `docs/testing.md`.
- To fix a parser, add or refresh a fixture first, write a failing test, then fix the parser.
- Tests that need real Postgres or Redis are named `*.int.test.ts` and run with `pnpm test:int`, not `pnpm test`.
- Watch-loop tests must cover baseline, no-change, new posting, keyword match, exclusion, duplicate and page failure.
- Mock Resend and the network. Use real Redis/Postgres only in integration tests.

## Done also means

- No new outbound request path bypasses the fetch layer's robots/rate-limit checks.
- The extractor change ships with a fixture and a test.
