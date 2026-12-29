---
spec: docs/specs/launch-pages.md
---

# launch-pages: handoff

## Plan

Reviewed 2026-12-29 by the main session. The planner had no questions. No migration, new dependency, outbound request or shared schema change: `packages/shared` is only imported. The spec and this plan have their own docs PR, so they don't count towards slice 1.

Put new tests in `describe('launch-pages')`, because AC numbers clash with older specs in shared files. Existing copy uses `’`; tests normalise it with `replaceAll('’', "'")`, as `dashboard.test.tsx` does.

### Acceptance criteria → tests

| AC   | Test file                                | Tier        | What the test sets up and asserts                                                                                                                                                                                                                                                                                                |
| ---- | ---------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | `apps/web/src/app/launch-pages.test.tsx` | Unit        | Renders the `/sign-in` page. The three sentences are in order and before the email field, and "Privacy" has href `/privacy`. With a stubbed 202, submitting shows "Check your email".                                                                                                                                            |
| AC-2 | `e2e/launch-pages.e2e.ts`                | End-to-end  | 390×844 viewport, no session. Records every request whose path starts with `/watches` or `/auth`. Asserts the title, one h1, an h2 per topic in the spec's table (its exact Topic words), a `time[datetime]`, 0 recorded requests, and a `scrollWidth` of at most 390.                                                           |
| AC-3 | `apps/web/src/app/launch-pages.test.tsx` | Unit        | Asserts the required names. Then `vi.resetModules`, `vi.doMock` of `@job-alerts/shared` (partial, `SESSION_TTL_MS` = 45 days) and a dynamic import: the **Cookie** section says 45 days. Scope it to that section, because "Kept" has its own 30 days, for backups.                                                              |
| AC-4 | `apps/web/src/app/launch-pages.test.tsx` | Unit        | Renders the `/` page in `Providers` with a mocked router and `GET /watches` answering 0, then 1 watch. "Privacy" has href `/privacy` in both.                                                                                                                                                                                    |
| AC-5 | `apps/api/src/auth/store.int.test.ts`    | Integration | Users A and B, each with a watch, posting, alert, sign-in request and session. Reads B's full rows and calls `deleteUser(A)`. A has 0 rows in all six tables; B's rows are deep-equal.                                                                                                                                           |
| AC-6 | `apps/api/src/auth/routes.test.ts`       | Unit        | Two signed-in users in the in-memory store. A valid session gives 204, `Max-Age=0` and one `deleteUser` call with that user's id; the other session still works. Table for no cookie, unknown token and expired session: 401 `unauthorized`, no `set-cookie`, 0 calls. `deleteUser` rejecting: 500, no `set-cookie`.             |
| AC-7 | `apps/web/src/app/launch-pages.test.tsx` | Unit        | Renders `/` in `Providers`. Pressing "Delete account" sends 0 `DELETE`s, shows the exact question and focuses "Cancel". Cancelling sends 0 and refocuses "Delete account". Two synchronous confirm clicks send 1 `DELETE /auth/account`. For a 500 and a rejected fetch: the exact alert text, no navigation, and a retry works. |
| AC-8 | `e2e/launch-pages.e2e.ts`                | End-to-end  | Follows `sign-in.e2e.ts` AC-7: 1 watch, `DELETE` mocked as 204, confirm, URL is `/sign-in`. Then holds `/watches` open and goes back: loading text, watch URL absent, same document.                                                                                                                                             |
| AC-9 | None: manual, after deploying            | Manual      | Row in `docs/setup.md`, Pending live procedures.                                                                                                                                                                                                                                                                                 |

### Invariants

| Invariant                                   | Domain module                                                        | Slices |
| ------------------------------------------- | -------------------------------------------------------------------- | ------ |
| Session length                              | `SESSION_TTL_MS` in `packages/shared/src/auth.ts` (not changed)      | 1      |
| Deleting a user removes everything they own | Foreign-key cascades in `packages/db/src/schema.ts` (not changed)    | 2      |
| Who a session belongs to                    | `createAuthenticate` in `apps/api/src/auth/authenticate.ts` (reused) | 2      |

### Slice 1 (AC-1 to AC-4, about 280 core lines)

Size signs: none. Files, in order:

1. `apps/web/src/app/launch-pages.test.tsx`, `e2e/launch-pages.e2e.ts` (red).
2. `apps/web/src/app/privacy/page.tsx` (new): a static Server Component with `metadata`, an h1, six h2 sections with the spec's wording, `SESSION_TTL_MS / 86_400_000` for the cookie days, the issues link with its "public, leave personal details out" note, and a `<time dateTime>` for the date last changed.
3. `apps/web/src/app/sign-in/page.tsx`: the three sentences between the h1 and `SignInForm`, and "Privacy" below it. `apps/web/src/app/page.tsx`: a `<footer>` with "Privacy". Use `next/link`. `SignInForm` doesn't change.
4. Docs: `apps/web/AGENTS.md` (Map, with the rule that a change to what is stored updates the privacy page in the same PR), the plan's Mobile and polish row, a row in `docs/setup.md` for Sam to delete hand-made backups within 30 days, the index in `docs/specs/README.md`, this file.

### Slice 2 (AC-5 to AC-9, about 420 core lines)

Size signs: Wide context (6 source files): stays. It is one action's path from button to database, and an API-only slice would ship nothing a user can see. Slightly over target, mostly tests: say so under the PR's Risks. Files, in order:

1. `store.int.test.ts` and `routes.test.ts` in `apps/api/src/auth/` (red). Add `deleteUser` to the in-memory store there, let its `link` and `session` helpers take an email, and add `deleteUser` to the typed fake in `apps/api/src/app.test.ts`.
2. `launch-pages.test.tsx` (AC-7) and `launch-pages.e2e.ts` (AC-8) (red).
3. `apps/api/src/auth/auth.ts`, `store.ts`: `deleteUser(userId): Promise<void>` deletes the `user` row, and rethrows without the cause, like its neighbours.
4. `apps/api/src/auth/routes.ts`: `DELETE /auth/account` in the sign-out scope (JSON only, body unread). It uses `createAuthenticate({ store, clock })`, answers 401 with `errorBody('unauthorized', …)` on null, otherwise awaits `deleteUser`, then answers 204 with `clearedSessionCookie`. Set the cookie only after the delete succeeds.
5. `apps/web/src/api-client.ts`: `deleteAccount`. `apps/web/src/dashboard/delete-account.tsx` (new): model the confirmation on `WatchItem`'s delete panel and the exit on `SignOutButton`. Guard with a ref, not `isPending`, which lags a render, and release it only on failure. Show no error on a 401: `providers.tsx` handles it. Add it to the footer in `apps/web/src/app/page.tsx`.
6. Docs: Map entries in `apps/api/AGENTS.md` and `apps/web/AGENTS.md`, a pending row for AC-9 in `docs/setup.md`, the index ("AC-9 pending after deploy"), this file. The spec stays `approved` until AC-9 is recorded.

### Risks

- **Deploy order:** merging slice 1 can ask Sam for a deploy whose privacy page names a button that doesn't exist yet. Sam leaves it waiting and approves the one after slice 2. Say so in slice 1's PR.
- **Backup claim:** no code enforces "up to 30 days". It holds only if Sam deletes hand-made backups in time, hence the `docs/setup.md` row.
- **Security review:** both slices touch paths in `.github/security-paths.txt`, so both need /security-review before the push.
- **Confirm button:** the spec doesn't name it. Use "Yes, delete account", so it differs from "Delete account", which stays visible.
- The introduction stays above "Check your email", because it lives in the page and not in the form.

## Slices

| #   | State     | Branch                              | PR   |
| --- | --------- | ----------------------------------- | ---- |
| 1   | merged    | claude/launch-pages-179858083114500 | #241 |
| 2   | in review | claude/project-thread-xrbayj        |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: None. Every slice is built. What is left is AC-9, which Sam runs after deploying: record its result in the spec, `docs/setup.md` and the index, and set the spec to `implemented`.

Now: branch claude/project-thread-xrbayj, uncommitted none, last `pnpm check` passed, next action: merge slice 2's pull request, then approve the deploy that contains it.

Read: the spec, and `docs/setup.md`, Pending live procedures.

Lessons:

- In the cloud, `node` is version 22. Install Node 26 from nodejs.org and put it first on `PATH`.
- Playwright in the cloud: the repository's version wants another browser build. Use a temporary config outside the repository that spreads `playwright.config.ts` and sets `launchOptions.executablePath` to `/opt/pw-browsers/chromium`.
- `pnpm test:int` in the cloud, without Docker: start the installed Postgres 16 and Redis, and create a `uuidv7()` function in `template1`, which Postgres 18 has built in. CI still runs the real version.
- The privacy page already names "Delete account", so no deploy may be approved that contains slice 1 without slice 2.
