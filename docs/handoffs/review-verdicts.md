---
spec: docs/specs/review-verdicts.md
---

# review-verdicts: handoff

## Plan

Approved 2026-12-25 by Sam, with the spec. Answers: as in the spec's Decisions.

### Order

1. **Spec PR:** the spec, its index row and `docs/handoffs/review-verdicts.md` with this plan. Kept apart because spec and slice together would come close to the 600-line cap.
2. **Slice PR,** about 400 core lines, after the spec PR has merged. #144 (grill-me), which changes some of the same files, merged first.

### Slice PR: tests first

All in `packages/harness/src/review-verdicts.test.ts` (new).

| AC   | Proof                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Temp git repo, script run as a child process: listed path, rename out of one, other files, Markdown and tests                                                           |
| AC-2 | Temp git repo: a removed pattern still counts, also with a later `--base`; missing list, comments only, unknown base exit 2                                             |
| AC-3 | The repo's own list against the spec's sample paths; literal paths exist; every module the `bin/` scripts import is on the list (except `slice-size.ts` and `specs.ts`) |
| AC-4 | Reads `open-pr`, the PR template, `reviewer` and `AGENTS.md`                                                                                                            |
| AC-5 | Live, after merge                                                                                                                                                       |

### Then the change

1. `.github/security-paths.txt`: the seven groups in the spec.
2. `packages/harness/src/security-paths.ts`: reads the list and matches paths. Its own file, because the template's slice 2 reuses it. Not Node's `matchesGlob`, which skips names that start with a dot under `**`.
3. `packages/harness/src/review-verdicts.ts` and `src/bin/review-verdicts.ts`, with `review:verdicts` in `package.json`.
4. `open-pr`: step 2, "Fixing an open PR", Stop and Report. The own-limits list in step 6 stays as it is: a test ties it to `docs/specs/agent-queue.md`, a second spec. Record the reviewed commit: leave out `--base` when it is unknown, and keep the earlier verdict when a later run says "not needed". No step is renumbered.
5. `reviewer.md`: the rate-limit check, added last so no item is renumbered. PR template: the `Security review:` line.
6. `AGENTS.md`: the command goes into the existing `open-pr` line under Skills. After #144 the file has 199 lines and the limit is under 200, so no line can be added.
7. `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, the AC-5 row in `docs/setup.md`, the spec index and the #91 row in `docs/template-sync.md`.

Left out: the template's `README.md` copy steps and `add-package` edit. This repo has neither.

### Risks

- The security review adds a review to about 17 in 40 PRs, which uses Sam's plan.
- The tests prove what the skill says, not that an agent follows it. AC-5 covers that.
- The slice changes `.claude/`, `.github/` and `packages/harness/`, so the agent can't queue its PR unless Sam asked for it in the thread that opens it (`open-pr` step 6).

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | in review | `claude/project-thread-7fcicn` | #149 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-5 of docs/specs/review-verdicts.md`, in a new session from latest `main`, after slice 1 merges. No slice is left to build here.

Read: AC-5 in the spec, and its row in `docs/setup.md`. The template's slices 2 and 3 (a CI check on the verdicts, and a red review check) are ported later as new criteria, once they merge there.

Lessons:

- A skill may name only paths that exist in backticks: write /security-review and origin/HEAD without backticks in `open-pr` (`skills` AC-3).
- `cross-pr-conflicts` AC-3 takes the first "Exit 2" in `open-pr` step 2 as the `pr:conflicts` one, so the security check says "Exit code 2".
- `AGENTS.md` must stay under 200 lines and 18,000 bytes.
