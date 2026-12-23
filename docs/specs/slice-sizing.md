---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Slice sizing

## Problem

`vertical-slices` sizes a slice by numbers: a target of 400 core lines, a hard cap of 600, and 5 criteria. Nothing flags a slice with the wrong shape: two behaviours in 300 lines, or a 15-line pass-through that belongs with its neighbour. The template repo (sam-bush-projects/ai-bootstrap) fixed this with its `slice-sizing` spec: judge the shape first, and use lines as a backstop. This ports the rest of it. It follows the plan's AI-led development harness rows (`job-notification-app-project-plan.md`).

Already here, from `vertical-slices` (Decision 2026-12-17): the target and cap rows in `AGENTS.md` Limits, `git diff -w`, and the three `pnpm slice:size` outcomes.

## Scope

**In:**

- **Size signs** in `docs/specs/README.md` Slice rules: four "too big" signs and two "too small" signs, each with a check.
- `write-spec` checks the signs when it groups criteria. The `planner` writes a `Size signs:` line per slice. The `reviewer` reports signs under should-fix.
- `open-pr` and the PR template get a `Slice size:` line under Risks.
- The "budget" wording for core lines that is left in the README, `write-spec`, `planner` and `implement-spec` becomes target and cap. `implement-spec` stops over the cap, not over the target.

**Out (and where it goes instead):**

- Changes to `slice:size`, the Limits values or `checkSpecSlices()`: not planned. They already match the template.
- An automatic check for the signs, or a minimum line count: not planned. The planner and reviewer judge the signs.
- The template's bootstrap prompt: template only.
- The `slice:size` leftovers from `vertical-slices` (a trailing `--base` error message, lockfile tests): their own small fix PR.

## Behaviour

A slice is planned, built and reviewed against the signs. One that shows a sign is split or merged, or the plan or PR says why it stays. `docs/specs/README.md` lists them under `### Size signs`.

Too big:

- **Two intents:** the slice ships two behaviours with different rules (for example creating and pausing a watch). Check: its `What ships` needs "and" to join two things a user would ask for separately.
- **Wide context:** understanding the slice means reading unrelated areas. Check: it changes more than 4 source files outside tests and docs, or files in two unrelated areas. One behaviour's own path through `packages/db`, `apps/worker` and email is one area.
- **Generic helper inside the slice:** the slice builds a general utility that other slices would want. Check: move it to a domain module in `packages/shared` or `packages/db`, in its own slice.
- **Heavy test setup:** a test needs more than 3 fakes of external dependencies (Postgres, Redis, a career page, Resend) at once.

Too small:

- **Pass-through:** the slice only forwards to a shared module, with no rule or criterion of its own. Merge it into the slice that uses it.
- **Copied boilerplate:** the same validation or mapping is repeated across several small files. Group it.

**Target and cap:** plan to `Core lines per slice` (the target). A built slice between target and cap ships, with the reason under Risks. Over `Core lines per slice, hard cap`, stop: split it, unless the human approves. `Acceptance criteria per slice` stays a budget.

## Acceptance criteria

Test file: `packages/harness/src/slice-sizing.test.ts`

- **AC-1:** Given `docs/specs/README.md`, when the test reads Slice rules, then a `### Size signs` section names all six signs (Two intents, Wide context, Generic helper inside the slice, Heavy test setup, Pass-through, Copied boilerplate), and the rules say the target is for planning and the cap is the stop.
- **AC-2:** Given `write-spec`, when the test reads the checklist, then the step that groups criteria into slices checks each slice against the size signs and names the target.
- **AC-3:** Given `planner.md`, when the test reads it, then a planning rule checks each slice against the size signs, and the `### Slice` output has a `Size signs:` line and gives the core-lines estimate against the target, not a budget.
- **AC-4:** Given `reviewer.md`, when the test reads its slice discipline item, then it names the size signs and reports any the diff shows under should-fix.
- **AC-5:** Given `open-pr`, `implement-spec` and `.github/pull_request_template.md`, when the test reads them, then `open-pr` step 1 says over target means Risks says why the slice is one concern, with no stop; `open-pr` and the PR template have a `Slice size:` line under Risks; and the `implement-spec` stop list names the hard cap for core lines, not the target.

## Slices

| #   | ACs                          | What ships                                                                                                                                | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the size signs, applied at every step from spec to plan, review and PR. Includes this spec (about 75 lines). One slice. | 260             |

## Decisions

- 2026-12-22 (Sam): approved with both defaults. One behaviour's path through db, worker and email is not "two unrelated areas" (the 4-source-file limit still applies). A slice that shows a sign has no hard stop: the plan or PR says why it stays, and the reviewer reports it as should-fix.

## Dependencies

- `vertical-slices`: the limits, `slice:size` and the agent and skill steps this changes. Its criteria and tests stay as they are.
- `subagents`, `skills` and `pr-loop`: the files changed belong to them. No criterion changes.
