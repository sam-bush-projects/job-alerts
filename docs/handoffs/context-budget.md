---
spec: docs/specs/context-budget.md
---

# context-budget: handoff

## Plan

Approved 2026-12-24 by Sam. Answers: as in the spec's Decisions. It covers slice 1. Slices 2 and 3 each plan their own files first and get them approved.

### Files, in order

1. `packages/harness/src/context-budget.test.ts` (new, red): AC-1 to AC-3, with temp project roots and this repo.
2. `packages/harness/src/context-budget.ts` (new): `checkContextBudget(root)`. Reuses `readLimit` from `specs.ts`; size with `Buffer.byteLength`. No rule-file check yet (slice 2).
3. `AGENTS.md`: the Status section shrinks from 1,294 to about 450 bytes and points at the spec index. New Limits row `AGENTS.md size` = `27500`. Tried out: the file goes from 27,415 to 26,752 bytes, row included.
4. `.claude/agents/`: `planner`, `test-writer`, `implementer` and `reviewer` stop reading root `AGENTS.md`; the line becomes `` `AGENTS.md` (in context): <sections> ``. They still read package `AGENTS.md` files.
5. `.claude/skills/`: the same change to the Read first line of all seven skills.
6. Docs: `packages/harness/AGENTS.md` (spec path, map), the spec index, `docs/handoffs/context-budget.md` (this plan and the slice states).
7. `docs/template-sync.md`: row for template #61, `pending`, then `adapted` once the PR has a number.
8. Leftover from PR 110: slice 1 to `merged` in `docs/handoffs/merge-main-before-push.md`.

### AC to test

| AC               | Proof                                         |
| ---------------- | --------------------------------------------- |
| AC-1, AC-2, AC-3 | `packages/harness/src/context-budget.test.ts` |

### Differences from the template

- The check also catches a list item that starts with `` `AGENTS.md` `` without `(in context)`. That is how the seven skills here do it, and the template's pattern would miss them.
- The Status trim and AC-3 are new: this repo starts 80 bytes under the cap, and Status gets an edit with most features.
- First cap 27,500 (the template began at 33,000). The template's handoff-trigger slice is left out, because Sessions already has it.

### Risks

- About 390 core lines, spec included (target 400, cap 600).
- It changes `.claude/` and `packages/harness/`, so the agent can't queue the PR unless Sam asks.
- Agents rely on `AGENTS.md` being loaded for them. Claude Code's docs say custom subagents load it (checked 2026-12-24); only Explore, Plan and `web-fetch` skip it.
- Ports that land before slice 2 share about 700 free bytes.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-42sske | #117 |
| 2   | not started |                              |      |
| 3   | not started |                              |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/context-budget.md`, in a new session, after slice 1 and the `guard-merge` slice of `agent-queue` have merged. Issue #89, template PR 74.

Read: the spec, this file, and the template's `.claude/rules/hooks.md` and `.claude/rules/guardrails.md`.

Lessons:

- Slice 2 has no file plan yet: plan it and get it approved first.
- The re-read check misses "root `AGENTS.md`" later in a sentence (reviewer nit). Slice 2 can widen the pattern.
- Prettier pads table cells to the widest one, so one long cell in the Limits table costs bytes on every row.
