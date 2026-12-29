---
status: implemented # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [db, worker, shared, api, web]
---

# Unsupported sites

## Problem

The dashboard accepts any link, but the worker can read only some sites. A watch on any other site shows "Retrying", then "Not working", as if the page were broken, and is checked every 30 minutes for nothing. The plan's MVP row "Watch dashboard: last checked, last change, status" exists because it "lets users trust the system", so the dashboard has to say which of the two it is.

## Scope

**In:**

- A new watch status, `unsupported`, for a page the worker has never been able to read because it doesn't know the site.
- Its label and help text in the dashboard.
- Checking such a watch once a day instead of every 30 minutes.

**Out (and where it goes instead):**

- Support for more sites: `platform-feeds`, and later specs for embedded lists and BambooHR.
- Refusing an unsupported link when it is added: not planned. The watch is saved, so it starts working once the site is supported.
- Saying exactly why a check failed (blocked by robots.txt, page gone): v1, with the plan's "Page-health alerts when a watch breaks".
- An email when a site becomes supported: not planned.

## Behaviour

`extract` already answers `unsupported-page` when a page has no job data it can read and no rule for its site. Today that counts as a failed check. This spec changes what happens when the watch has **no baseline**, which means it has never worked:

- `status` becomes `unsupported` after that first check. `consecutiveFailures` is 0, `lastError` holds the message, `lastCheckedAt` is updated and `lastSucceededAt` isn't.
- When a later check can read the page, that check is the baseline: `status` becomes `ok`, the jobs already listed are stored and no email is sent.
- If a later check can't fetch the page at all, that is an ordinary failure. `status` stays `unsupported` until the third in a row, which makes it `failing`, and the 30-minute checks start again.

A watch that **has** a baseline worked before, so `unsupported-page` there still means the page changed and stays a failed check. `layout-changed` is always a failed check.

Today `extract` also answers `unsupported-page` when its own code throws. That is our bug, not an unknown site, so slice 1 gives it the reason `extraction-error`, which is always a failed check.

If an `unsupported` watch gets `layout-changed` or `extraction-error`, the worker does know the site now. `consecutiveFailures` goes up by 1 and `status` goes back to `ok`, or to `failing` if that is the third failure in a row. The dashboard shows "Retrying" or "Not working", and the 30-minute checks apply.

**Data:** the `status` column's check constraint gains `unsupported`, in a new migration that changes no rows. `watchHealthSchema` in `packages/shared` gains the same value.

**What the user sees:** `watchState` gains the state `unsupported`, placed after `waiting` and before `failing`.

| State         | When                      | Label             | Help text                                                   |
| ------------- | ------------------------- | ----------------- | ----------------------------------------------------------- |
| `unsupported` | `status` is `unsupported` | Not supported yet | We don't support this site yet. We'll try again once a day. |

The second sentence arrives with slice 2, which makes it true.

**Schedule:** an `unsupported` watch is due 24 hours after its last check. Every other watch stays at 30 minutes. An `unsupported` watch counts as delayed ("Checks delayed") after 24 hours plus the usual 90 minutes.

**BambooHR:** its terms forbid automated monitoring, so daily checks aren't acceptable there either. The existing BambooHR watch should stay paused until BambooHR gives permission.

**Known limits:**

- A supported kind of page that lists no jobs at the moment can look unsupported, because its job data appears only with its first job. Its first jobs are then found up to a day later and count as already listed. The feeds in `platform-feeds` don't have this problem.
- After support for a site ships, its waiting watches start working within 24 hours, not at once.
- A dashboard tab that was open before the deploy doesn't know the new status and may show an error until it is reloaded.

## Acceptance criteria

Test file: `apps/worker/src/jobs/watch-check.test.ts`, unless a criterion names another.

### Say so

- **AC-1:** Given a database with a watch in each existing status, when the migration runs, then all 3 rows are unchanged, a watch can be saved with `status` `unsupported`, and one with `status` `other` is refused. (Test file: `packages/db/src/watch-status.int.test.ts`.)
- **AC-2:** Given a watch with no baseline, when extraction answers `unsupported-page`, then `status` is `unsupported`, `consecutiveFailures` is 0, `lastError` is the message, `lastCheckedAt` is the time of the check, `lastSucceededAt` and `baselinedAt` are null, and 0 postings, alerts or emails exist. A second such check gives the same result. A watch with no baseline that was `failing` with 3 failures ends the same way.
- **AC-3:** Given a baselined `ok` watch that gets `unsupported-page`, or an `ok` or `unsupported` watch with no baseline that gets `layout-changed` or `extraction-error`, each with 0 failures, when it is checked, then `consecutiveFailures` is 1 and `status` is `ok`. Given the same `unsupported` watch with 2 failures, then they are 3 and `failing`. Given extraction code that throws, `extract` answers `extraction-error`. (Test files: this one, and `apps/worker/src/extract/extract.test.ts`.)
- **AC-4:** Given an `unsupported` watch, when a check extracts 3 postings, then `status` is `ok`, `lastError` is null, 3 postings are stored, `baselinedAt` is set and 0 emails are sent. Given instead 3 failed fetches in a row, then `status` is `unsupported` after the first and second, and `failing` after the third.
- **AC-5:** Given an `unsupported` watch, when the dashboard opens, then it shows the label "Not supported yet" and "We don't support this site yet." The label stays the same with `consecutiveFailures` 1, and is "Paused" when the watch is paused. (Test files: `apps/web/src/dashboard/dashboard.test.tsx` and `packages/shared/src/watch-state.test.ts`.)

### Check once a day

- **AC-6:** Given `unsupported` watches last checked 23 hours 59 minutes and 24 hours ago, and an `ok` watch last checked 30 minutes ago, when `schedule-checks` runs, then the second and third are queued and the first isn't. A new watch is still queued at once. (Test file: `apps/worker/src/jobs/schedule-checks.int.test.ts`.)
- **AC-7:** Given an `unsupported` watch last checked exactly 25 hours 30 minutes ago, when `watchState` runs, then it is `unsupported`; 1 second later it is `overdue`. The help text now ends with "We'll try again once a day." (Test files: `packages/shared/src/watch-state.test.ts` and `apps/web/src/dashboard/dashboard.test.tsx`.)
- **AC-8:** Manual, by a human after deploying: add a career page on a site the worker doesn't know, whose terms and robots.txt allow automated reading. It shows "Not supported yet" within 2 minutes. The next day, "Last checked" is less than 25 hours ago.

## Slices

| #   | ACs                          | What ships                                                                                        | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: a watch on a site we don't know says "Not supported yet" after its first check. | 260             |
| 2   | AC-6, AC-7, AC-8             | Check those watches once a day.                                                                   | 120             |

Size sign: slice 1 touches more than 4 source files, because one status passes through the database, the worker, the shared schema and the page. It is one behaviour's path.

**Human step:** slice 1 has a migration. Sam reads the SQL and adds the `migration-reviewed` label. The migration must run before the new worker starts, which is the deploy's normal order.

## Open questions

None open. Sam approved the spec on 2026-12-25 with every default below. The reviewer's findings then changed AC-2, AC-3 and AC-8. The spec's PR lists them for Sam to confirm before it merges.

- [x] 1. A "Check now" button would let a user retry an unsupported watch after support ships. Default: no. Deleting and adding the watch again does the same, because it has no history to lose.

## Dependencies

- `watch-check` (implemented): slice 1 narrows AC-27. An `unsupported-page` on a watch with no baseline is no longer a failed check.
- `watch-management` (approved): slice 2 adds the 24-hour rule to its schedule (AC-2 there keeps 30 minutes for every other watch).
- `watch-dashboard` (implemented): gains one row in its state table, and its delayed rule (AC-8 there) gets the exception.
- `posting-extraction` (implemented): supplies `unsupported-page`. Slice 1 adds the reason `extraction-error` to it.
- `platform-feeds` (approved): independent. Either can be built first.

## Results

Live-procedure results, recorded after merge.

- **AC-8:** passed, except that the 2-minute limit wasn't timed, 2026-12-26 to 2026-12-29 UTC. Sam ran it on the cluster, starting on version 6bda464, and pasted what the dashboard showed.
  - The page was <https://www.python.org/jobs/>. Its robots.txt allows our bot to read it, and its legal page says nothing about automated reading.
  - 2026-12-26 07:51: "Not supported yet" with the full help text, "Last checked" less than a minute ago. When the watch was added wasn't noted; Sam had the go-ahead at 07:45.
  - 2026-12-29 00:16: the same label and text, "Last checked" 16 hours ago, seen on the third day, not the next one. That check ran about 48 hours after the first, which fits a daily schedule. AC-6's test proves the 24 hours.
