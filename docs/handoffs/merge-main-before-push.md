---
spec: docs/specs/merge-main-before-push.md
---

# merge-main-before-push: handoff

## Plan

Approved 2026-12-24 by Sam. Answers: as in the spec's Decisions.

### Files, in order

1. `packages/harness/src/review-gate.test.ts` (tests): `makeRepo` sets `refs/remotes/origin/main` at the first commit, so the existing cases keep passing. New `describe('merge-main-before-push')` for AC-1 to AC-3.
2. `packages/harness/src/merge-main-before-push.test.ts` (new tests): AC-4, reads `open-pr` and `AGENTS.md`.
3. `.claude/hooks/review-gate.ts`: the ancestor check, for every source, before the review-record check. Exit 1 denies as behind; anything else throws, so it is denied as a git error.
4. `.claude/skills/open-pr/SKILL.md`: the fetch and merge inside step 2 and in "Fixing an open PR", the conflict and stacked-slice rules, one "Stop and report if" line. No renumbering.
5. `AGENTS.md`: the `review-gate` line. Keep the file at or under 27,500 bytes (27,344 now; #84 will cap it there).
6. `packages/harness/AGENTS.md`: spec path and test map. `docs/setup.md`: pending row for AC-5.
7. `docs/handoffs/merge-main-before-push.md`: this plan and the slice state.
8. `docs/template-sync.md`: row for template #42 (`pending`, then `adapted` once the PR has a number).
9. Leftovers from PR 108: the ledger's #55 row to `adapted`, `#108`; slice 2 in `docs/handoffs/session-per-slice.md` to `merged`, `#108`.

### AC to test

| AC               | Proof                                                 |
| ---------------- | ----------------------------------------------------- |
| AC-1, AC-2, AC-3 | `packages/harness/src/review-gate.test.ts`            |
| AC-4             | `packages/harness/src/merge-main-before-push.test.ts` |
| AC-5             | Live check on Sam's machine after merge               |

### Risks

- About 390 core lines, spec included (target 400, cap 600).
- It changes `.claude/` and `packages/harness/`, so the agent can't queue the PR unless Sam asks.
- When `main` moves between the review and the push, the slice needs a second review. That is the cost of the rule.
- Cloud threads don't load the hooks, so there only the `open-pr` steps apply.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | in review | claude/project-thread-g99kr3 | #110 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. Once the PR has merged, two things are left:

- **AC-5, live check:** Sam runs it on their machine (the steps are in the spec). Record the result in the spec, set the spec and its index row to `implemented`, and remove its row from `docs/setup.md`.
- **Next port:** #84 (the `AGENTS.md` size cap), in a new session. It sets this slice's row to `merged` with its PR.

Lessons:

- `skills.test.ts` reads a backticked `origin/main` in a skill as a repo path. Write "main" or put the ref inside a full command.
- `git stash` failed in this cloud thread ("Cannot save the current status"; cause not found). Merge `main` before writing files, or after the commit.
