---
spec: docs/specs/platform-feeds.md
---

# platform-feeds: handoff

## Plan

Approved 2026-12-26 by Sam. No migration, no new dependency. New tests go in a `describe('platform-feeds')` block, in the file each criterion names. Answers:

1. The PRs of slices 1 and 5 may each touch more than one spec, for that reason only (list it under Risks). The 600-line cap still applies.
2. Real feeds: at slice 2's pause Sam runs all three capture commands once, in his own checkout of that branch, and attaches the folders to the thread. Lever and Ashby wait outside the repository until slices 3 and 4, because AC-7 fails on a platform that isn't built. The cloud can't reach the feed hosts; don't ask for access.
3. Which small company per platform (5 to 30 open jobs is best): ask Sam at slice 2's pause.

Greenhouse's robots.txt was read by Sam on 2026-12-26: only `Disallow: /embed/`, so the feed is allowed. Lever's EU robots.txt, read by Sam the same day, says `Allow: /` with `Crawl-delay: 1`: allowed too, and the 10-second gap is slower than it asks. `pnpm fixture:capture` checked `api.lever.co` itself on 2026-12-26.

### Invariants

- Which links are job boards, their feed addresses, single job or filtered: `packages/shared/src/job-board.ts` only. No host list anywhere else.
- Dedup (`postingKey`, through `toPostings`), `matchPosting`, `nextHealth` and `isSuspectEmpty` don't change: call them, never copy them. `gh_jid` stays in the posting key.
- What a user may enter as a watch: `newWatchSchema` in `packages/shared/src/watch.ts`.

### Slice 1: Greenhouse (about 525 core lines, one behaviour's whole path)

1. `test-fixtures/careers-pages/synthetic-greenhouse-feed/{fixture.json,page.json,expected.json}`: 3 jobs. `url` is on `boards-api.greenhouse.io`, because the strategy is chosen by address. Job links use `example.com`, one with `?gh_jid=`.
2. `packages/shared/src/job-board.ts`, exported from `index.ts`. `findJobBoard(url)` returns `{ platform, feedUrl }` or `null`; `jobFeedPlatform(url)` maps a feed address back to its platform. Compare the full host, strip one trailing slash, decode and re-encode the name. Refuse the names `.`, `..` and, on Greenhouse, `embed`. Single-job and `gh_jid` links are `null` until slice 5.
3. `apps/worker/src/fetch/types.ts`, `fetch-page.ts`: optional `accept?: 'html' | 'json'` (default `html`) picks the Accept header, allowed types, byte limit and error wording from one table. Nothing else in the fetch changes.
4. `apps/worker/src/extract/json-feed.ts` (new), `index.ts`, `normalise.ts`, `schema-org.ts`: `Page` gains optional `requestedUrl` (default `url`). The feed branch runs before the HTML check, only when `jobFeedPlatform(requestedUrl)` matches, and fails only with `layout-changed`. Reuse `toPostings`; move `isRecord` and `asString` to `normalise.ts`.
5. `apps/worker/src/jobs/watch-check.ts`: fetch `feedUrl` with `accept: 'json'` when there is one, and pass `requestedUrl` to `extract`. For other pages the call stays exactly `{ url, validators }`.
6. Docs: `page-fetching.md` and `posting-extraction.md` specs, worker and shared `AGENTS.md`, `docs/testing.md`, the index in `docs/specs/README.md`. Root `AGENTS.md` is at its size limit: leave it alone.

| AC   | What the test sets up and asserts                                                                                                                                                                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | The 3 link forms, with and without a trailing slash, and one `http:`: `toMatchObject({ platform: 'greenhouse', feedUrl })`. `null` for example.org, the bare host, `%E0%A4%A`, not a URL, and embed with `for` missing, empty or `..`. Job and `gh_jid` links: `?.feedUrl` is undefined. |
| AC-2 | The fixture gives `json-feed` and exactly its 3 titles and links. Inline bodies for empty, invalid JSON, no `jobs`, 2 untitled jobs, and `url` different from `requestedUrl`.                                                                                                            |
| AC-3 | Local server. With `accept: 'json'`: header seen, `fetched`, HTML refused, 6 MB fetched, over 20 MB `too-large`. Without it: JSON refused, 6 MB HTML `too-large`.                                                                                                                        |
| AC-4 | First body is the fixture minus one job: 2 postings, 0 emails. Then the full fixture: exactly 1 alert with that job's link. Both `fetchPage` calls have the feed URL and `accept: 'json'`.                                                                                               |
| AC-5 | `it.each` over `http-4xx`, `http-5xx`, `robots-disallowed` and a fetched `{}` body: 1 fetch call, for the feed; failures +1; postings and alerts unchanged.                                                                                                                              |

### Slice 2: save a real feed (about 120)

1. Tests for AC-6 (`capture-fixture.test.ts`) and AC-7 (`extract.test.ts`, `it.each` over every `json-feed` fixture).
2. `apps/worker/src/fetch/capture-fixture.ts`: for `json-feed`, ask for JSON, write `page.json`, set `application/json`.
3. Push that code without the "at least 1 captured Greenhouse feed" test, which the hook would refuse, and pause for Sam's captures.
4. Add the captured folder. Write `expected.json` by reading the feed, never by running the extractor. Remove personal data and say so in `notes`. Add the captured-feed test (`source: 'captured'`, Greenhouse feed host).
5. Docs: `docs/testing.md`, `page-fetching.md` spec, worker `AGENTS.md`, an AC-8 row in `docs/setup.md`.

### Slice 3: Lever (about 120)

Human first: open <https://api.eu.lever.co/robots.txt>. Then fixtures `synthetic-lever-feed` and the captured one, tests for AC-9 and AC-10 (`{}` is `layout-changed`), two hosts in `job-board.ts`, and the top-level array, `text` and `hostedUrl` in `json-feed.ts`. AC-11 row in `docs/setup.md`.

### Slice 4: Ashby (about 120)

Fixtures `synthetic-ashby-feed` (3 jobs, 1 unlisted) and the captured one, tests for AC-12 (`Acme%20Labs` is encoded once) and AC-13. Drop `isListed: false` jobs before the "none usable" check; a missing `isListed` counts as listed. AC-14 and AC-15 rows in `docs/setup.md`.

### Slice 5: messages about links (about 215)

1. Tests for AC-16 to AC-19, plus single-job and filter cases in `job-board.test.ts`.
2. `job-board.ts`: add `singleJob` and `filtered`. Single-job links now return a board with no feed address. A Greenhouse or Lever company named `jobs` still counts as a list.
3. `watch.ts`: refine the `url` field of `newWatchSchema` (not the object, which `watch:add` extends, and not `watchUrlSchema`), with `params: { reason: 'single-job' }` and the spec's sentence as message. The refinement also runs on invalid URLs. The API needs no source change.
4. `apps/web/src/dashboard/add-watch-form.tsx`: `urlError` treats every `custom` issue as a username; tell them apart by `params.reason`, username first. `dashboard.tsx`: the whole-list message under the link.
5. Docs: `watch-management.md` and `watch-dashboard.md` specs, shared and web `AGENTS.md`. The spec stays `approved` until the manual criteria are recorded.

### Risks

- `unsupported-sites` is built in parallel and edits `extract/index.ts` and `watch-check.ts`: the PR that merges second merges `main` and keeps both sides. A feed failure stays `layout-changed`, so a feed watch never becomes "Not supported yet".
- A 20 MB feed is held as bytes, text and parsed JSON in a 512 Mi worker: expected to fit, not measured.
- Slice 1 rests on the spec's field names. If a captured feed differs, stop and report.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-gwd0s4 | #171 |
| 2   | merged      | claude/project-thread-4sidut | #176 |
| 3   | in review   | claude/project-thread-ohrzyo |      |
| 4   | not started |                              |      |
| 5   | not started |                              |      |

## Next session

Start line: `Build slice 4 of docs/specs/platform-feeds.md`, once slice 3 has merged.

Read: the plan above and the spec's "Ashby" criteria.

The real Ashby feed was captured on 2026-12-26 and is only on Sam's Claude VM, in the worktree `/home/sam/repositories/job-alerts/.claude/worktrees/feed-capture`, at `test-fixtures/careers-pages/intro-ashby`: 9 jobs, `page.json` 125,262 bytes, sha256 `9e90d7f5359c7e96d0afa6796bd91886d9eccc4e25bbd0f758474c5fc3add984`. Don't remove that worktree before slice 4 has it. Its `expected.json` is still a stub, and it holds full job descriptions: check those for personal data.

Lessons:

- In the cloud, `node` is version 22, and the hook tests fail on it. Install Node 26 from nodejs.org and put it first on `PATH` before `pnpm check`, commits and pushes.
- `extract` picks `json-feed` by `requestedUrl` (default `url`), so `capture-fixture.ts` must save the feed address as the fixture's `url`.
- To add a platform: an entry in `PLATFORMS` in `job-board.ts` (link hosts, feed addresses, feed pattern, name rule), and its field names in `FIELDS` in `json-feed.ts`.
- The real Greenhouse and Lever feeds (`lithic-greenhouse`, 12 jobs; `system1-lever`, 7 jobs) have the field names the spec assumed.
- Without the captured feed the reviewer blocks, so the review gate refuses a push. Get the capture before the review.
- That VM has no project files folder and can't attach files to a thread. A Remote Control session there can send the feed as text: encode repeated text as back-references with a checksum per line, then compare the decoded file's sha256.
