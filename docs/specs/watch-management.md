---
status: approved # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [api, worker, shared]
---

# Watch management

## Problem

The worker can check a watch and email its alerts, but nothing creates a watch or asks for a check, so no alert can happen yet. Users also need to stop alerts. See the plan's MVP rows "Add a watch: page URL, include keywords, exclude keywords" and "Pause, delete and one-click unsubscribe", and "A scheduler queues one check per watch" under Architecture.

## Scope

**In:**

- **Scheduling (worker):** a `schedule-checks` job that runs every minute and queues a `watch-check` for each watch that is due.
- **`pnpm watch:add` (worker, local only):** creates a watch from the command line, so M1 (first real alert from a live page) doesn't wait for sign-in and the web app.
- **Watch API (`apps/api`):** create, list, edit keywords, pause, resume and delete, for the signed-in user.
- **Unsubscribe (`apps/api`):** the page and the one-click endpoint behind the link in every alert email.
- Zod schemas for these in `packages/shared`.

**Out (and where it goes instead):**

- Sign-in, sessions and creating users from the web: `auth-magic-link`.
- Screens for adding, editing and pausing a watch, and reading its health (last checked, status): `watch-dashboard`.
- Running a check, baselines, deduplication and health fields: `watch-check` (implemented).
- Per-watch check frequency and daily digest: v1 (plan: "Daily digest option and per-watch check frequency").
- Finding out whether a page can be extracted before saving the watch: not planned for MVP. The first check records it in the watch's health.
- Account-wide unsubscribe: not planned for MVP. The link pauses one watch (`alert-email` Decision 3).

## Behaviour

### Scheduling

The database is the only record of what to check, so pausing or deleting a watch needs no Redis cleanup and the API never touches Redis.

- At start, the worker upserts one BullMQ job scheduler, `schedule-checks`, with `every: 60_000`. Upserting the same id again (a restart, or a second worker) leaves one scheduler.
- The `schedule-checks` processor selects watches where `pausedAt` is null and `lastCheckedAt` is null or at least 30 minutes old (24 hours for an `unsupported` watch, see `unsupported-sites`), and queues `watch-check` for each, deduplicated by watch id. A watch whose check is still waiting or running isn't queued twice. This uses BullMQ's `deduplication` option, which releases the watch when its job completes or fails, not a fixed `jobId`, which would block the watch for as long as the finished job is kept.
- `watch-check` jobs get 1 attempt. If one crashes before it records `lastCheckedAt`, the watch is still due and the next run queues it again.

A new watch is therefore checked within about a minute, with no separate trigger.

### `pnpm watch:add`

`pnpm watch:add <email> <url> [--include a,b] [--exclude c,d]` validates its input with the shared schema, creates the user if the email is new, inserts the watch and prints its id. It refuses a `DATABASE_URL` whose host isn't local, like `pnpm db:readonly-role`. It sends no email and queues no job.

### Watch API

| Route                 | Body                              | Success                                  |
| --------------------- | --------------------------------- | ---------------------------------------- |
| `POST /watches`       | `{ url, include, exclude }`       | 201 and the watch                        |
| `GET /watches`        | none                              | 200 and the user's watches, newest first |
| `PATCH /watches/:id`  | `{ include?, exclude?, paused? }` | 200 and the watch                        |
| `DELETE /watches/:id` | none                              | 204                                      |

- A watch in a response is `{ id, url, include, exclude, paused, createdAt, health }` (`health`: `watch-dashboard`).
- `url` must be http(s), at most 2048 characters, without a username or password. A new watch's `url` can't be a link to a single job on a hiring platform (`platform-feeds`, Adding a watch). The keyword rules are `watchKeywordsSchema`. The worker still refuses private addresses when it fetches.
- Every query is scoped to the signed-in user. Another user's watch answers 404, the same as one that doesn't exist.
- The user comes from an injected `authenticate(request)`, which `auth-magic-link` will implement. Until it exists, the API's `main.ts` registers only the unsubscribe routes (the same approach as `watch-check` Decision 5).
- **Flood limit:** at most 120 requests per client IP (per /64 for IPv6) in a fixed one-minute window across all `/watches` routes, counted in each API process's memory. The window starts at the IP's first request. It is checked before the session, so over it the answer is 429 and nothing reads the database. Its count is separate from the one on `/auth/*`.
- Errors are `{ error: { code, message } }`.
- Deleting a watch also deletes its postings and alerts (existing cascades).

### Unsubscribe

`GET /unsubscribe/:token` shows a small HTML page with one button, and changes nothing, because mail scanners open links. `POST /unsubscribe/:token` pauses the watch. Both the button and the inbox provider's one-click request (RFC 8058, body `List-Unsubscribe=One-Click`) use the POST. No sign-in is needed: the signed token is the proof.

The API needs the same `UNSUBSCRIBE_SECRET` as the worker, and the email link is `<APP_URL>/unsubscribe/<token>`, so `APP_URL` must reach these routes.

## Acceptance criteria

### Scheduling

Test file: `apps/worker/src/jobs/schedule-checks.int.test.ts` (real Postgres and Redis)

- **AC-1:** Given a watch that was never checked, when `schedule-checks` runs, then exactly 1 `watch-check` job with its id is queued.
- **AC-2:** Given watches last checked 29 and 30 minutes ago, when `schedule-checks` runs, then only the second is queued.
- **AC-3:** Given a paused watch that was never checked, when `schedule-checks` runs, then 0 jobs are queued.
- **AC-4:** Given a due watch whose `watch-check` job is still waiting, when `schedule-checks` runs again, then there is still exactly 1 job for it.
- **AC-5:** Given the scheduler is registered twice, when the job schedulers are listed, then there is exactly 1, with `every` 60 000.
- **AC-6:** Given a queued `watch-check` that failed without updating `lastCheckedAt`, when `schedule-checks` runs again, then the watch is queued again.

### `pnpm watch:add`

Test file: `apps/worker/src/watches/add-watch.int.test.ts`, except AC-9

- **AC-7:** Given a new email, a URL and keywords, when the command runs, then 1 user and 1 watch exist with those values. Run again with the same email in another case and another URL, there is still 1 user, with 2 watches.
- **AC-8:** Given an invalid email, a `ftp:` URL or a keyword over 50 characters, when the command runs, then it names the bad field and inserts nothing.
- **AC-9:** Given a `DATABASE_URL` on a non-local host, when the command runs, then it fails before opening a connection. (Test file `apps/worker/src/watches/add-watch.test.ts`.)

### Watch API

Test file: `apps/api/src/watches/routes.test.ts` (Fastify `inject`), except AC-14 to AC-16, which use `apps/api/src/watches/store.int.test.ts`

- **AC-10:** Given a signed-in user, when they `POST /watches` with a valid body, then the answer is 201 with the watch, `paused` is false, and `GET /watches` lists it.
- **AC-11:** Given no signed-in user, when any `/watches` route is called, then the answer is 401 and nothing is read or written.
- **AC-12:** Given a URL that is not http(s), is over 2048 characters or contains a username, or a keyword list over 20 entries, when posted, then the answer is 400 with the error shape and 0 watches are created.
- **AC-13:** Given a user with 20 watches, when they create another, then the answer is 409 and they still have 20.
- **AC-14:** Given user A's watch, when user B lists, patches or deletes, then it isn't listed, the other two answer 404, and the watch is unchanged.
- **AC-15:** Given a watch, when it is patched with `paused: true`, then `pausedAt` is set. Patched again with `paused: true`, `pausedAt` keeps its first value. Patched with `paused: false`, `pausedAt` is null and `baselinedAt` is unchanged.
- **AC-16:** Given a watch with postings and alerts, when it is deleted, then the answer is 204 and no watch, posting or alert rows remain for it.
- **AC-17:** Given a patch that contains `url`, when sent, then the answer is 400 and the watch is unchanged.
- **AC-24:** Given 120 requests to `/watches` routes from one client IP in its current one-minute window, signed in or not, when that IP sends a 121st to any of them in that window, then the answer is 429 in the error shape with code `too_many_requests` and a `retry-after` header, and neither `authenticate` nor the store is called. Another IP is still served, and so is the first IP one minute later.

### Unsubscribe

Test file: `apps/api/src/unsubscribe/routes.test.ts`

- **AC-18:** Given a valid token, when `GET /unsubscribe/<token>` is called, then the answer is 200 HTML with a form that posts to the same path, and the watch isn't paused.
- **AC-19:** Given a valid token, when it is posted with body `List-Unsubscribe=One-Click` and no cookie, then the answer is 200 and `pausedAt` is set. Posted again, the answer is 200 and `pausedAt` is unchanged.
- **AC-20:** Given a token with a changed signature, when it is fetched or posted, then the answer is 404 and no watch changes.
- **AC-21:** Given a valid token for a deleted watch, when posted, then the answer is 200: there is nothing left to stop.
- **AC-22:** Given any unsubscribe request, when it is logged, then the log contains neither the token nor an email address.

### First real alert (M1)

- **AC-23:** Manual, after the scheduling and `watch:add` work is merged, run by a human with a real Resend key and sending domain in `.env`. Run `pnpm db:migrate`, `pnpm dev`, then `pnpm watch:add <your email> <careers page>`. Within 2 minutes the watch has a `baselinedAt` and no email was sent. When the page next lists a new job, exactly 1 email arrives. Use your own address only, until AC-18 to AC-21 are live.

## Delivery

Three pull requests, each useful alone: (1) scheduling and `watch:add`, which is all M1 needs; (2) `apps/api` with unsubscribe; (3) the watch routes. They merged before specs had slices, so slices 1 to 5 below only group their criteria. Slice 6 came later, in its own pull request.

## Slices

| #   | ACs                               | What ships                                                                 | Est. core lines |
| --- | --------------------------------- | -------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5      | Walking skeleton: the scheduler queues a check for each due watch.         | 300             |
| 2   | AC-6, AC-7, AC-8, AC-9, AC-23     | Requeue after a crash, `pnpm watch:add` and the first real alert (manual). | 300             |
| 3   | AC-18, AC-19, AC-20, AC-21, AC-22 | `apps/api` with the unsubscribe routes.                                    | 400             |
| 4   | AC-10, AC-11, AC-12, AC-13        | Create and list watches, signed in only.                                   | 300             |
| 5   | AC-14, AC-15, AC-16, AC-17        | Edit, pause and delete, scoped to the user.                                | 300             |
| 6   | AC-24                             | Flood limit on the watch routes.                                           | 100             |

## Decisions

Decisions 1 to 7 were resolved with the product owner on 2026-12-13 (the drafted defaults were accepted).

1. **Every page is checked every 30 minutes.** It's one constant; v1 makes it a per-watch setting (AC-2). `unsupported-sites` adds one exception: an `unsupported` watch is checked every 24 hours.
2. **A watch's URL can't be edited.** A new URL needs a new baseline, so the user deletes the watch and adds another (AC-17).
3. **A user can have 20 watches** (AC-13).
4. **A user can watch the same URL twice**, for example with different keywords. Blocking it needs a unique index and a migration.
5. **Jobs posted while a watch was paused count as new on resume**, so matching ones arrive in one email. Alerts left unsent at the pause go out too.
6. **One scheduling job reads the database**, not one BullMQ repeatable job per watch as the plan's stack table says. Per-watch schedules would need Redis and Postgres kept in step on every create, pause and delete.
7. **`APP_URL` points at the API until the web app exists.** In the cluster, the Ingress, not `apps/web`, sends `/unsubscribe/*` to the API (`watch-dashboard`, One host for web and API).

8. **`@fastify/rate-limit` for the flood limit** (AC-24), as on the sign-in routes (`auth-magic-link` Decision 5). Sam approved it and the 120 on 2026-12-24, to fix CodeQL's "Missing rate limiting" alert. It counts in memory, so each API replica allows its own 120, and a burst across the end of a window can briefly double that. 120 is twice the sign-in limit, to leave room for the dashboard's requests.

## Open questions

None.

## Dependencies

- `watch-check` (implemented): consumes `watch-check` jobs and sets `lastCheckedAt`. It is registered in the worker since PR #42.
- `alert-email` (implemented): creates the unsubscribe links and tokens.
- `keyword-matching` (implemented): `watchKeywordsSchema`.
- `monorepo-bootstrap` (implemented): worker runtime, `user` and `watch` tables.
- `auth-magic-link` (approved): `authenticate` for the watch routes.
- `watch-dashboard` (not written): the screens that use this API.
