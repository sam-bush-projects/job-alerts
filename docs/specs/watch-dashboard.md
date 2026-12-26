---
status: implemented # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [web, api, shared, harness]
---

# Watch dashboard

## Problem

Users can only manage watches with `curl` or `pnpm watch:add`, and nobody can see whether a watch still works. The plan's MVP row "Watch dashboard: last checked, last change, status" exists because it "lets users trust the system". This spec also adds the screens that `auth-magic-link` and `watch-management` left to it: signing in, and adding, editing, pausing and deleting a watch.

## Scope

**In:**

- **`apps/web`:** a Next.js app with two pages, `/sign-in` and `/` (the dashboard).
- **Watch health in the API:** every watch the API returns gains a `health` object.
- **`watchState` in `packages/shared`:** the one rule that turns a watch into the state a user sees.
- **Running it locally:** `pnpm dev` starts the worker, the API (port 3001) and web (port 3000), and web forwards API paths to the API.
- **Running it in the cluster:** a `web` image, Deployment and Service, and Ingress paths that put web and API on one host.

**Out (and where it goes instead):**

- Creating sessions, sending links and the page a link opens: `auth-magic-link`. That page stays on the API.
- The rules for creating and changing a watch (limits, validation, ownership): `watch-management`. The screens only show its answers.
- The jobs found or alerts sent for a watch: not planned for MVP (question 5).
- The exact reason a check failed: v1, with the plan's "Page-health alerts when a watch breaks" (question 3).
- Per-watch check frequency, digest, and location filters: v1.
- PWA install, web push, onboarding and the full accessibility audit: the Mobile and polish phase.

## Behaviour

### One host for web and API

The browser calls the API on the same host as the page, with relative URLs, so the `SameSite=Lax` session cookie works and no CORS is needed.

- In the cluster, the Ingress sends `/auth`, `/watches`, `/unsubscribe` and `/healthz` to the API and everything else to web. Web pages must not use those prefixes.
- Under `pnpm dev`, web listens on port 3000 and a Next.js rewrite forwards the same prefixes to `http://localhost:3001`. Rewrites are fixed at build time, so the production build has none. For local sign-in, `APP_URL` is `http://localhost:3000`.
- This replaces `watch-management` Decision 7 for the cluster: the Ingress, not `apps/web`, sends `/unsubscribe/*` to the API. Slice 6 updates that decision there.
- The Ingress talks to the API directly, so the API still sees each visitor's IP. Its sign-in limits (`auth-magic-link` AC-4 and AC-21) count by IP, and a proxy in between would put every visitor in one bucket.

Web holds no secrets and never reads the session cookie. Its pages are the same for everyone, and the browser loads the user's data from the API.

### Watch health

`watchSchema` gains `health`, so `GET`, `POST` and `PATCH /watches` all return it. This extends the response shape in `watch-management`, and slice 1 updates that line there.

```ts
health: {
  status: 'ok' | 'failing' | 'empty' | 'unsupported',
  consecutiveFailures: number,
  lastCheckedAt: string | null,   // last attempt
  lastSucceededAt: string | null, // last attempt that worked
  lastChangedAt: string | null,   // new postings last found
  lastPostingCount: number | null,
}
```

`lastError` isn't returned: it is written for developers and can hold internal details.

`watchState(watch, now)` returns the first row that matches:

| State         | When                                                                                                       | Label             | Help text                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------- |
| `paused`      | `paused` is true                                                                                           | Paused            | You won't get alerts until you resume it.                                              |
| `overdue`     | `lastCheckedAt`, or `createdAt` if never checked, is more than 90 minutes old (`unsupported`: 25 h 30 min) | Checks delayed    | This page hasn't been checked on time. The next check should run soon.                 |
| `waiting`     | `lastCheckedAt` is null                                                                                    | First check due   | The first check runs within a few minutes. Jobs already listed won't trigger an alert. |
| `unsupported` | `status` is `unsupported` (`unsupported-sites`)                                                            | Not supported yet | We don't support this site yet. We'll try again once a day.                            |
| `failing`     | `status` is `failing`                                                                                      | Not working       | We can't read jobs from this page. Check that the link opens a list of jobs.           |
| `retrying`    | `consecutiveFailures` is 1 or more                                                                         | Retrying          | The last check failed. We'll try again at the next check.                              |
| `empty`       | `status` is `empty`                                                                                        | No jobs found     | This page used to list jobs and now shows none. It may have changed.                   |
| `ok`          | otherwise                                                                                                  | Working           | none                                                                                   |

90 minutes is three missed checks. An `unsupported` watch is checked once a day (`unsupported-sites`), so it is delayed only after 24 hours plus those 90 minutes. A watch resumed after a long pause shows "Checks delayed" until its next check, about a minute later.

### Sign-in page

`/sign-in` has one email field. Submitting posts to `/auth/sign-in`. A 202 replaces the form with "Check your email", which says that the link works once and expires in 15 minutes, and has a "Use another address" button. The page never says whether an address has an account.

### Dashboard

- `/` loads `GET /watches`. A 401 from any request, including a reload or a change, opens `/sign-in`.
- Each watch shows its URL as a link, its keywords, its state's label and help text, "Last checked", "Last new job" (`lastChangedAt`) and the job count from the last good read (`lastPostingCount`). `watch-check` keeps that count when a page turns empty or fails, so only `ok` shows "14 jobs"; every other state shows "14 jobs when last read". Times are relative ("12 minutes ago"), with the full local time in the `<time>` element's `title`. A null time shows "Never" and a null job count shows "Unknown", whatever the state. One job is "1 job".
- State is shown in words, never by colour alone.
- The list reloads every 60 seconds while the tab is visible, and when it becomes visible again.
- **Add:** a form with the URL, include keywords and exclude keywords, validated with `newWatchSchema` before sending. Keywords are typed comma-separated, and blank entries are dropped. An empty include list matches every job, and the form says so. A link to a single job on a hiring platform is refused with its own message under the URL (`platform-feeds`).
- A watch whose link is a filtered job list says under the link that it watches the company's whole job list (`platform-feeds`).
- **Edit:** changes keywords only, validated with `watchPatchSchema` before sending. The form says that a new URL needs a new watch.
- **Pause and resume:** one button, no confirmation.
- **Delete:** asks for confirmation in the page, because it also deletes the watch's history.
- **Sign out:** posts to `/auth/sign-out`, drops all loaded data and opens `/sign-in`.
- A reload never replaces a newer accepted change, and never resets a form that is open.
- A change shows only after the API accepts it. If a request fails, the page says so next to the control and keeps what the user typed.

## Acceptance criteria

Test files: `apps/web/src/dashboard/dashboard.test.tsx` (component tests in jsdom with a mocked `fetch` and a fixed clock), unless a criterion names another. End-to-end tests run in desktop and mobile Chromium with the API mocked.

### See your watches

- **AC-1:** Given a watch row with every health column set, when its owner calls `GET /watches` or `PATCH /watches/:id`, then the watch in the answer has a `health` object with exactly the six fields above, dates as ISO strings, and the body doesn't contain the row's `lastError`. Given a new watch, `health` in the `POST /watches` answer is `{ status: 'ok', consecutiveFailures: 0 }` with the other four fields null. (Test file: `apps/api/src/watches/store.int.test.ts`.)
- **AC-2:** Given the API returns 2 watches, when `/` opens, then the page lists 2 items, newest first, each with its URL as a link that has `rel="noopener noreferrer"`, and its include and exclude keywords.
- **AC-3:** Given the API returns no watches, when `/` opens, then the page shows "You have no watches yet" and 0 list items. Given the API answers 500 or can't be reached, then the page shows "We couldn't load your watches" and a "Try again" button that sends exactly 1 more `GET /watches`, and doesn't show the empty message.

### Sign in and out

Test file: `apps/web/src/sign-in/sign-in.test.tsx`, except AC-6 and AC-7

- **AC-4:** Given `/sign-in`, when a valid email is submitted, then exactly 1 `POST /auth/sign-in` is sent with `{ email }`, and on 202 the form is replaced by "Check your email". Given an invalid email, then 0 requests are sent and the field shows an error linked to it with `aria-describedby`.
- **AC-5:** Given the API answers 429, when the form is submitted, then the page says to wait a minute and try again. Given a 500 or a network failure, it says that the link couldn't be sent. Both keep the typed address.
- **AC-6:** Given `GET /watches` answers 401, when `/` opens, then the browser goes to `/sign-in` and no watch content is shown. (Test file: `e2e/sign-in.e2e.ts`.)
- **AC-7:** Given a signed-in user with 1 watch, when they press "Sign out" and the API answers 204, then the browser goes to `/sign-in`. When `/` is then opened with the API still answering slowly, the earlier watch isn't shown. Given the API answers 500 to the sign-out, then the user stays on `/` and sees that signing out failed. (Test file: `e2e/sign-in.e2e.ts`.)

### Trust the status

- **AC-8:** Given each row of the state table, when `watchState` runs, then it returns that row's state. A watch that matches several rows gets the first. Checked exactly 90 minutes ago it isn't `overdue`; 1 second longer, it is (an `unsupported` watch: 25 hours 30 minutes, see `unsupported-sites`). Paused for a week, it is `paused`. (Test file: `packages/shared/src/watch-state.test.ts`.)
- **AC-9:** Given one watch in each of the 8 states, when `/` opens, then each shows its label and help text from the table.
- **AC-10:** Given a watch last checked 12 minutes ago, with new postings last found 3 days ago and 14 postings, when `/` opens, then it shows "12 minutes ago", "3 days ago" and "14 jobs". Given a watch never checked, it shows "Never" twice and "Unknown". Given an `empty` watch whose `lastPostingCount` is 14, it shows "14 jobs when last read".
- **AC-11:** Given an open dashboard, when 60 seconds pass, then exactly 1 more `GET /watches` is sent and new values replace the old ones. While the tab is hidden, 0 are sent, and when it becomes visible again, 1 is sent at once. If a reload fails, the last list stays, with a notice that it may be out of date.

### Add a watch

- **AC-12:** Given the add form, when a valid URL, include `engineer, designer` and exclude `intern` are submitted, then exactly 1 `POST /watches` is sent with `{ url, include: ['engineer', 'designer'], exclude: ['intern'] }`. On 201 the new watch is first in the list with the label "First check due", and the form is empty. Submitted with both keyword fields empty, the body has `include: []` and `exclude: []`. `engineer, ,` is sent as `['engineer']`. Given a `GET /watches` that started before the 201 and answers after it without the new watch, the new watch stays listed.
- **AC-13:** Given a URL that isn't http(s), or more than 20 keywords in a list, when submitted, then 0 requests are sent, the bad field shows an error linked with `aria-describedby`, and focus moves to it.
- **AC-14:** Given the API answers 409 `watch_limit_reached`, when the form is submitted, then the page says that the limit is 20 watches. Given a 500, it says that the watch wasn't added. Both keep what was typed.
- **AC-15:** Given a signed-in user at a 390-pixel-wide screen, when they add a watch using only the keyboard, then it appears in the list and the page doesn't scroll sideways. (Test file: `e2e/watches.e2e.ts`.)

### Change a watch

- **AC-16:** Given a watch, when its keywords are edited and saved, then exactly 1 `PATCH /watches/:id` is sent with `{ include, exclude }` and no `url`, and the list shows the keywords from the answer. Cancelling sends 0 requests and restores the old keywords. With more than 20 keywords in a list, saving sends 0 requests and shows an error on that field, as in AC-13. A `GET /watches` that started before the save and answers after it doesn't bring the old keywords back. A reload while the form is open leaves the typed keywords alone.
- **AC-17:** Given a working watch, when "Pause" is pressed, then exactly 1 `PATCH` is sent with `{ paused: true }`, and after a 200 the label is "Paused" and the button says "Resume". Given a `GET /watches` that started before the pause and answers after it, the label stays "Paused". Pressing "Resume" sends `{ paused: false }`. While a request is open, the button is disabled.
- **AC-18:** Given a watch, when "Delete" is pressed, then 0 requests are sent and a confirmation names its URL, with focus inside it. Cancelling sends 0 requests and returns focus to "Delete". Confirming sends exactly 1 `DELETE /watches/:id`, and after a 204 the watch is gone from the list, and a `GET /watches` that started before the delete and answers after it doesn't bring it back.
- **AC-19:** Given the API answers 404 to an edit, pause or delete, because the watch was deleted in another tab, then the list reloads and the page says that the watch no longer exists. Given a 500, the watch is unchanged in the list and the page says that the change wasn't saved.

### Run it in the cluster

Test file: `packages/harness/src/deploy.test.ts`, except AC-23

- **AC-20:** Given the root `Dockerfile` and `images.yml`, when they are parsed, then there is a `web` stage that runs as a non-root uid and copies no `.env` file, and the workflow builds `web` on pull requests and pushes `ghcr.io/sam-bush-projects/job-alerts-web` only from `main`, tagged like the other two images.
- **AC-21:** Given `deploy/k8s/web.yaml`, when it is parsed, then it holds a Deployment with 2 replicas, the same anti-affinity as the API, readiness and liveness probes on `GET /sign-in`, resource requests and limits, an image from `ghcr.io/sam-bush-projects/job-alerts-web`, and **no** reference to the `job-alerts` Secret, plus a Service, and `kustomization.yaml` lists the file. `deploy/k8s/pdb.yaml` gains a PodDisruptionBudget for web with `minAvailable: 1`.
- **AC-22:** Given the Ingress, when it is parsed, then `/auth`, `/watches`, `/unsubscribe` and `/healthz` go to the API Service, `/` goes to the web Service, both on the same host.
- **AC-23:** Manual, by a human after deploying (`deploy/k8s/deploy.sh`). Open `https://<ingress host>/` in a private window: it lands on `/sign-in`. Sign in through the emailed link: it lands on `/`. Add a watch: within 2 minutes its label is no longer "First check due". Run `curl https://<ingress host>/healthz`: it still answers `{"status":"ok"}`. Open the unsubscribe link of an old alert email: the API's page still appears.

### Added in review

- **AC-24:** Given an open dashboard whose session has expired, when the 60-second reload answers 401, then the browser goes to `/sign-in` and the list isn't shown.
- **AC-25:** Given an open dashboard whose session has expired, when an edit, pause or delete answers 401, then the browser goes to `/sign-in`.
- **AC-26:** Given an open dashboard whose session has expired, when the add form answers 401, then the browser goes to `/sign-in`.
- **AC-27:** Given the development config, when the Next.js rewrites are read, then `/auth`, `/watches`, `/unsubscribe` and `/healthz`, and every path below them, go to `http://localhost:3001`. Given the production config, there are 0 rewrites. `.env.example` sets `APP_URL` to `http://localhost:3000`, and the root `dev` script starts `@job-alerts/worker`, `@job-alerts/api` and `@job-alerts/web`. (Test file: `apps/web/src/config.test.ts`.)

## Slices

| #   | ACs                               | What ships                                                                                                                                                                     | Est. core lines |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-27           | Walking skeleton: health in the watch response, and `apps/web` with a dashboard that lists watches from the API, also under `pnpm dev`. The app's setup is most of this slice. | 400             |
| 2   | AC-4, AC-5, AC-6, AC-7            | Sign in and out: the sign-in page, the redirect on 401 and the sign-out button.                                                                                                | 300             |
| 3   | AC-8, AC-9, AC-10, AC-11, AC-24   | Trust the status: `watchState`, labels, times and the 60-second reload.                                                                                                        | 280             |
| 4   | AC-12, AC-13, AC-14, AC-15, AC-26 | Add a watch.                                                                                                                                                                   | 300             |
| 5   | AC-16, AC-17, AC-18, AC-19, AC-25 | Change a watch: edit keywords, pause, resume and delete. One slice, because all three are buttons on the same row with the same failure handling (AC-19).                      | 380             |
| 6   | AC-20, AC-21, AC-22, AC-23        | Run it in the cluster: the web image, its manifests and the Ingress paths.                                                                                                     | 260             |

Size signs: slices 2 and 3 each join two things (signing in and out, status and reload) that are too small to ship alone. Slice 1 changes more than 4 source files because it creates the app. It is still one behaviour's path (shared schema, API, page).

## Open questions

None open. Sam approved the spec on 2026-12-23 with every default below, web in the cluster included. The gaps listed in PR #93 (late reloads in AC-12, AC-16 and AC-18, what `pnpm dev` starts, the slice 1 test change) were closed at the same time. Covering all three routes in AC-1 was an addition made with the approval. `pnpm dev:api` stays, for running the API alone.

- [x] 1. Where does web run? The plan says Vercel, which is what `kubernetes-deploy` left unchanged. Default: **your cluster, beside the API.** The session cookie needs both on one host. On Vercel, Vercel would have to forward every API call, the API would see Vercel's addresses instead of visitors', and the per-IP sign-in limits would be shared by everyone. Choosing Vercel replaces slice 6 and needs a new way to pass the visitor's IP. The plan's Hosting row changes in slice 6's PR.
- [x] 2. When does a watch count as delayed? Default: 90 minutes, three missed checks. Lower gives earlier warnings and more false ones.
- [x] 3. Should a broken watch say exactly why it failed? Default: no, one plain message for all causes. The stored `lastError` is developer text, and a good explanation needs a stored reason code and a migration. Many career pages aren't supported yet, so this message will be common.
- [x] 4. Is a 60-second reload right? Default: yes. It matches the scheduler, which runs every minute.
- [x] 5. Should the dashboard list the jobs it found? Default: not in the MVP. The plan's row names only last checked, last change and status.
- [x] 6. New dependencies in `apps/web`: `next`, `react`, `react-dom`, `tailwindcss`, shadcn/ui components, `@tanstack/react-query`, `react-hook-form` (all named in the plan or `apps/web/AGENTS.md`), and for tests `@testing-library/react`, `@testing-library/user-event` and `jsdom`. Default: add them, in the slice that first needs each.

## Live procedure results

- **AC-23:** passed, except that the 2-minute limit wasn't timed. Sam applied the manifests from `main` with `kubectl apply` and did the browser steps on 2026-12-25, after #140 merged at 21:50 UTC, with `job-alerts-web` public on GHCR.
  - The new Ingress was live about two minutes before the image was published, so `/` answered `no available server` until the pods could pull it. Both web pods were then `1/1`, on two nodes, with 0 restarts.
  - `/` opens `/sign-in` in a clean browser session (checked by the agent with Chromium at 23:47 UTC). Sam signed in through the emailed link and landed on `/`.
  - Sam added `https://securitymetrics.bamboohr.com/careers` with `engineer`. Its first check finished within about 3 minutes of the sign-in email, a span that includes signing in and adding the watch, and its label became "Retrying": BambooHR pages have no schema.org data, so that check fails as expected.
  - `/healthz` answers `{"status":"ok"}`, and `/watches` without a session answers the API's 401.
  - The unsubscribe link of the alert email from 06:20 UTC opened the API's page, and its button showed "Alerts paused".

## Dependencies

- `watch-management` (approved, routes merged): the `/watches` API. Slices 1, 3, 4 and 5 can be built and tested against `main` today, because their tests mock the API or inject the user. Slice 1's `test-writer` also adds `health` to the watches in `packages/shared/src/watch.test.ts`, `apps/api/src/watches/routes.test.ts` and `apps/api/src/app.test.ts`, which describe the response without it.
- `auth-magic-link` (approved): the `/auth/*` routes. Its slices 4 and 5 (PR #70, merged) brought sign-out and the live `/watches` routes.
- `watch-check` (implemented): writes the health columns this spec reads. No migration is needed.
- `kubernetes-deploy` (approved): the Dockerfile, image workflow, Ingress and harness tests that slice 6 extends. The tests for three `kubernetes-deploy` criteria in `packages/harness/src/deploy.test.ts` describe a cluster without web, so slice 6's `test-writer` updates them and the matching criteria's wording: AC-4 (the Ingress path `/` goes to the API), AC-5 (exactly 2 PodDisruptionBudgets) and AC-8 (the images are `api` and `worker`).
- `test-pyramid` (implemented): the end-to-end tier. Slice 2 adds the `webServer` entry to `playwright.config.ts`.
