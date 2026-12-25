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

1. The two test files: AC-4 and AC-5. They also cover three parts of the spec's Behaviour that no criterion names: a PR that now conflicts with `main` gets a comment saying it was not checked, a pair where one PR contains the other is left out, and a conflict leaves the job green.
2. `pr-conflicts.ts`: `--all --json`. A JSON key is the bare number for `origin/pr/<n>`, otherwise the ref name; a test pins this. A test also checks that the bin and its imports use only Node built-ins, because CI runs it with no install.
3. `.github/workflows/pr-conflicts.yml` (new).
4. Docs: a line in `AGENTS.md` Pull requests, the AC-6 row in `docs/setup.md`, `packages/harness/AGENTS.md`, and the ledger row for #54. The PR closes #82.

### Differences from the template

- TypeScript in `packages/harness/src/`, not a root script. A ref given twice counts once.
- CI runs wait in line instead of cancelling each other, because `pnpm pr:queue` refuses a PR with a cancelled check.
- No merge queue slice: this repo has one.

### Risks

- With the spec and this file in the same PR, slice 1 would be about 440 core lines (target 400). So those two land first, in a small docs PR, and slice 1 is about 300.
- Both slices change the agents' own rules, so the agent can't queue them unless Sam asks.
- On slice 2's own PR the workflow finds `main`'s script, which has no `--all` yet. A red check would make `pnpm pr:queue` refuse the PR, so the workflow skips with a notice when that script lacks the mode.
- `queue: max` in `concurrency` was announced on GitHub's blog on 2026-05-07, and no workflow here uses it yet. Check GitHub's docs for it before slice 2.
- `AGENTS.md` has 237 bytes free for both slices' lines together.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-1m5wvs | #121 |
| 2   | in review | claude/project-thread-r3eai2 |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: none, every slice is built. After slice 2 merges, run AC-6 (the live procedure in the spec), record it there, remove its row in `docs/setup.md`, and set the spec and its index row to `implemented`.

Read: the spec and `.github/workflows/pr-conflicts.yml`.

Lessons:

- GitHub documents `queue: max`: up to 100 runs wait, and it can't be combined with `cancel-in-progress: true`.
- Slice 2's own PR runs `main`'s script, so it shows only the notice. The first real run is the next PR event after the merge.
- The step that looks for `--all` in `main`'s script does nothing once slice 2 is on `main`. It can go in a later change.
- The conflict comment and the CI review come from the same bot login. `pr-review.yml` counts that bot's comments to prove a review was posted, so it now ignores the conflict marker. A new bot comment needs the same.
- `AGENTS.md` has 31 bytes left under its cap. The next addition needs a trim first.
