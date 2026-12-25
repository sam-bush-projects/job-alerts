---
status: implemented # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [api, worker, shared, db]
---

# Email magic-link sign-in

## Problem

The watch routes in `watch-management` need to know who is calling, and nothing signs a user in yet. The plan's MVP row "Email magic-link sign-in: no passwords to store or reset" covers it, and the MVP gate names "Magic-link sign-in" first. This spec provides the `authenticate(request)` that `watch-management` injects into its watch routes.

## Scope

**In:**

- **Request a link (`apps/api`):** `POST /auth/sign-in` with an email address. A new address creates its user (signing in is signing up).
- **Send the link (`apps/worker`):** a `send-sign-in-link` job makes the one-time token and emails the link through Resend.
- **Use the link (`apps/api`):** `GET /auth/verify/:token` shows a page with one button and changes nothing. `POST /auth/verify/:token` uses the token, starts a session and sets the session cookie.
- **Sessions (`apps/api`):** `authenticate(request)` returns the signed-in user's id or `null`. `POST /auth/sign-out` ends the session.
- **Wiring:** `main.ts` registers the `watch-management` watch routes with this `authenticate`.
- Tables `sign_in_token` (`id`, `userId`, `tokenHash` (nullable until the worker sets it), `requestIp`, `createdAt`, `expiresAt`, `usedAt`) and `session` in `packages/db`, through a new migration. Zod schemas and the queue payload in `packages/shared`.

**Out (and where it goes instead):**

- The sign-in screen, the "check your email" screen and the signed-in layout: `watch-dashboard`.
- Watch create, list, edit, pause and delete: `watch-management` (its AC-10 to AC-17 use this spec's `authenticate`).
- Passwords, OAuth and passkeys: not planned (plan: "No passwords to store or reset").
- Changing a user's email address, and deleting an account: not planned for MVP.
- Listing or ending other sessions ("sign out everywhere"): v1.
- An invite list or allowlist for who may sign up: not planned for MVP (decided 2026-12-17).
- CAPTCHA and IP reputation: not planned. The rate limits in AC-4 are the MVP defence.

## Behaviour

### Request a link

`POST /auth/sign-in` with JSON `{ email }`, validated by `signInRequestSchema` in `packages/shared` (trimmed, at most 254 characters, a valid address). The answer is `202 { ok: true }` whether or not the address is new, and whether or not a rate limit held the email back, so the endpoint never tells a caller which addresses have accounts.

- The user is found by `lower(email)` (the existing unique index) or created.
- The API inserts a `sign_in_token` row with no hash yet, then queues one `send-sign-in-link` job with `{ signInTokenId }`. The raw token never passes through the API or Redis.
- **Limits:** at most 5 links per email address and 20 per client IP (per /56 for IPv6, Decision 6) in any rolling hour, counted from `sign_in_token` rows by `userId` and by `requestIp`. `requestIp` is the client IP Fastify reports; for IPv6 the row stores only its /56 network, such as `2001:db8:5:100::`. Over a limit, the API answers the same 202 and queues nothing.
- **Flood limit:** at most 60 requests per client IP (per /64 for IPv6) in a fixed one-minute window across all `/auth/*` routes, counted in each API process's memory. The window starts at the IP's first request. Over it, the answer is 429 and nothing reads the database. It only stops floods: the hourly limits above decide who gets an email.

### Send the link (worker)

The `send-sign-in-link` processor loads the row, makes a token of 32 random bytes (base64url, 43 characters), stores only its SHA-256 hash in `tokenHash`, and sends one email to the user's address with the link `<APP_URL>/auth/verify/<token>`. It uses `createAlertEmailSender`'s Resend call with idempotency key `sign-in/<signInTokenId>/<attempt>` (BullMQ's attempt number), and no `List-Unsubscribe` headers. Temporary failures retry like `send-alerts` (3 attempts). A retry makes a new token, overwrites the hash and uses a new key, because its body differs and Resend refuses a reused key with a different body. If an earlier attempt reached Resend but timed out, the user gets two emails and only the newest link works. A row that is already used or expired is skipped.

The email is plain text and HTML: one sentence, the link, "It expires in 15 minutes and works once", and "If you didn't ask for this, ignore this email."

### Use the link

- `GET /auth/verify/:token` answers 200 HTML with one "Sign in" button in a form that posts to the same path. It changes nothing, because mail scanners open links (the same reason as `watch-management`'s unsubscribe page).
- `POST /auth/verify/:token` hashes the token and finds its row. It uses a row that has a matching hash, no `usedAt`, and an `expiresAt` in the future: it sets `usedAt`, creates a session, sets the cookie and answers `303` to `<APP_URL>/`. Setting `usedAt` and creating the session happen in one transaction, and the update has `usedAt IS NULL` in its `WHERE`, so two parallel posts make one session.
- An unknown token answers 404. A used or expired token answers 410, on `GET` as well as `POST`, so the page shows no button that can't work. All are HTML pages with a link back to sign in, and neither sets a cookie.
- A link expires 15 minutes after the row is created.

### Sessions

- A session is a `session` row: `id`, `userId` (cascade on user delete), `tokenHash` (SHA-256 of the cookie value, unique), `createdAt`, `expiresAt` (30 days after creation, no sliding renewal).
- The cookie is `ja_session=<32 random bytes, base64url>`; `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`, plus `Secure` when `APP_URL` is https.
- `authenticate(request)` reads the cookie, hashes it and returns the `userId` of an unexpired session, else `null`. It never throws for a bad cookie.
- `POST /auth/sign-out` deletes the session (if any), clears the cookie and answers 204, signed in or not.
- **Cross-site requests:** `SameSite=Lax` keeps the cookie off cross-site `POST`, `PATCH` and `DELETE` requests, and the watch routes accept only `application/json` bodies, which a cross-site form can't send. No CSRF token is added (Decision 3).

### Logs and env

- Logs never contain a sign-in token, a cookie value or an email address (the unsubscribe routes' rule). Request logs keep using the route pattern.
- API env adds `APP_URL` (to build the redirect and decide `Secure`) and `REDIS_URL` (to queue `send-sign-in-link`, Decision 2). The worker needs nothing new.

## Acceptance criteria

Test file: `apps/api/src/auth/routes.test.ts` (Fastify `inject`, injected store and queue), unless a criterion names another.

### Request a link

- **AC-1:** Given an email with no user, when `POST /auth/sign-in` is called with it, then the answer is 202 `{ ok: true }`, 1 user exists with that email, 1 `sign_in_token` row exists with a null `tokenHash`, and exactly 1 `send-sign-in-link` job is queued with that row's id. (Test file: `apps/api/src/auth/store.int.test.ts` for the rows, `routes.test.ts` for the job.)
- **AC-2:** Given a user `a@example.com`, when `POST /auth/sign-in` is called with `A@Example.com `, then the answer is 202, there is still 1 user, and 1 job is queued for that user's new row.
- **AC-3:** Given a body with a missing email, an invalid address or one over 254 characters, when posted, then the answer is 400 in the `{ error: { code, message } }` shape, and 0 rows and 0 jobs are created.
- **AC-4:** Given 5 links requested for one address in the last hour, when a 6th is requested, then the answer is the same 202 body and 0 jobs are queued. Given 20 links requested from one IP in the last hour for different addresses, the 21st gets the same 202 and 0 jobs. A request 61 minutes after the first of the 5 queues 1 job.

### Send the link

Test file: `apps/worker/src/jobs/send-sign-in-link.test.ts` (mocked Resend `fetch`, fixed random bytes)

- **AC-5:** Given a new `sign_in_token` row, when the job runs, then 1 email is sent to the user's address whose text and HTML contain `<APP_URL>/auth/verify/<token>`, the token is 43 base64url characters, the row's `tokenHash` is the SHA-256 of the token, and the request has idempotency key `sign-in/<rowId>/1` and no `List-Unsubscribe` header.
- **AC-6:** Given a row that is used or expired, when the job runs, then 0 emails are sent and the job completes.
- **AC-7:** Given Resend answers 503, when the job runs, then it throws (so BullMQ retries). Given Resend answers 422, then it completes without retrying and logs a warning without the address.

### Use the link

- **AC-8:** Given a valid token, when `GET /auth/verify/<token>` is called, then the answer is 200 HTML with a form that posts to the same path, no `set-cookie` header is sent, and the row's `usedAt` is still null.
- **AC-9:** Given a valid token, when it is posted, then the answer is 303 to `<APP_URL>/`, `set-cookie` holds `ja_session` with `HttpOnly`, `SameSite=Lax`, `Path=/` and `Max-Age=2592000`, the row's `usedAt` is set, and 1 session exists for the user.
- **AC-10:** Given a token that was already posted, when it is posted again, then the answer is 410, no cookie is set and there is still 1 session. Given two posts of one valid token at the same time, exactly 1 session is created. (Test file: `apps/api/src/auth/store.int.test.ts` for the parallel case.)
- **AC-11:** Given a token whose row was created 15 minutes and 1 second ago, when it is posted, then the answer is 410 and 0 sessions exist. Created 14 minutes 59 seconds ago, it signs in.
- **AC-12:** Given a token that matches no row, when it is fetched or posted, then the answer is 404 and no cookie is set.

### Sessions

- **AC-13:** Given a valid session cookie, when `authenticate` runs, then it returns the session's user id. Given no cookie, an unknown cookie value, a malformed value or a session past `expiresAt`, it returns `null` and doesn't throw. (Test file: `apps/api/src/auth/authenticate.int.test.ts`.)
- **AC-14:** Given a signed-in user, when `POST /auth/sign-out` is called, then the answer is 204, the session row is gone, `set-cookie` clears `ja_session` (`Max-Age=0`), and `authenticate` with the old cookie returns `null`. Called without a cookie, the answer is still 204.
- **AC-15:** Given `APP_URL` is `https://…`, when a session cookie is set, then it has `Secure`. Given `http://localhost:3001`, it doesn't.
- **AC-16:** Given the API built by `main.ts`'s `buildApp` wiring, when `GET /watches` is called with a valid session cookie, then the answer is 200, and without one it is 401. (Test file: `apps/api/src/app.test.ts`.)

### Logs

- **AC-17:** Given the requests in AC-1 to AC-14 run with a trace-level logger, when the log output is read, then it contains no sign-in token, no session cookie value, no email address and no client IP. (Test file: `apps/api/src/auth/routes.test.ts`; the worker side in `send-sign-in-link.test.ts`.)

### End to end

- **AC-18:** Manual, by a human with a real Resend key in `.env`. Run `pnpm db:migrate`, `pnpm dev` and `pnpm dev:api`, then `curl -i -X POST localhost:3001/auth/sign-in -H 'content-type: application/json' -d '{"email":"<your address>"}'`. Within 1 minute one email arrives. Open its link, press Sign in: the browser lands on `<APP_URL>/` with a `ja_session` cookie. Opening the same link again shows the "already used" page.

### Added in review

- **AC-19:** Given the first attempt times out after Resend may have accepted it, when the job's second attempt runs, then it sends with idempotency key `sign-in/<rowId>/2`, the row's `tokenHash` matches the second email's token, and the SHA-256 of the first email's token no longer matches it. (Test file: `apps/worker/src/jobs/send-sign-in-link.test.ts`.)
- **AC-20:** Given a token that was already used or whose row is older than 15 minutes, when `GET /auth/verify/<token>` is called, then the answer is 410 HTML with no form and no cookie.
- **AC-21:** Given 60 requests to `/auth/*` routes from one client IP in its current one-minute window, when that IP sends a 61st to any of them in that window, then the answer is 429 in the `{ error: { code, message } }` shape with code `too_many_requests` and a `retry-after` header, and the store and the queue aren't called. Another IP is still served, and so is the first IP one minute later.
- **AC-22:** Given 20 links requested in the last hour from 20 different IPv6 addresses in one /56 (`2001:db8:5:100::1`, `2001:db8:5:101::1` and so on), each for a different email address, when a 21st is requested from another address in that /56, then the answer is the same 202 body, 0 jobs are queued and all 20 rows have `requestIp` `2001:db8:5:100::`. A request from the next /56 (`2001:db8:5:200::1`) queues 1 job. An IPv4 client counts as one address in both forms (`203.0.113.7` and `::ffff:203.0.113.7`).

## Slices

| #   | ACs                             | What ships                                                                                                                                         | Est. core lines |
| --- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-3, AC-5                | Walking skeleton: both tables and the migration, `POST /auth/sign-in`, the `send-sign-in-link` job and its email. Not registered in `main.ts` yet. | 400             |
| 2   | AC-2, AC-4, AC-6, AC-7, AC-19   | Request limits and sending failures: same-address lookup, hourly limits, skipped rows, retries with a new token.                                   | 340             |
| 3   | AC-8, AC-9, AC-10, AC-11, AC-12 | Use the link: the confirm page, the one-time post that starts a session, used, expired and unknown links.                                          | 390             |
| 4   | AC-13, AC-14, AC-15, AC-20      | Sessions: `authenticate`, sign-out, the `Secure` cookie, and no button on a link that can't work.                                                  | 300             |
| 5   | AC-16, AC-17, AC-18             | Switch on: `main.ts` registers the sign-in and watch routes, the API env and queue, the log check, and the manual end-to-end run.                  | 250             |
| 6   | AC-21                           | Flood limit on the sign-in routes. Ships in slice 3's PR, because CodeQL blocks that PR without it.                                                | 80              |
| 7   | AC-22                           | The hourly sign-in limit counts an IPv6 network, not each address.                                                                                 | 40              |

## Decisions

Resolved with the product owner on 2026-12-17 (the drafted defaults were accepted).

1. **No auth library.** The plan suggests Better Auth or Auth.js. Both send the email from the process that serves HTTP and own their own tables and routes; here only the worker sends email (`AGENTS.md`), and the API is Fastify, not Next.js. Two tables, two hashes and a cookie are a smaller surface than adapting a library.
2. **The API queues one job type.** `send-sign-in-link` is the API's only Redis use. `watch-management` keeps scheduling in the database so pausing needs no Redis cleanup; a sign-in email has to go out within seconds, which a one-minute database poll can't do.
3. **No CSRF token.** `SameSite=Lax` plus JSON-only bodies blocks cross-site writes in current browsers. The verify form's POST needs no cookie, so Lax doesn't affect it.
4. **Tokens are stored hashed.** A database leak doesn't give working links or sessions. The worker makes the link token, so the raw value only exists in the worker's memory and the email.
5. **`@fastify/rate-limit` for the flood limit** (AC-21). Sam chose it on 2026-12-23 over dismissing CodeQL's "Missing rate limiting" alert. It counts in memory, so each API replica allows its own 60, and a burst across the end of a window can briefly double that. That is enough to stop a flood and needs no Redis.
6. **The hourly limit counts IPv6 by /56** (AC-22). An IPv6 user holds a whole range, so counting exact addresses let one person ask for any number of links (confirmed 2026-12-25: 40 requests from 40 addresses in one /64 queued 40 emails). Home connections often get a /56, so a /64 would still leave them 256 separate limits. The cost: phones on one mobile network that fall in the same /56 share 20 links an hour. Someone who holds a /48 still gets 256 limits, and the limit of 5 links per email address holds for them too. The API groups addresses with `normalizeIP` from `@fastify/rate-limit`, so there is no new dependency and no migration. The flood limit (AC-21) stays at /64.

## Open questions

None open. Sam approved AC-22 and the /56 on 2026-12-25. The numbers in AC-21 (60 requests a minute) were drafted on 2026-12-23 and are Sam's to approve with slice 3's PR. The rest was resolved on 2026-12-17 with the drafted defaults: no auth library, the API queues `send-sign-in-link`, a 15-minute single-use link and a 30-day session, open sign-up with the AC-4 rate limits, and old rows kept until v1.

## Dependencies

- `watch-management` (approved): injects `authenticate` into its watch routes; this spec wires them into `main.ts` (AC-16). **Build order:** implement this spec after `watch-management` AC-10 to AC-17 (the watch routes) are merged, so AC-16 has `GET /watches` to call.
- `alert-email` (implemented): the Resend sender and its failure rules.
- `monorepo-bootstrap` (implemented): the `user` table and its `lower(email)` index.
- `watch-dashboard` (not written): the sign-in screens that call these routes.

## Live procedure results

- AC-18, done 2026-12-25 by Sam, on the deployed app at `https://jobs.samuelbush.me` with a real Resend key instead of `pnpm dev`:
  - `POST /auth/sign-in` → the email arrived within about a minute (Sam's recollection, not timed).
  - Browser: opened the link and pressed Sign in → landed on `<APP_URL>/`, which answers "not found" until the dashboard is deployed. `GET /watches` in the same browser then answered with a list, not a 401, which needs the `ja_session` cookie.
  - Opened the same link again → the "already used" page.
  - curl, with another link: `POST /auth/verify/<token>` → 303, and its cookie created a watch through `POST /watches`.
