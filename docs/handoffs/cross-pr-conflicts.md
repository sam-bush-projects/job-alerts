---
spec: docs/specs/cross-pr-conflicts.md
---

# cross-pr-conflicts: handoff

## Plan

Approved 2026-12-25 by Sam, for both slices. Answers: as in the spec's Decisions.

First, a docs PR with the spec, its index row and this file. Then one PR per slice.

### Slice 1, files in order

1. `packages/harness/src/pr-conflicts.test.ts` (new, red): AC-1 and AC-2, with real git in a temp SHA-256 repo, like `slice-size.test.ts`.
2. `packages/harness/src/cross-pr-conflicts.test.ts` (new, red): AC-3, reads `open-pr`, `package.json` and `AGENTS.md`.
3. `packages/harness/src/merge-tree.ts` (new): the simulated merge, in its own file because #86 needs it too.
4. `packages/harness/src/pr-conflicts.ts` and `src/bin/pr-conflicts.ts` (new), and the `pr:conflicts` script in `package.json`.
5. `.claude/skills/open-pr/SKILL.md`: the check in step 2 and in "Fixing an open PR", and a line in the report. No renumbering.
6. Docs: one Commands line in `AGENTS.md` (22,763 bytes now, cap 23,000), `packages/harness/AGENTS.md`, the spec index status.
7. `docs/template-sync.md`: #49 `pending`, then `adapted` once the PR has a number; #67 `skipped`, because step 3 already does it. The PR closes #79, #83 and #111 (shipped in #118).
8. Leftovers from #119: slice 2 to `merged` in `docs/handoffs/context-budget.md`, and its AC-5 row in `docs/setup.md` to `seen passing 2026-12-25`.

### Slice 2, files in order

1. The two test files: AC-4 and AC-5.
2. `pr-conflicts.ts`: `--all --json`.
3. `.github/workflows/pr-conflicts.yml` (new).
4. Docs: a line in `AGENTS.md` Pull requests, the AC-6 row in `docs/setup.md`, `packages/harness/AGENTS.md`, and the ledger row for #54. The PR closes #82.

### Differences from the template

- TypeScript in `packages/harness/src/`, not a root script. A ref given twice counts once.
- CI runs wait in line instead of cancelling each other, because `pnpm pr:queue` refuses a PR with a cancelled check.
- No merge queue slice: this repo has one.

### Risks

- With the spec and this file in the same PR, slice 1 would be about 440 core lines (target 400). So those two land first, in a small docs PR, and slice 1 is about 300.
- Both slices change the agents' own rules, so the agent can't queue them unless Sam asks.
- Slice 2's first CI run, on its own PR, fails: it runs the script from `main`, which has no `--all` yet.

## Slices

| #   | State       | Branch | PR  |
| --- | ----------- | ------ | --- |
| 1   | not started |        |     |
| 2   | not started |        |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 1 of docs/specs/cross-pr-conflicts.md`, in a new session or the same thread, once the PR with the spec and this file has merged.

Read: the spec and this file.

Lessons:

- `skills.test.ts` reads a backticked path with a slash in a skill as a repo file. Keep refs such as the PR heads inside full commands or code blocks.
