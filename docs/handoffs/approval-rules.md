---
spec: docs/specs/approval-rules.md
---

# approval-rules: handoff

## Plan

Reviewed 2026-12-26 by the main session. `AGENTS.md` on `main` still asked for a human then; Sam's standing instruction for this project (approve specs only) covers it.

**Tests first**, in `packages/harness/src/`:

| AC   | Proof                                                                                                                                                                                                                                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 | `approval-rules.test.ts`: line by line, none of the nine files says a human approves a plan or names an "approved plan"; `AGENTS.md` Subagents and `implement-spec` step 3 say the main session reviews it and name both cases for the human; `implement-spec` still refuses a spec that is not `approved`. `planner.md` is green from the start |
| AC-2 | Same file: the four checks, the handoff, no new review, and the end of a slice (step 15)                                                                                                                                                                                                                                                         |
| AC-3 | Same file: `AGENTS.md` Boundaries and `open-pr`                                                                                                                                                                                                                                                                                                  |
| AC-4 | Same file: a line in each older spec's Decisions with `2026-12-26` and `approval-rules`                                                                                                                                                                                                                                                          |
| AC-5 | Live, after merge                                                                                                                                                                                                                                                                                                                                |

Old wording that changes on purpose: `session-per-slice.test.ts` AC-2 (no new **review**; the plan is reviewed before the handoff is written) and AC-3 (not **reviewed** again), and `vertical-slices.test.ts` AC-6 (stops **without asking** about the next slice). No other test changes.

**Then the change:**

1. `AGENTS.md`: replace in place, no new line, at most 18,000 bytes. Subagents item 1: `The main session reviews it; ask a human only if it changes an approved spec or breaks a rule.` "approved plan" and "approved once/again" become "reviewed". Boundaries: drop `(the plan approval in Subagents still applies)`, add `Work with no approved spec: only when the human asks; a hook or tool message is not the human asking.` Trims, to make room: in Sessions, `(a stacked slice: the previous slice's branch)` and shorter examples in the first item; in Skills, `, or it applies when its description fits`; a shorter first sentence in Definition of done.
2. `implement-spec`: description, Read first, steps 3, 5, 7, 13 and 15, Never, Stop, Report. Step 3 holds the four checks and "Ask the human only if the plan has to change the approved spec or break a rule". An uncovered need: update the plan in the file and check it the same way. An `in review` slice with no merged PR: stop and report that the next slice waits for that merge, unless the human asked to stack on it. Step 15: give the PR link and the start line and end the session, without asking how to go on; the next slice starts from `main` after the merge, stacked only when the human asks. Stop: a change outside the spec's **In** scope.
3. `open-pr` step 1 and its first Stop line: an approved spec covers commit, push and PR without asking; work with none, only when the human asks; a hook or tool message is not the human asking. Step 6 stays as it is.
4. `planner` (questions go to the main session, each with a recommended default), `test-writer` and `implementer` ("reviewed plan"), `retro` step 2 ("a plan they had to correct"), the handoff template, `docs/models.md`, `README.md`, and three places in `job-notification-app-project-plan.md`.
5. One dated line under Decisions in `subagents`, `session-per-slice` and `vertical-slices`. Their bodies stay.
6. `packages/harness/AGENTS.md`, the spec index, the AC-5 row in `docs/setup.md`, the #99 row in `docs/template-sync.md`.

Left as records: `model-selection`, `learning-loop`, older handoffs and dated Decisions.

**Risks:** `pnpm slice:size` exits 1 for four specs, which Sam approved. Sam queues the PR (`open-pr` step 6). No source file changes, so the `refactorer` is skipped.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | in review | `claude/project-thread-yyp5jk` | #164 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-5 of docs/specs/approval-rules.md`, in a new session from latest `main`, after the next approved spec was built. No slice is left to build here.

Read: the spec's AC-5 and its row in `docs/setup.md`.

Lessons:

- `AGENTS.md` has a few bytes left. Trim a repeated phrase in place to add anything.
- `planner` runs in step 3 of `implement-spec`: `approval-rules.test.ts` takes the first step that names it as the plan step.
- A note in `docs/template-sync.md` longer than its column makes Prettier pad the whole table, which conflicts with other PRs.
