---
name: implement-spec
description: Builds an approved spec one slice at a time by running the four subagents in order, with a human approving the plan. Use when a spec in docs/specs/ has status approved and the human asks to build it.
---

# implement-spec

You are the main session. You run the subagents in `.claude/agents/` one after another, pass each the right inputs, and check their claims yourself. Subagents never start subagents.

## Read first

- The spec. Its frontmatter must say `status: approved`. Its Slices table sets the order of the work.
- `AGENTS.md`: Subagents, Limits, Definition of done, Boundaries.
- `docs/specs/subagents.md`: what each agent gets and returns.
- The agent files: `.claude/agents/planner.md`, `.claude/agents/test-writer.md`, `.claude/agents/implementer.md`, `.claude/agents/reviewer.md`.

## Steps

1. Check the spec says `status: approved`. Fetch the base ref, so the reviewer diffs against current main: `git fetch origin main`.
2. Run `planner` with the spec path. It returns a plan with an AC → test map, an Invariants table, one section per slice and questions.
3. Show the plan to the human, with each question, its options and your recommended default. **Wait for the human to approve the plan.** Save the approved plan and the answers to a file in the scratchpad, so later agents read it instead of a retelling.
4. For each slice in the plan, in Slices table order, run steps 5 to 13. Give each agent the slice: its number and its criteria from the spec's Slices table.
5. Run `test-writer` with the spec path, the slice and the approved plan. It writes failing `AC-n:` tests for that slice's criteria and shows why each fails.
6. Re-run the new tests yourself (`pnpm exec vitest run <path>`) and confirm they fail for the reason the report gives: a missing module or missing behaviour, not a typo in the test.
7. Run `implementer` with the spec path, the slice, the approved plan and the test report. It changes source and docs until `pnpm check` passes. It never edits tests, fixtures or criteria.
8. Run `reviewer` with **only the spec path and the base ref** (for example `docs/specs/<slug>.md` and origin/main; for a stacked slice, the previous slice's branch). Never pass it a summary, the plan, the test report or your reasoning.
9. Blocking findings about code or docs go back to `implementer`; test gaps go to `test-writer`. Then run `reviewer` again, again with only the spec path and the base ref. After 2 review rounds that still have blocking findings, stop and ask the human.
10. When an agent hits its `maxTurns` (see Limits in `AGENTS.md`), its output is partial. Tell the human what is done and ask before going on.
11. Verify it yourself. A report is a claim, not proof: run `pnpm check`, `git status` and `git diff`, and read the whole diff. Check that no test was edited after the test-writer's run, every criterion of the slice has its `AC-n:` test (`grep -rn "AC-n:" apps packages e2e`), and the docs the change affects are updated.
12. Run `pnpm slice:size` (for a stacked slice, `--base <previous slice branch>`) and show its line. Then commit the slice, push its branch and open its PR with `open-pr`, without asking: the human approved the spec and the plan, and `open-pr` step 6 says whether you may queue it. Commit on a slice branch, never on `main`, as `open-pr` step 2 says (branch from an up-to-date `main`, no Claude trailer, stage named files). A stacked slice gets its own branch, cut from the previous slice's branch, and its PR targets that branch.
13. Give the human the PR link, then stop and ask before the next slice: wait for this PR to merge, or stack the next slice on it. Start the next slice only after the human answers.
14. If the spec has a live-procedure criterion, note it for the human: it is run and recorded after merge.

## Never

- Never start on a spec that is not `approved`, or before the human approves the plan.
- Never give `reviewer` anything but the spec path and the base ref.
- Never run more than 2 review rounds with blocking findings without asking the human.
- Never edit tests yourself to make them pass, and never let `implementer` do it.
- Never tell the human the work is done before you ran `pnpm check` and read the diff.
- Never merge, push to `main` or force-push. Push and open the PR only through `open-pr`, after a passing review.

## Stop and report if

- The spec is not `approved`, or the human rejects the plan.
- `test-writer` or `implementer` reports a test that looks wrong. Show the test and the criterion to the human.
- A change is needed outside the plan's files or the spec's **In** scope.
- Blocking findings remain after 2 review rounds.
- An agent stops at its turn limit.
- `pnpm check` fails for a reason unrelated to the change.
- A slice is too big: its core lines pass `Core lines per slice, hard cap`, or its criteria pass `Acceptance criteria per slice` (`AGENTS.md` Limits). Over the core-lines target but within the cap is no stop: the reason goes under the PR's Risks.

## Report

```markdown
## implement-spec: <spec slug>

### Plan

<approved when, and by whom>

### Slices

| Slice | ACs | Tests (red first, reason) | Review rounds | PR |

### Checks

- `pnpm check` → <last line, from your own run>

### Open items

- live procedures after merge, human setup, partial agent runs (or "None")
```
