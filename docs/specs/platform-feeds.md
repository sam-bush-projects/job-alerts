---
status: approved # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [shared, worker, api, web]
---

# Platform feeds

## Problem

The worker can read a career page only if the page holds schema.org `JobPosting` data, and few real pages do. Many companies host their job list on Greenhouse, Lever or Ashby, and each of these publishes the same list as a public JSON feed. The plan's row, then worded "Auto-detect common hiring platforms (Greenhouse, Lever, Ashby, Workable) and read their JSON feeds", calls that "cleaner and cheaper than scraping HTML". Sam moved this row from v1 to the MVP on 2026-12-25, because the MVP gate (five users watching twenty pages) can't be reached without it.

## Scope

**In:**

- Recognising a link to a company's job list on Greenhouse, Lever or Ashby.
- Reading that company's JSON feed instead of the page, with the same robots.txt, User-Agent, per-host gap and address rules as any page.
- Saving a feed as a test fixture with `pnpm fixture:capture`.
- Refusing a link to a single job, and saying when a filtered link will watch the whole list.

**Out (and where it goes instead):**

- Company pages that embed a platform's list (`acme.com/careers`): v1 in the plan, but Sam wants it next, in its own spec once this one works.
- BambooHR: a later spec, only if BambooHR gives permission. Its terms (section 4.2) forbid automated monitoring.
- Workable: v1 (plan). Other platforms: not planned until Sam wants to watch a page on one.
- The "Not supported yet" state for every other site: `unsupported-sites`.
- Browser rendering, and location or department filters: v1 (plan).
- Reading job descriptions, or matching keywords against them: not planned. Keywords match titles only (`keyword-matching`).
- Applying to jobs through a platform's API: not planned.

## Behaviour

### Recognising a link

`findJobBoard(url)` in `packages/shared` is pure. It returns `null` for any link not in this table, and otherwise the platform, the feed address (none for a single job), and whether the link is a single job or has filters.

| Platform   | Job-list links                                                                                                      | Feed                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Greenhouse | `boards.greenhouse.io/<name>`, `job-boards.greenhouse.io/<name>`, `boards.greenhouse.io/embed/job_board?for=<name>` | `https://boards-api.greenhouse.io/v1/boards/<name>/jobs` |
| Lever      | `jobs.lever.co/<name>`                                                                                              | `https://api.lever.co/v0/postings/<name>?mode=json`      |
| Lever (EU) | `jobs.eu.lever.co/<name>`                                                                                           | `https://api.eu.lever.co/v0/postings/<name>?mode=json`   |
| Ashby      | `jobs.ashbyhq.com/<name>`                                                                                           | `https://api.ashbyhq.com/posting-api/job-board/<name>`   |

- A trailing slash and `http:` are accepted. The feed is always `https:`. `<name>` is one path segment and is URL-encoded in the feed address.
- **Single job:** a job-list link followed by a job (`/jobs/<id>` on Greenhouse, `/<id>` on Lever and Ashby, with anything after it), or a Greenhouse link with `gh_jid`. Other link forms, such as Greenhouse's embedded application form, aren't recognised and are handled as any other page.
- **Filtered:** a job-list link with any query parameter except `for`, `utm_*`, `gh_src`, `lever-source`, `lever-origin`, `source` and `ref`.

### Checking a watch

The watch keeps the link the user pasted. On each check, if `findJobBoard` returns a job list, the worker requests the feed and never the pasted page. Otherwise nothing changes from today.

- `fetchPage` gains an option to ask for JSON. It then sends `Accept: application/json`, accepts only `application/json`, and allows 20 MB instead of 5 MB, because Lever and Ashby put every job description in the list. robots.txt is read from the feed's own host.
- `extract` gains the `json-feed` strategy, chosen by the address the worker requested and tried before the others. It takes the title and the public link of each job:

  | Platform   | Jobs            | Title   | Link           | Skipped                     |
  | ---------- | --------------- | ------- | -------------- | --------------------------- |
  | Greenhouse | `jobs`          | `title` | `absolute_url` | none                        |
  | Lever      | the whole array | `text`  | `hostedUrl`    | none                        |
  | Ashby      | `jobs`          | `title` | `jobUrl`       | jobs with `isListed: false` |

- A feed that redirects to another address, isn't valid JSON, has no job list, or lists jobs of which none has a usable title and link, is `layout-changed`. An empty list is a success with 0 postings.
- **A failed feed is a failed check.** The worker tries the feed again at the next check and never falls back to the web page, whose links could differ and send duplicate alerts.
- All companies on one platform share a feed host, so the 10-second gap allows about 180 checks per platform in 30 minutes. That is far above what the MVP needs.

**Known limit:** a watch on one of these links that already works through schema.org switches to the feed. If the feed's links differ from the page's, its current jobs count as new and matching ones are emailed once. Sam's only known watch is on BambooHR, so nothing guards against this.

### Adding a watch

- A single-job link is refused by `newWatchSchema`, so the form, the API and `pnpm watch:add` all refuse it. The form says: "This link is for one job. Paste the link to the company's job list."
- A watch with a filtered link says in the dashboard: "This watches the company's whole job list. Use keywords to narrow it."

### Permission to read the feeds

Checked on 2026-12-25:

- **Lever:** its [API guide](https://github.com/lever/postings-api) says published jobs "may be scraped by third parties".
- **Greenhouse:** its [Job Board API](https://docs.greenhouse.io/job-board.html) needs no key to read jobs and warns only of rate limits.
- **Ashby:** its [job posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) is documented as public. Its [customer terms](https://www.ashbyhq.com/terms) don't mention automated reading.
- **robots.txt of the four feed hosts: not checked.** It couldn't be read from the cloud session. A human checks it before each platform's slice (see Slices). If one blocks the bot, work on that platform stops and Sam decides.

## Acceptance criteria

Test file: `apps/worker/src/extract/extract.test.ts`, unless a criterion names another. Synthetic feeds are new fixtures in `test-fixtures/careers-pages/`. No test uses the network.

### Greenhouse

- **AC-1:** Given each Greenhouse job-list link form in the table, with and without a trailing slash, when `findJobBoard` runs, then it returns Greenhouse and that feed address. Given `https://www.example.org/careers`, `https://boards.greenhouse.io/` or a link whose path can't be decoded, then it returns `null` and doesn't throw. (Test file: `packages/shared/src/job-board.test.ts`.)
- **AC-2:** Given a Greenhouse feed with 3 jobs, when extracted, then the result is `ok: true` with strategy `json-feed` and exactly those 3 titles and links, in order. Given an empty `jobs` list, then `ok: true` with 0 postings. Given invalid JSON, JSON without `jobs`, or 2 jobs that both lack a title, or an answer that came from another address after a redirect, then `ok: false` with reason `layout-changed`.
- **AC-3:** Given a request for JSON, when the server answers `application/json`, then the result is `fetched` and the server saw `Accept: application/json`. When it answers `text/html`, then the result is `unsupported-content-type`. A 6 MB JSON body is `fetched`, and one over 20 MB is `too-large`. A request for a page still refuses JSON and still stops at 5 MB. (Test file: `apps/worker/src/fetch/fetch-page.test.ts`.)
- **AC-4:** Given a new watch on a Greenhouse link, when its first check finds 2 jobs, then 2 postings are stored and 0 emails are sent. When the next check finds a third job that matches the keywords, then exactly 1 alert is recorded, with that job's link. Both checks request only the feed address. (Test file: `apps/worker/src/jobs/watch-check.test.ts`.)
- **AC-5:** Given a baselined watch on a Greenhouse link, when its feed answers 404, answers 500, is blocked by robots.txt or is `layout-changed`, then the check makes exactly 1 fetch call, for the feed, `consecutiveFailures` goes up by 1, and no posting or alert changes. (Test file: `apps/worker/src/jobs/watch-check.test.ts`.)

### Saving a real feed

- **AC-6:** Given a feed address and the strategy `json-feed`, when `captureFixture` runs, then it saves the body as `page.json`, writes `fixture.json` with content type `application/json` and the feed address as its `url`, writes a stub `expected.json`, and the folder passes the fixture check. Given a feed that robots.txt blocks, it throws an error naming `robots-disallowed` and writes nothing. (Test file: `apps/worker/src/fetch/capture-fixture.test.ts`.)
- **AC-7:** Given every fixture whose strategy is `json-feed`, when `extract` runs on it, then its titles and links equal `expected.json` exactly, in order. At least 1 of them is a captured Greenhouse feed.
- **AC-8:** Manual, by a human after deploying: add a real company's Greenhouse job list in the dashboard. Within 2 minutes it shows "Working", and its job count equals the number of jobs on the company's Greenhouse page.

### Lever

- **AC-9:** Given the Lever and Lever (EU) links in the table, when `findJobBoard` runs, then each returns the feed address on its own host. (Test file: `packages/shared/src/job-board.test.ts`.)
- **AC-10:** Given a Lever feed with 3 jobs, when extracted, then exactly those 3 titles and links are returned. Given `[]`, then `ok: true` with 0 postings. Given a JSON object instead of an array, then `layout-changed`. At least 1 captured Lever feed is among the fixtures AC-7 covers.
- **AC-11:** Manual: AC-8's procedure with a real company's Lever job list.

### Ashby

- **AC-12:** Given `jobs.ashbyhq.com/<name>`, when `findJobBoard` runs, then it returns the Ashby feed address. A name with a space (`Acme%20Labs`) stays encoded in it. (Test file: `packages/shared/src/job-board.test.ts`.)
- **AC-13:** Given an Ashby feed with 3 jobs, 1 of them with `isListed: false`, when extracted, then exactly the 2 listed jobs are returned. Given a feed whose only job is unlisted, then `ok: true` with 0 postings. At least 1 captured Ashby feed is among the fixtures AC-7 covers.
- **AC-14:** Manual: AC-8's procedure with a real company's Ashby job list.
- **AC-15:** Manual: with a real company on each platform being watched, at least 1 alert email arrives for a job that a company really published, and its link opens that job.

### Links to part of a list

- **AC-16:** Given a single-job link on each platform, when `newWatchSchema` parses it, then it fails on `url`. A company named `jobs` on Lever (`jobs.lever.co/jobs`) passes. (Test file: `packages/shared/src/watch.test.ts`.)
- **AC-17:** Given a single-job link, when it is sent to `POST /watches`, then the answer is 400 `bad_request` and no watch is created. (Test file: `apps/api/src/watches/routes.test.ts`.)
- **AC-18:** Given the add form, when a single-job link is submitted, then 0 requests are sent and the URL field shows the single-job message. A link with a username still shows "Leave out the username and password." (Test file: `apps/web/src/dashboard/dashboard.test.tsx`.)
- **AC-19:** Given a watch on `https://jobs.lever.co/acme?team=Engineering`, when the dashboard opens, then the watch shows the whole-list message. Given the same link with only `utm_source`, or a link on another site with a query, then it doesn't. (Test file: `apps/web/src/dashboard/dashboard.test.tsx`.)

## Slices

| #   | ACs                          | What ships                                                                               | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: a watch on a Greenhouse link is checked through its feed and alerts.   | 380             |
| 2   | AC-6, AC-7, AC-8             | Save a real feed as a fixture, and prove Greenhouse with one.                            | 120             |
| 3   | AC-9, AC-10, AC-11           | Lever.                                                                                   | 150             |
| 4   | AC-12, AC-13, AC-14, AC-15   | Ashby.                                                                                   | 130             |
| 5   | AC-16, AC-17, AC-18, AC-19   | Tell the user what a pasted link will watch: refuse single jobs, explain filtered links. | 180             |

Size signs: slice 1 changes more than 4 source files, because it is one behaviour's whole path (link, fetch, extract, check). Slice 5 joins two messages that are too small to ship alone, and both answer the same question: what will this link watch?

Until slice 5, a single-job link is accepted and handled as any other page, as it is today.

**Human steps before a slice:**

- **Slice 1:** open <https://boards-api.greenhouse.io/robots.txt>. A missing page (404) or no rule for `*` or `JobAlertsBot` means the feed is allowed.
- **Slices 2, 3 and 4:** in your checkout, run the command for that platform with a small company you choose. It checks robots.txt itself. Lever (EU) has its own host: also open <https://api.eu.lever.co/robots.txt> before slice 3.

  ```bash
  pnpm fixture:capture "https://boards-api.greenhouse.io/v1/boards/<name>/jobs" <name>-greenhouse json-feed
  pnpm fixture:capture "https://api.lever.co/v0/postings/<name>?mode=json" <name>-lever json-feed
  pnpm fixture:capture "https://api.ashbyhq.com/posting-api/job-board/<name>" <name>-ashby json-feed
  ```

  The command exists for feeds once slice 2's code is on its branch, so slice 2 pauses for it.

## Open questions

None open. Sam approved the spec on 2026-12-25 with every default below. The reviewer's findings then changed AC-2. The spec's PR lists them for Sam to confirm before it merges.

- [x] 1. Greenhouse also hosts boards on `job-boards.eu.greenhouse.io`, but its documentation names no EU feed. Default: leave them unsupported until someone wants to watch one.
- [x] 2. A captured feed is committed to the repository with the company's real job titles and descriptions. Default: yes, one small company per platform, with any personal data (such as a recruiter's name or email address) removed and noted.

## Dependencies

- `page-fetching` (implemented): gains the JSON option. Slice 1 updates its scope, its limits and its "HTML only" wording.
- `posting-extraction` (implemented): gains the `json-feed` strategy, first in its order. Slice 1 updates that text.
- `watch-check` (implemented): its rules don't change. Only the address it fetches does.
- `watch-management` (approved): slice 5 adds the single-job refusal to its URL rules.
- `watch-dashboard` (implemented): slice 5 extends the add form and the watch item.
- `unsupported-sites` (approved): independent. Either can be built first.
- The project plan: this spec's PR moves the hiring-platform row from v1 to MVP.

## Live procedure results

- **AC-8:** passed, 2026-12-26 UTC, run by Sam on the deployed app. The watch on `https://job-boards.greenhouse.io/lithic`, with no keywords, showed "Working" and "12 jobs". Sam thinks it showed "Working" within about 2 minutes and that Lithic's own page also listed 12 jobs (recollection, not timed). The feed captured the same day (`test-fixtures/careers-pages/lithic-greenhouse`) has 12 too. About 11 hours later the watch still showed "Working" and 12 jobs, last checked 21 minutes earlier. The deployed build wasn't recorded.
- **AC-11:** passed, 2026-12-26 UTC, run by Sam on the deployed app (commit b8a4c15, or its predecessor dc91b0b, whose rollout finished although its deploy job failed on the last health check; both read Lever feeds). The watch on `https://jobs.lever.co/system1` showed "Working" within 2 minutes, and its job count matched the number on System1's page. Sam didn't give the number. Sam had to refresh the dashboard page to see the change; how long it had been open without updating wasn't recorded.
- **AC-14:** passed, 2026-12-26 UTC, run by Sam on the deployed app (b8a4c15 or dc91b0b, as for AC-11). Asked whether the watch on `https://jobs.ashbyhq.com/intro` showed "Working" within 2 minutes, with the same number of jobs as Intro's page, Sam answered yes to both. Sam gave no count or time. The feed captured the same day (`test-fixtures/careers-pages/intro-ashby`) has 9 jobs.
