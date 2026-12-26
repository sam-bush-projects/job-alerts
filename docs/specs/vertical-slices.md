---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness, retro]
---

# Vertical slices

## Problem

Specs here are one batch of criteria. Big ones are split into "parts" by hand (`watch-check` parts 1 to 5, `watch-management` 1/3 to 3/3), but nothing says how big a part may be, and nothing checks it. The planner orders files by layer, and the subagents run once over every criterion. The template repo (sam-bush-projects/ai-bootstrap) fixed this with its `vertical-slices` spec: every spec is cut into thin end-to-end slices with a budget, one PR each, and `pnpm check` enforces the cut. This ports it, adapted to job-alerts. It follows the plan's AI-led development harness rows (`job-notification-app-project-plan.md`).

## Scope

**In:**

- A `## Slices` section in `docs/specs/_template.md`, and slice rules in `docs/specs/README.md`. Slice 1 is a walking skeleton: the thinnest path that touches every part the spec needs.
- `checkSpecSlices()` in `packages/harness/src/specs.ts`, run by `pnpm check`. Every criterion is in exactly one slice, and each slice is within budget.
- Two `AGENTS.md` Limits rows: core lines per slice (400) and criteria per slice (5).
- `write-spec` groups criteria into slices before asking for approval.
- `planner`, `test-writer` and `implementer` work one slice at a time. A new `implement-spec` skill runs them per slice (red, green, review, commit, PR, then ask before the next slice).
- `pnpm slice:size` measures a diff's core lines and the specs it touches. `open-pr` stops and asks when it's over budget or touches two specs. The PR template gets a `Slice: <n> of <m>` line.
- The `reviewer` checks slice discipline and reports it under should-fix.
- `retro:collect` gets a `Core lines` column.
- A **golden slice**: an `AGENTS.md` section naming one real, finished slice that new features copy. Default: keyword matching (`docs/specs/keyword-matching.md`, `packages/shared/src/keywords.ts`, `apps/worker/src/jobs/watch-check.ts`, `packages/shared/src/keywords.test.ts`).
- A Dependency rule: shared invariants (keyword matching, watch state transitions, dedup rules) live in domain modules in `packages/shared` or `packages/db`. Slice handlers in `apps/*` call them and never re-implement them.

**Out (and where it goes instead):**

- A lint rule for domain boundaries: not planned. The existing ESLint dependency rules (`dependency-rules.test.ts`) already keep apps apart.
- Backfilling Slices tables into existing specs: not planned. They're exempt by name (`LEGACY_UNSLICED`), except `keyword-matching`, which gets a table because it is the golden slice.
- The template's bootstrap prompt and example spec: template only.
- The template's `follow-up` flag (titles starting with `Record`): not planned. job-alerts already has `fix-follow-up`.

## Behaviour

- **Core lines:** additions plus deletions in a diff, without lockfiles (`pnpm-lock.yaml`), files under a `test-fixtures/` directory, and Drizzle's generated `packages/db/migrations/meta/` snapshots.
- **Slices table:** under `## Slices`, columns `#`, `ACs`, `What ships`, `Est. core lines`. `ACs` lists criteria like `AC-1, AC-3`. Slice 1's `What ships` starts with `Walking skeleton:`.
- **`checkSpecSlices(specsDir, agentsMd)`** returns one message per problem, naming the spec file and slice: no Slices table; a criterion (not struck through) in no slice or in two; a slice naming a criterion the spec doesn't have; a slice over the criteria or core-lines budget; slice 1 not a walking skeleton. Specs in `LEGACY_UNSLICED` are skipped. Budgets are read from the `AGENTS.md` Limits table.
- **`pnpm slice:size [--base <ref>]`** (default `origin/main`) diffs the merge base with the working tree (`git diff -w`, plus untracked files) and prints `slice-size: <n> core lines (target <t>, cap <c>), specs touched: <list or none>`. Exit 0 within the cap with at most one spec touched (over the target adds ` — over target: say why it is one slice under Risks`); 1 over the cap (` — over cap`) or with two or more specs (` — more than one spec`); 2 with one `slice-size:` line on stderr when git fails or a Limits row is missing. `docs/specs/README.md` and `_template.md` don't count as specs. (Decision 2026-12-17.)
- **Golden slice section:** `AGENTS.md` `## Golden slice` lists backticked paths, each tagged `spec`, `domain`, `handler`, `test` or `doc`. `checkGoldenSlice()` checks every path exists, the roles include `spec`, `domain`, `handler` and `test`, the spec passes `checkSpecSlices()`, and the handler imports the domain module.
- **Per-slice build (`implement-spec`):** the plan is approved once. Then for each slice: `test-writer` (that slice's criteria only), check the tests fail for the right reason, `implementer`, `pnpm check`, `reviewer`, then commit and open the slice's PR without asking, then stop and ask the human before the next slice.

## Acceptance criteria

Test file: `packages/harness/src/vertical-slices.test.ts` (override per criterion if needed)

- **AC-1:** Given `docs/specs/_template.md`, then it has a `## Slices` section after `## Acceptance criteria` with the header `#`, `ACs`, `What ships`, `Est. core lines`. `docs/specs/README.md` has a "Slice rules" section naming the walking skeleton and the Limits budgets.
- **AC-2:** Given fixture specs under `packages/harness/test-fixtures/slices/`, when `checkSpecSlices()` runs, then the good spec gives no messages, and each bad fixture gives exactly one message naming the file and the problem: no table, a criterion in no slice, in two slices, an unknown criterion, too many criteria, too many core lines, no walking skeleton. A spec in `LEGACY_UNSLICED` gives none.
- **AC-3:** Given the repo's `docs/specs/`, when `pnpm check` runs, then `checkSpecSlices()` returns no messages. This spec isn't in `LEGACY_UNSLICED`.
- **AC-4:** Given `AGENTS.md`, then Limits has `Core lines per slice` = `400` and `Acceptance criteria per slice` = `5`, and Conventions says "One slice per PR". With a copy of the table at budget 100, the good fixture fails on core lines.
- **AC-5:** Given `write-spec`, then one step groups the criteria into slices with slice 1 a walking skeleton, the approval request shows the Slices table, and Stop and report if lists a slice over budget. Test file: `packages/harness/src/skills.test.ts`.
- **AC-6:** Given the agent files and the new `implement-spec` skill, then the `planner` plans files per slice (red, then green, then docs) and its Output has a `### Slice` heading and an `### Invariants` table (invariant, domain module, slices); the `test-writer` and `implementer` Inputs name the slice; `implement-spec` loops over slices and stops to ask before the next one; the reviewer still gets only the spec path and the base ref. `skills` AC-1 expects six skills.
- **AC-7:** Given `AGENTS.md` Dependency rules, then a rule says shared invariants live in domain modules in `packages/*` and slice handlers call them, never re-implement them. The `reviewer` flags a re-implemented invariant under should-fix.
- **AC-8:** Given a temp git repo with a 50-line source change, a 3,000-line `pnpm-lock.yaml` change, a 500-line `test-fixtures/` change and a 400-line `packages/db/migrations/meta/` change, when `slice-size` runs with `--base`, then stdout is `slice-size: 50 core lines (budget 400), specs touched: none` and the exit code is 0. A 450-line source change exits 1. Changes to two spec files exit 1 and name both. A missing base ref exits 2 with one `slice-size:` line on stderr. Test file: `packages/harness/src/slice-size.test.ts`.
- **AC-9:** Given `open-pr` and `.github/pull_request_template.md`, then `open-pr` runs `pnpm slice:size` before committing and stops to ask on exit 1, the template has a `Slice: <n> of <m>` line under Spec, and `package.json` and `AGENTS.md` Commands list `slice:size`.
- **AC-10:** Given `reviewer.md`, then it finds the slice from the spec's Slices table, reports changes outside that slice, a second concern and core lines over budget under should-fix, and in CI measures with `git diff --numstat`.
- **AC-11:** Given a retro fixture PR with per-file stats including `pnpm-lock.yaml` and `test-fixtures/` lines, when the collector runs, then the table has a `Core lines` column with those lines left out, and `?` when a PR has no file stats. Test file: `packages/retro/src/core-lines.test.ts`.
- **AC-12:** Given `AGENTS.md`, when `checkGoldenSlice()` runs, then every listed path exists, the roles include `spec`, `domain`, `handler` and `test`, the handler imports the domain module, and the spec passes `checkSpecSlices()`. Fixtures with a missing path, a missing `domain` role and a spec with no walking skeleton give one message each. `write-spec` and `planner` name the golden slice.
- **AC-13 (live procedure):** After the last slice merges, the maintainer runs `pnpm retro:collect --since <slice 1 merge date>`. Every PR for this spec shows `Core lines` ≤ 400. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                                                                                            | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: specs have Slices, `pnpm check` enforces them with budgets from Limits, and `write-spec` writes them.               | 380             |
| 2   | AC-6, AC-7                   | Build loop: the agents and a new `implement-spec` skill work one slice at a time; shared invariants stay in domain modules.           | 300             |
| 3   | AC-8, AC-9, AC-10            | PR gate: `pnpm slice:size`, the `open-pr` stop, the PR template's `Slice:` line and the reviewer's slice check.                       | 360             |
| 4   | AC-11, AC-12, AC-13          | Measure and copy: the retro's `Core lines` column, the golden slice (keyword matching) with `checkGoldenSlice()`, and the live check. | 330             |

## Open questions

- [ ] Budget? Default: 400 core lines and 5 criteria per slice, as in the template.
- [ ] Over budget: stop or warn? Default: `open-pr` stops and asks; you may approve one over-budget PR, listed under Risks. The spec checker always fails.
- [ ] One PR per slice, or stacked? Default: one PR per slice; you can say "continue" to stack the next.
- [ ] Which golden slice? Default: keyword matching. It's small, finished, and has a clean domain module (`packages/shared`) called from a handler (`watch-check`). Option: alert-email.
- [ ] Should `watch-management` (in progress, approved) get a Slices table? Default: no. It's exempt by name until it's next changed.

## Decisions

- 2026-12-17 (Sam, tracking the template's `slice-sizing` spec): core lines ignore whitespace-only changes (`git diff -w --numstat`). `Core lines per slice` (400) is the target and a new Limits row `Core lines per slice, hard cap` (600) is the stop. `slice:size` prints `(target 400, cap 600)`; over target adds ` — over target: say why it is one slice under Risks` and exits 0, over cap adds ` — over cap` and exits 1. So AC-8's "a 450-line source change exits 1" is now "a 450-line change exits 0 over target, a 650-line change exits 1", a missing cap row exits 2, and AC-9's `open-pr` stop and AC-10's should-fix apply over the cap. `checkSpecSlices()` still plans to the target. The size signs are left for a later `slice-sizing` port.
- 2026-12-17 (slice 4, approved by Sam on 2026-12-22): AC-13 is read against the 600 hard cap (400 is the target): every PR for this spec shows `Core lines` ≤ 600. GitHub's per-file stats count whitespace-only changes, so the retro column can read higher than `pnpm slice:size`.
- 2026-12-17 (slice 4, approved by Sam on 2026-12-22): the golden slice's handler is `apps/worker/src/processors.ts`, not `watch-check.ts`, because `watch-check.ts` gets `matchPosting` injected and doesn't import the domain. `processors.ts` imports it from `@job-alerts/shared` and passes it in.
- 2026-12-22 (Sam): approving the draft spec and then the PR is enough human approval. Agents commit, push the slice's branch and open its PR without asking. Merging, force-push, migration review, the plan approval and the stop before the next slice don't change.
- 2026-12-26 (Sam, `approval-rules`): this replaces the plan approval and the stop before the next slice that the 2026-12-22 note kept.

## Dependencies

- `subagents`, `skills` (the agents and skills it changes), `pr-loop` (PR template), `learning-loop` and `retro-collect-accuracy` (the collector), `keyword-matching` (the golden slice gets a Slices table, no criterion changes).

## Live procedure results

Filled in after merge: date, command, result, link.
