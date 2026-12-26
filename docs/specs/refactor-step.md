---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# refactor-step: clean up the code once the tests pass, before the review

## Problem

A slice goes from failing tests (`test-writer`) to passing tests (`implementer`) and then straight to the `reviewer`. Nobody cleans up in between: the `implementer` stops when `pnpm check` passes, and the `reviewer` is read-only and checks the change against its spec. Repeated code, needless complexity and wasted work reach the pull request. This ports the template's `refactor-step` spec (sam-bush-projects/ai-bootstrap #93 and #95) and extends the "Subagents" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

In slice 1 the main session copies the slice's files by hand, to spot a changed test and to undo a failed refactor. That is easy to get wrong. Slices 2 and 3 replace the copy with a command.

## Scope

**In:**

- A fifth build agent, `refactorer`, that makes a slice's finished code cleaner and more efficient while the tests stay as they are and keep passing.
- Its step in `implement-spec`, between the `implementer` and the `reviewer`, with a way back when it fails.
- `pnpm refactor:check`: proves that a refactor changed no protected file, and undoes a failed one.
- A `Refactor:` line in the PR body, so a retro can judge whether the step pays off.
- Its row in `docs/models.md`, its turn cap in the `AGENTS.md` Limits, and the places that say there are four agents: `AGENTS.md`, `README.md` and the plan's "Subagents" row.

**Out (and where it goes instead):**

- Finding bugs: the `reviewer`. Finding security problems: `docs/specs/review-verdicts.md`.
- Cleaning up code the slice did not change: its own PR. The `refactorer` reports it as a follow-up.
- Refactoring tests: not planned. They are the proof that behaviour did not change.
- A dated note in `docs/specs/subagents.md`, which says there are four agents: its own docs PR, because a PR touches one spec. Until then, this spec wins where the two differ.

## Behaviour

The order becomes `planner`, `test-writer`, `implementer`, **`refactorer`**, `reviewer`. The review stays last, so it covers the final code and the tree it records is the one that is pushed.

### The `refactorer`

- **Gets** the spec path, the slice and the base ref. It gets no plan and no `implementer` report, so it reads the code fresh.
- **Starts** only when `pnpm check` passes. If it fails, it changes nothing and reports that.
- **Looks for** four things in the slice's diff, new files included:
  - reuse: new code that repeats a helper the repo already has, or a rule that belongs to a domain module in `packages/shared` or `packages/db`;
  - simplification: dead code, copy-paste, deep nesting, state that can be derived;
  - efficiency: repeated work, repeated queries or reads, slow work on a path that runs often, such as each page check;
  - level: a special case where a small change to the underlying code is simpler.
- **Changes** only source files already in the slice's diff. Each change removes a cost it can name. "Nothing to change" is a good result.
- **Keeps behaviour the same:** outputs, error messages, exit codes, exported names, stored data, emails sent, and the order of side effects.
- **Works in small steps:** one change, then the affected tests. It undoes a change that turns a test red, and ends with `pnpm check`.
- **Never** edits tests, fixtures, specs, acceptance criteria or migrations, adds a dependency, or commits.
- Runs on Sonnet with medium effort, for at most 40 turns.

### In `implement-spec`

- The step runs once per slice, and not again after review fixes, so the limit of 2 review rounds stays.
- It is skipped when the slice changes no source file (docs or configuration text only). The session says so.
- Before it, the main session copies the slice's changed and new files to `$TMPDIR`, tests, fixtures and specs included, and saves `git status --short -uall`. None of the slice is committed yet, so git can't restore it.
- After it, the main session compares the tests, fixtures, specs and migrations with the copy and the file list with the saved one, and runs `pnpm check` itself.
- If the check fails, a protected file or a file outside the slice changed, or the agent hit its turn cap, the main session puts the copy back and goes on to the review with the `implementer`'s code. A failed refactor never blocks a slice.
- The report says what the refactor did: its changes, nothing to change, undone (why) or skipped.
- From slice 2, `pnpm refactor:check --start` runs before the step and `pnpm refactor:check <tree>` after it. A non-zero exit counts as a failed refactor. From slice 3, `--undo <tree>` replaces the copied files.
- The main session still compares `git status --short -uall` itself, because the command doesn't report a source file outside the slice.

### `pnpm refactor:check`

A script in `packages/harness`, with Node built-ins only. A snapshot is the git tree hash of the working tree, untracked files included. Taking one changes neither the files nor the index.

- `--start` prints the hash of the snapshot.
- `<tree>` compares that snapshot with the files now:
  - no protected file changed: prints `refactor-check: <n> files changed, +<a> -<d>` and exits 0;
  - a protected file was changed, added or deleted: prints `refactor-check: protected file changed: <path>` for each and exits 1;
  - an unknown hash, wrong arguments or a git error: prints one `refactor-check:` line on stderr and exits 2.
- `--undo <tree>` (slice 3) puts the files back to that snapshot: it restores changed and deleted files and removes added ones, leaves staged work and ignored files alone, and prints `refactor-check: restored <n> files`. If it can't restore a file, for example under `.claude/`, where the sandbox blocks shell writes, it names the file on stderr and exits 2. The main session then restores it with Write.

**Protected files:**

- tests: `*.test.*`, `*.spec.*` and everything in `e2e/`;
- test helpers and fixtures: `packages/test-utils/`, any `test-fixtures/` folder and `packages/harness/src/conflict-autofix-fixture.ts`;
- test setup: `vitest.*` and `playwright.config.ts` in the root, because a change there can skip tests without editing one;
- specs: `docs/specs/`;
- the database: `packages/db/migrations/` and `packages/db/src/schema.ts`;
- dependencies: every `package.json`, `pnpm-workspace.yaml` and `pnpm-lock.yaml`.

**Blind spot:** a file that git ignores is in no snapshot, so a change to it isn't reported.

The `refactor:check` script joins the agents' own limits in `open-pr` step 6, as `review:verdicts` did, so an agent can't weaken it and queue that PR unasked.

### PR body

One line under Commands run (slice 3): `Refactor: <n> changes`, `Refactor: nothing to change`, `Refactor: undone (<reason>)` or `Refactor: skipped (no source changed)`. A PR that didn't use `implement-spec` leaves the line out.

**Changes from the template's version:** the turn cap is 40, not 30, because the `implementer` here gets 80 turns, not 60. Migrations are protected too, because a human reviews each one. The "reuse" check names this repo's domain modules, and "behaviour" names stored data and emails, because a duplicate or missed alert is the product's worst bug. `refactor:check` also protects the schema and the test setup files, and ships as two PRs, not one.

## Acceptance criteria

Test file: `packages/harness/src/refactor-step.test.ts` unless stated.

- **AC-1:** Given `.claude/agents/`, `docs/models.md` and the `AGENTS.md` Limits, when the harness tests run, then exactly five agents exist; `refactorer` has the tools Read, Grep, Glob, Edit, Write and Bash, `model: sonnet`, `effort: medium` and `maxTurns: 40`, which match its `docs/models.md` row and its Limits value. Also in `packages/harness/src/agents.test.ts` and `packages/harness/src/guardrails.test.ts`.
- **AC-2:** Given `refactorer.md`, when the test reads it, then its Inputs name the spec path, the slice and the base ref and say it gets no plan; its Steps start from a passing `pnpm check`, name reuse, simplification, efficiency and level, and undo a change that turns a test red; and its Never section forbids editing tests, fixtures, specs, acceptance criteria and migrations, changing behaviour, adding a dependency and touching files outside the slice's diff.
- **AC-3:** Given `implement-spec` and the `AGENTS.md` Subagents section, when the test reads them, then both name the five agents in order; and `implement-spec` runs the `refactorer` once per slice, skips it when no source file changed, saves the slice's files first (a copy; from slice 3, a `refactor:check` snapshot), checks afterwards that no test, fixture, spec or migration changed, and on a failure undoes the refactor and goes on to the review.
- **AC-4 (live procedure):** Given this is merged, when the next slice is built with `/implement-spec`, then the `refactorer` runs between the `implementer` and the `reviewer`, `pnpm check` passes after it, and the review covers the refactored code. The session that builds the slice records the result below.
- **AC-5:** Given a temp git repo with uncommitted and untracked files, when `--start` runs, then it prints a tree hash and `git status` is unchanged; after one source file is edited, `<tree>` prints `refactor-check: 1 files changed, +<a> -<d>` and exits 0. In `packages/harness/src/refactor-check.test.ts`.
- **AC-6:** Given the same repo, when a file of each protected kind is changed, added or deleted after `--start`, then `<tree>` prints a `protected file changed` line for each and exits 1; with an unknown hash, wrong arguments or outside a git repo, it exits 2. In `packages/harness/src/refactor-check.test.ts`.
- **AC-7:** Given `implement-spec` and `open-pr`, when the test reads them, then `implement-spec` runs `pnpm refactor:check --start` before the `refactorer` and `pnpm refactor:check <tree>` after it, and a non-zero exit undoes the refactor; and `open-pr` step 6 lists the `refactor:check` script among the agents' own limits.
- **AC-8:** Given a source file changed, one deleted and one added after `--start`, when `--undo <tree>` runs, then a new `--start` prints the same hash, work that was uncommitted before is still there, and staged and ignored files are untouched; when a file can't be restored, it exits 2 and names the file. In `packages/harness/src/refactor-check.test.ts`.
- **AC-9:** Given `implement-spec`, `open-pr` and the PR template, when the test reads them, then `implement-spec` undoes a failed refactor with `--undo` and no longer copies files, and the other two have the `Refactor:` line under Commands run.

## Slices

| #   | ACs                    | What ships                                                                                                            | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the `refactorer` agent, its step in `implement-spec` and `AGENTS.md`, its model row and turn limit. | 400             |
| 2   | AC-5, AC-6, AC-7       | `refactor:check` proves that a refactor changed no protected file, and `implement-spec` runs it.                      | 400             |
| 3   | AC-8, AC-9             | `refactor:check --undo` replaces the hand copy, and PRs get the `Refactor:` line.                                     | 300             |

The estimate of slice 1 includes this spec and its handoff, and slice 2's includes the change to this spec. The template shipped slices 2 and 3 as one PR of about 600 changed lines, which is this repo's hard cap, so here they are two.

## Decisions

1. **Turn cap:** 40, half of the `implementer`'s 80, as in the template (30 of 60). A refactor that hits the cap is undone, so a cap that is too low wastes the run but breaks nothing. Approved by Sam on 2026-12-25, with the spec.
2. **Slices 2 and 3** (AC-5 to AC-9): approved by Sam on 2026-12-26, with these defaults:
   - One phrase of AC-3 and its test change: the criterion said the session "copies" the files, and slice 3 replaces that copy with the snapshot. What it guarantees stays the same.
   - Slice 2 counts as the live run for AC-4, if it is the first slice since slice 1 built with `implement-spec` that changes source. Its session records the result here, in the same PR.

## Dependencies

- `subagents`, `model-selection`, `vertical-slices` and `session-per-slice`, all built.
- `review-verdicts`: its security review runs after this step, in `open-pr`.
- `context-budget`: `AGENTS.md` has 83 bytes and no line to spare under its caps, so the Subagents section is reworded without growing in lines.

## Live procedure results

- **AC-4, 2026-12-26: passed**, in a cloud thread, building slice 2 with the `implement-spec` steps (slice 1 merged as #156).
  - **Order:** `test-writer`, `implementer`, `refactorer`, then `reviewer` on the same tree; its verdict is in the slice 2 PR.
  - **What the refactor changed:** nothing. The agent read the slice, named two changes it skipped as matters of taste, and reported "Nothing to change".
  - **Checks after it:** `pnpm refactor:check <tree>` printed `refactor-check: 0 files changed, +0 -0` and exited 0, `git status --short -uall` was unchanged, and `pnpm check` passed.
  - **Not shown:** an undone refactor. In a drill afterwards, a line added to a test made the command name that file and exit 1.
