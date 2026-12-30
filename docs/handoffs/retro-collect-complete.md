---
spec: docs/specs/retro-collect-complete.md
---

# retro-collect-complete: handoff

## Plan

Reviewed 2026-12-30 by the main session. New tests go in `packages/retro/src/complete.test.ts`, unit tier. No migration, dependency, shared schema or career-page request.

### Slice 1 (AC-1 to AC-4)

Red: `src/fake-gh.ts` (one shared fake), REST-shaped fixtures, `complete.test.ts` with a second page of every list, and the CLI tests of `collect`, `accuracy`, `agent-commits` and `core-lines` moved to the fake.

Green:

1. `src/github.ts` (new): one page loop, plus a function that returns the range's `PrData[]`. Each call is exactly `['api', 'repos/{owner}/{repo}/<path>']`, with no flag. The lists are `pulls?state=closed`, `pulls/<n>/commits`, `issues/<n>/comments`, `pulls/<n>/files` and `actions/runs?branch=<encoded head>` (items under `workflow_runs`).
2. `src/cli.ts`: keeps the dates, the `no headSha` warning and the `gh failed:` path. The limit and its warnings go.
3. `src/collect.ts`: only the comments that name `gh pr view`.

Docs: Behaviour and AC-5 of `learning-loop`; Scope, Behaviour and AC-4 (removed) of `retro-collect-accuracy`; `agent-commits` AC-3; `packages/retro/AGENTS.md`; the spec index.

### Slice 2 (AC-5 to AC-7)

Red: the fake serves `actions/runs/<id>/attempts/<k>` (its runs need `id` and `run_attempt`). AC-5 goes through the CLI: attempts 1 to 4 failed and 5 passed gives 4 failures with `ci-failures` and `limit-hit`. A cancelled attempt, another workflow and a foreign SHA add nothing. AC-6: two `PrSummary` objects into `renderSummary` give the exact `Totals:` line.

Green:

1. `src/collect.ts`: export the "own commit and CI workflow" check that `summarizePr` uses. `renderSummary` prints the totals line after the first line, with a blank line around it. `?` stays out of the sum; no plural forms.
2. `src/github.ts`: for each run that passes that check with `run_attempt` over 1, read attempts 1 to `run_attempt - 1` and add each as its own `runs` entry. The list holds the last attempt. Count runs with no `headSha` before this step.

Docs: `learning-loop` ("Failed runs", the totals line); `retro-collect-accuracy` ("CI runs"); `retro` skill step 4, keeping the phrases `packages/harness/src/evidence.test.ts` AC-7 checks; `packages/retro/AGENTS.md`; an AC-7 row in `docs/setup.md`; an empty "Live procedure results" section in the spec; the spec index. The spec and this file stay open until AC-7 is recorded.

### Answers

- Pass the parent count that the REST commit list includes. It costs no extra call now, and `retro-collect-accuracy` already counts `parents >= 2` as a merge.
- No code drops repeated PR numbers: a PR would have to close during the few seconds of the list read.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-rjcyu3 |     |
| 2   | not started |                              |     |

## Next session

Start line: `Build slice 2 of docs/specs/retro-collect-complete.md`, in a new session, after slice 1's PR has merged.

Now: branch claude/project-thread-rjcyu3, slice 1 built, nothing uncommitted, last `pnpm check` passed, next action: once its PR has merged, build slice 2 from latest `main`.

Read: the spec, and slice 2 of the plan above.

Lessons:

- A live run on 2026-12-30 for 2026-12-21 to 2026-12-27 listed 127 PRs in 3 min 48 s from a cloud thread, about 510 calls. #212 still shows 0 CI failures: slice 2 fixes that. `retro.yml` stops after 10 minutes, so watch the time that attempts add.
- The fake refuses any flag and any endpoint it doesn't know, so slice 2 adds the attempts endpoint to `fake-gh.ts` first.
- `pnpm slice:size` counts tests, docs and this handoff, and exits 1 on more than one spec. Slice 2 also corrects two older specs, so it needs Sam's yes for its PR.
- `pnpm check` needs Node 26. A cloud container has 22: install `node@26` outside the repo and put it first on `PATH`.
- Cloud threads may load another repo's agents. Tell each one to follow this repo's `.claude/agents/<name>.md`.
