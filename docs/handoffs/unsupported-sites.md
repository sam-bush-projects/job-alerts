---
spec: docs/specs/unsupported-sites.md
---

# unsupported-sites: handoff

## Plan

Approved 2026-12-26 by Sam.

Sam's answer to the plan's one question: the PRs of slices 1 and 2 may each edit more than one spec (slice 1: `watch-check`, `posting-extraction`, `watch-dashboard`; slice 2: `watch-management`, `watch-dashboard`), so `pnpm slice:size` exiting 1 for that reason is approved for both. The 600-line cap still applies.

### Acceptance criteria → tests

| AC   | Test file                                                                                            | Tier        | What the test sets up and asserts                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | `packages/db/src/watch-status.int.test.ts` (new)                                                     | Integration | Creates a scratch database. Copies the migrations to a temp folder with the journal cut to its first 4 entries and applies them with Drizzle's `migrate`. Inserts an `ok`, a `failing` and an `empty` watch, then applies the first 5 entries. Asserts the 3 full rows are equal before and after (`updated_at` included), `unsupported` is saved, and `other` is refused with `23514`. Cutting at 5 keeps later migrations from breaking it. |
| AC-2 | `apps/worker/src/jobs/watch-check.test.ts`                                                           | Unit        | `fresh()` watch, `extract` stubbed to `unsupported-page`. Asserts every field the AC names, 0 postings, alerts and emails. Repeats with a second check, and with a start of `failing` and 3 failures.                                                                                                                                                                                                                                         |
| AC-3 | `apps/worker/src/jobs/watch-check.test.ts`; `apps/worker/src/extract/extract.test.ts` for the throw  | Unit        | Table: baselined `ok` + `unsupported-page`; no-baseline `ok` and `unsupported` × `layout-changed` and `extraction-error`. Each gives 1 failure and `ok`. `unsupported` with 2 failures gives 3 and `failing`. In `extract.test.ts`, `extract` with an unparsable page URL and HTML content (makes `new URL` throw) gives `extraction-error`.                                                                                                  |
| AC-4 | `apps/worker/src/jobs/watch-check.test.ts`                                                           | Fixture     | `unsupported` watch + `synthetic-schema-org-jobposting`: `ok`, null `lastError`, 3 postings, `baselinedAt` set, 0 emails. Separately, 3 failed fetches: `unsupported`, `unsupported`, `failing`.                                                                                                                                                                                                                                              |
| AC-5 | `apps/web/src/dashboard/dashboard.test.tsx`; `packages/shared/src/watch-state.test.ts` for the state | Unit        | State: `unsupported` with 0 and 1 failures gives `unsupported`; paused gives `paused`. Page: label and first help sentence; same label with 1 failure; "Paused" when paused.                                                                                                                                                                                                                                                                  |
| AC-6 | `apps/worker/src/jobs/schedule-checks.int.test.ts`                                                   | Integration | `unsupported` watches at 23 h 59 min and 24 h, `ok` at 30 min, one never checked. Only the first isn't queued.                                                                                                                                                                                                                                                                                                                                |
| AC-7 | `packages/shared/src/watch-state.test.ts`; `apps/web/src/dashboard/dashboard.test.tsx` for the text  | Unit        | 25 h 30 min gives `unsupported`; 1 s more gives `overdue`. Full two-sentence help text.                                                                                                                                                                                                                                                                                                                                                       |
| AC-8 | None: manual, after deploying                                                                        | Manual      | Row in `docs/setup.md`, Pending live procedures.                                                                                                                                                                                                                                                                                                                                                                                              |

Put new tests in a `describe('unsupported-sites')`. Nest it in the existing top-level `describe` where helpers or `afterEach` live there (precedent: `runtime.int.test.ts:137`). `AC-n` numbers otherwise clash with the older specs' numbers.

### Invariants

| Invariant                                      | Domain module                                                                                                       | Slices |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------ |
| State a user sees, and when a watch is delayed | `packages/shared/src/watch-state.ts`                                                                                | 1, 2   |
| Allowed status values                          | `packages/shared/src/watch.ts`; check constraint in `packages/db/src/schema.ts`                                     | 1      |
| Status transitions after a check               | `nextHealth` in `apps/worker/src/jobs/watch-health.ts` (existing; see Risks)                                        | 1      |
| 24-hour interval                               | New `UNSUPPORTED_CHECK_INTERVAL_MS` in `packages/shared/src/watch-state.ts`, used by `watchState` and the scheduler | 2      |
| Keyword matching, dedup                        | Not touched                                                                                                         | none   |

### Slice 1: a watch on a site we don't know says "Not supported yet" after its first check

ACs: AC-1, AC-2, AC-3, AC-4, AC-5 · est. core lines: 260 (target 400)

Size signs: Wide context (9 source files): stays. It is one status's path from database to page, as the spec says, and a status only part of the path knows fails typecheck.

Files, in order (red, green, docs):

1. `packages/db/src/watch-status.int.test.ts`: AC-1. Done when: it fails because `unsupported` is refused.
2. `apps/worker/src/jobs/watch-check.test.ts`, `apps/worker/src/extract/extract.test.ts`: AC-2 to AC-4. Also change the existing test "AC-27: an unsupported page on a watch with no baseline…", which expects 1 failure and contradicts AC-2. Done when: only the new and changed cases fail.
3. `packages/shared/src/watch-state.test.ts`, `apps/web/src/dashboard/dashboard.test.tsx`: AC-5. Also add the state to `everyState()` and `STATES` after "First check due", and change `fill(6)` to 7 in the AC-10 test. Done when: they fail on the missing state.
4. `packages/shared/src/watch.ts`, `packages/shared/src/watch-state.ts`, `apps/web/src/dashboard/watch-status.tsx`: add `unsupported` to `watchHealthSchema` and `WatchState`, return it after `waiting` and before `failing`, and add the label and "We don't support this site yet." These go together because `STATES` is a full `Record<WatchState, …>`. Done when: step 3's tests pass.
5. `apps/worker/src/store/types.ts` (`WatchStatus`), then `packages/db/src/schema.ts` (enum and check), then `pnpm db:generate` for one new `0004_*.sql`. Done when: the SQL only drops and re-adds `watch_status_check`, a second generate changes nothing, and AC-1 passes in `pnpm test:int`.
6. `apps/worker/src/extract/index.ts`: add the reason `extraction-error`, returned from the `catch`. Done when: the `extract.test.ts` case passes.
7. `apps/worker/src/jobs/watch-health.ts`, `apps/worker/src/jobs/watch-check.ts`: keep `failed` for fetch failures and add an outcome for failed extractions that carries `reason`. `nextHealth` decides:
   - `unsupported-page` with no baseline: `unsupported`, 0 failures.
   - Any other failed extraction: 1 more failure; `failing` at 3; otherwise `unsupported` becomes `ok` and any other status stays (`empty` must stay `empty`).
   - A failed fetch: as today, so `unsupported` stays until the third.

   `watch-check.ts` only passes the reason on, and still returns false without saving validators. Done when: `watch-check.test.ts` and `pnpm check` pass. **`pnpm check` is red from step 1 until here.**

8. Docs. Done when: `pnpm check` passes.
   - `watch-check.md`: status list, AC-27, Decision 9.
   - `posting-extraction.md`: the new reason.
   - `watch-dashboard.md`: health type, state row, AC-9's count of 7.
   - `apps/worker/AGENTS.md`: `extract` reasons.
   - `docs/specs/README.md`: "slice 1 of 2 done".
   - The handoff file.

No API source change is needed: `toWatch` takes its status type from the shared schema.

### Slice 2: check those watches once a day

ACs: AC-6, AC-7, AC-8 · est. core lines: 120 (target 400)

Size signs: Wide context (5 source files, one of them a one-word re-export): stays. The schedule and the delayed rule must ship together, or daily checks would show "Checks delayed".

Files, in order (red, green, docs):

1. `packages/shared/src/watch-state.test.ts`, `apps/web/src/dashboard/dashboard.test.tsx`: AC-7, including the full help text in `STATES`. Done when: they fail on the 90-minute limit and the missing sentence.
2. `apps/worker/src/jobs/schedule-checks.int.test.ts`: AC-6. Done when: the 23 h 59 min watch is wrongly queued.
3. `packages/shared/src/watch-state.ts`, `apps/web/src/dashboard/watch-status.tsx`: add the 24-hour constant, add it to `OVERDUE_AFTER_MS` for `unsupported` only, and add "We'll try again once a day." Done when: step 1's tests and `pnpm check` pass.
4. `packages/db/src/index.ts` (re-export `ne`), `apps/worker/src/store/due-watches.ts`, `apps/worker/src/jobs/schedule-checks.ts`: pass two cutoffs. Due means never checked, or last checked by the 24-hour cutoff, or not `unsupported` and last checked by the 30-minute cutoff. Paused watches stay excluded. Done when: AC-6 and the existing `watch-management` cases pass in `pnpm test:int`.
5. Docs. Done when: `pnpm check` passes.
   - `watch-management.md`: schedule rule and Decision 1.
   - `watch-dashboard.md`: delayed rule, AC-8 exception, help text.
   - `packages/shared/AGENTS.md`, `packages/db/AGENTS.md`, `apps/worker/AGENTS.md`: the constant, `ne`, the scheduling paragraph.
   - `docs/setup.md`: AC-8 row.
   - `docs/specs/README.md`: "AC-8 pending after merge". The spec stays `approved` until AC-8 is recorded.
   - The handoff file.

### Risks

- **Migration (slice 1):** Sam reads the SQL and adds `migration-reviewed`. It drops and re-adds a check constraint, which briefly locks `watch` and changes no rows. It must run before the new worker starts. Restoring the old constraint later would fail while `unsupported` rows exist.
- **Shared schema change (slice 1):** `watchHealthSchema` gains a value. A web page from before the deploy can fail to load the whole list, not just that watch, until it is reloaded (the spec's known limit).
- **Transition rule location:** `AGENTS.md` puts watch state transitions in `packages/*`, but `nextHealth` already lives in `apps/worker`. The plan extends it there, with no copy. Moving it isn't in this spec.
- **Overlap with `platform-feeds`:** both change `extract/index.ts`, `watch-check.ts` and their tests. Whichever merges second adapts.
- **Root `AGENTS.md`** is 17,948 of 18,000 bytes, so the plan leaves it alone.
- **Slow failure:** in slice 2, an `unsupported` watch whose page can't be fetched takes about 3 days to become `failing`. This follows from the spec.
- **BambooHR:** a human must keep that watch paused. No code enforces it.
- No new dependency or outbound request path.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-fv3o7d |     |
| 2   | not started |                              |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/unsupported-sites.md`, in a new session, once slice 1's PR has merged.

Read: slice 2 in the plan above, and the spec's Schedule paragraph.

Lessons:

- Slice 1 left the help text at "We don't support this site yet." Slice 2 adds the second sentence, in `watch-status.tsx`, the `STATES` list in `dashboard.test.tsx` and the state table in `watch-dashboard.md`.
- `platform-feeds` is being built at the same time and also changes `watch-check.ts` and `extract/index.ts`. Merge `main` before you start.
- In a cloud container, use Node 26 (two hook tests fail with another version). Docker doesn't run there: a local Postgres 16 on port 5433 works for `pnpm test:int` once `template1` has a stand-in `uuidv7()` function.
