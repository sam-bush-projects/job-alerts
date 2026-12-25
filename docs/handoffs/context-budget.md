---
spec: docs/specs/context-budget.md
---

# context-budget: handoff

## Plan

Approved 2026-12-24 by Sam. Answers: as in the spec's Decisions. The plan below covers slice 1, then slice 2. Slice 3 plans its own files first and gets them approved.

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

### Slice 2 plan

Approved 2026-12-24 by Sam.

#### What moves

Tried out: `AGENTS.md` goes from 26,859 to 22,639 bytes (cap 23,000, so 361 bytes free).

- **Stays in `AGENTS.md`**, because every session needs it: one line per hook, what the sandbox allows, no production credentials, the migration label rule, the git recipes for the sandbox, the `review-gate` unlock.
- **`.claude/rules/hooks.md`** (new) gets the rest of Hooks: the exact forms each guard denies and allows, how to push past `review-gate` properly, the launcher, what to do when a hook can't find Node. Loads when a session touches `.claude/hooks/**`, `.claude/settings.json` or the hook tests.
- **`.claude/rules/guardrails.md`** (new) gets the rest of Guardrails: the sandbox packages, excluded commands, `allow`/`ask`/`deny` rules, hidden credentials, how `migration-review` works, the `pr:queue` known gaps, the CI reviewer's sandbox exception, `strictAllowlist`. Loads for `.claude/settings.json`, the `pr-review` and `migration-review` workflows, `.github/scripts/migration-review.sh`, `packages/db/migrations/**`, `pr-queue.ts` and the guardrails test.

No rule is dropped. Text moves as it is, except the short lines left behind.

#### Files, in order

1. `packages/harness/src/context-budget.test.ts` (red): AC-4, with temp git repos and this repo.
2. `packages/harness/src/context-budget.ts`: the rule-file check. `paths:` read with `yaml` (already a dev dependency), globs matched with Node's `matchesGlob` against `git ls-files`. The re-read pattern also catches "root `AGENTS.md`" (nit from slice 1).
3. The two rule files, then `AGENTS.md` with the `AGENTS.md size` row at `23000`.
4. `packages/harness/src/pr-queue-rules.test.ts`: one agent-queue AC-5 test looks for the `pr:queue` known gaps in `AGENTS.md` Guardrails. Point it at `.claude/rules/guardrails.md`, same assertions. The spec's Decisions allow this; listed under the PR's Risks. No other existing test should need a change.
5. Docs: `packages/harness/AGENTS.md`, `docs/setup.md` (row for the AC-5 live check), `docs/handoffs/context-budget.md`, slice 4 to `merged` in `docs/handoffs/agent-queue.md`.
6. `docs/template-sync.md`: row for template #74, `pending`, then `adapted` once the PR has a number. Skip row for the template PR of issue #115 (a record of its own live check).

#### AC to test

| AC   | Proof                                         |
| ---- | --------------------------------------------- |
| AC-4 | `packages/harness/src/context-budget.test.ts` |
| AC-5 | live procedure after merge                    |

#### Differences from the template

- No `settings.json` or `guardrails.ts` change: the template's were for the auto-compaction settings, which it removed again.
- Two rule files, not three: the pull request detail is slice 3 (#114).

#### Risks

- About 340 core lines (target 400, cap 600).
- Cloud threads may not load rule files the same way as a local session. AC-5 checks it; `AGENTS.md` names each file and when to read it, so an agent can also read it by hand.
- It changes `.claude/` and `packages/harness/`, so the agent can't queue the PR unless Sam asks.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-42sske | #117 |
| 2   | in review   | claude/project-thread-1bvy80 | #119 |
| 3   | not started |                              |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 3 of docs/specs/context-budget.md`, in a new session, after slice 2 has merged. Issue #114, template PR 86.

Read: the spec, this file, and the template's `.claude/rules/pr.md`.

Lessons:

- Slice 3 has no file plan yet: plan it and get it approved first. `AGENTS.md` is about 22,800 bytes and 238 lines; the targets are 18,000 bytes and under 200 lines.
- Pull requests, Connected tools and Architecture map have their own tests (`pr-loop`, `pr-queue-rules`, `review-assignment`, `mcp`, `session-per-slice`). The spec's Decisions allow pointing those at the new file.
- Prettier pads table cells to the widest one, so one long cell in the Limits table costs bytes on every row.
- A rule file loads only when a session touches a file its `paths:` match, so a rule every session needs stays in `AGENTS.md`.
