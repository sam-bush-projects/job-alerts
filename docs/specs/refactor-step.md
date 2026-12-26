---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# refactor-step: clean up the code once the tests pass, before the review

## Problem

A slice goes from failing tests (`test-writer`) to passing tests (`implementer`) and then straight to the `reviewer`. Nobody cleans up in between: the `implementer` stops when `pnpm check` passes, and the `reviewer` is read-only and checks the change against its spec. Repeated code, needless complexity and wasted work reach the pull request. This ports slice 1 of the template's `refactor-step` spec (sam-bush-projects/ai-bootstrap #93) and extends the "Subagents" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- A fifth build agent, `refactorer`, that makes a slice's finished code cleaner and more efficient while the tests stay as they are and keep passing.
- Its step in `implement-spec`, between the `implementer` and the `reviewer`, with a way back when it fails.
- Its row in `docs/models.md`, its turn cap in the `AGENTS.md` Limits, and the places that say there are four agents: `AGENTS.md`, `README.md` and the plan's "Subagents" row.

**Out (and where it goes instead):**

- A command that proves no test changed and undoes a failed refactor, and a `Refactor:` line in the PR: slice 2 of the template's spec, ported here after it merges there. Until then the main session compares and restores files itself.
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

**Changes from the template's version:** the turn cap is 40, not 30, because the `implementer` here gets 80 turns, not 60. Migrations are protected too, because a human reviews each one. The "reuse" check names this repo's domain modules, and "behaviour" names stored data and emails, because a duplicate or missed alert is the product's worst bug.

## Acceptance criteria

Test file: `packages/harness/src/refactor-step.test.ts` unless stated.

- **AC-1:** Given `.claude/agents/`, `docs/models.md` and the `AGENTS.md` Limits, when the harness tests run, then exactly five agents exist; `refactorer` has the tools Read, Grep, Glob, Edit, Write and Bash, `model: sonnet`, `effort: medium` and `maxTurns: 40`, which match its `docs/models.md` row and its Limits value. Also in `packages/harness/src/agents.test.ts` and `packages/harness/src/guardrails.test.ts`.
- **AC-2:** Given `refactorer.md`, when the test reads it, then its Inputs name the spec path, the slice and the base ref and say it gets no plan; its Steps start from a passing `pnpm check`, name reuse, simplification, efficiency and level, and undo a change that turns a test red; and its Never section forbids editing tests, fixtures, specs, acceptance criteria and migrations, changing behaviour, adding a dependency and touching files outside the slice's diff.
- **AC-3:** Given `implement-spec` and the `AGENTS.md` Subagents section, when the test reads them, then both name the five agents in order; and `implement-spec` runs the `refactorer` once per slice, skips it when no source file changed, copies the slice's files first, checks afterwards that no test, fixture, spec or migration changed, and on a failure undoes the refactor and goes on to the review.
- **AC-4 (live procedure):** Given this is merged, when the next slice is built with `/implement-spec`, then the `refactorer` runs between the `implementer` and the `reviewer`, `pnpm check` passes after it, and the review covers the refactored code. The session that builds the slice records the result below.

## Slices

| #   | ACs                    | What ships                                                                                                            | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the `refactorer` agent, its step in `implement-spec` and `AGENTS.md`, its model row and turn limit. | 400             |

The estimate includes this spec and its handoff.

## Decisions

1. **Turn cap:** 40, half of the `implementer`'s 80, as in the template (30 of 60). A refactor that hits the cap is undone, so a cap that is too low wastes the run but breaks nothing. Approved by Sam on 2026-12-25, with the spec.

## Dependencies

- `subagents`, `model-selection`, `vertical-slices` and `session-per-slice`, all built.
- `review-verdicts`: its security review runs after this step, in `open-pr`.
- `context-budget`: `AGENTS.md` has 83 bytes and no line to spare under its caps, so the Subagents section is reworded without growing in lines.

## Live procedure results

Filled in after merge for AC-4: date, slice, what the refactor changed, result.
