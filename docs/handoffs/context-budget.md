---
spec: docs/specs/context-budget.md
---

# context-budget: handoff

## Plan

Approved 2026-12-24 by Sam. Answers: as in the spec's Decisions. The plan below covers slice 1, then slice 2. Slice 3 has its own plan at the end.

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

### Slice 3 plan

Approved 2026-12-24 by Sam.

#### Result

Tried out: `AGENTS.md` goes from 22,969 bytes and 240 lines to about 17,585 bytes and 198 lines. That leaves about 415 bytes and 1 line free.

#### What moves

The spec names Pull requests, Connected tools and Architecture map. Those three save about 2,700 bytes, and the target needs about 5,000, so this plan also shortens other sections.

| Section                                                       | What happens                                                                                                                                                                                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull requests (2,836 → about 1,350)                           | The loop, who queues and merges, "every check finished", draft while fixing, and Risks stay. The merge queue, stacked PRs, CodeQL, SHA-256 checkout, infrastructure failures and the reasons with PR numbers go to a new `.claude/rules/pr.md`. |
| Connected tools (1,322 → about 585)                           | One line per server stays, with the token rule. Token scopes, the `MCP_DATABASE_URI` override and the server limits go to `docs/setup.md`.                                                                                                      |
| Architecture map (1,874 → about 1,430)                        | The dev-only packages share one line. Files you can see with `ls` (Dockerfile, `e2e`, fixtures) go. Dependency rules stay as they are.                                                                                                          |
| Commands                                                      | Tighter spacing. `pnpm lint`, `format`, `typecheck`, `dev:api` and `db:migrate` fold into neighbouring lines. The `docker build` line goes; `deploy/k8s/README.md` gets it if it isn't there.                                                   |
| Conventions                                                   | The worktree and latest-`main` rules are said once, shorter. "Keep changes small" folds into "One slice per PR".                                                                                                                                |
| Limits                                                        | Subagent turns become one sentence above the table: that one long cell padded every row.                                                                                                                                                        |
| Skills, Learning loop                                         | Shorter. Claude Code already loads each skill's description, and the retro steps are in the `retro` skill.                                                                                                                                      |
| Subagents, Sessions, Golden slice, Definition of done, header | Joined lines and a few repeated sentences removed.                                                                                                                                                                                              |

Boundaries doesn't change. No rule is dropped: each one stays, moves, or is already written in the place named above.

`.claude/rules/pr.md` loads when a session touches `.github/**`, `docs/setup.md`, the `open-pr` skill, the `pr-queue` and `pr-conflicts` sources, or the PR tests.

#### Files, in order

1. `packages/harness/src/context-budget.test.ts` (red): AC-6 (cap row at most 18000, under 200 lines, no errors), and that Pull requests names `.claude/rules/pr.md`.
2. `packages/harness/src/pr-queue-rules.test.ts`: one agent-queue AC-5 test reads the queue wording from Pull requests. It will read that section plus `pr.md`, same assertions. In the trial this was the only test the trim broke. Listed under the PR's Risks; the spec's Decisions allow it.
3. `.claude/rules/pr.md` (new), then `AGENTS.md` with the size row at `18000`.
4. `docs/setup.md`: the MCP detail; the `context-budget` AC-5 row goes.
5. `docs/specs/context-budget.md`: record the AC-5 result (seen passing 2026-12-25 UTC in a cloud thread on 79eadee), status `implemented`; the spec index.
6. `docs/handoffs/context-budget.md` (this plan, slice state), `packages/harness/AGENTS.md`, pointers in `docs/retros/README.md` to text that moved.
7. `docs/template-sync.md`: row for template #86, `pending`, then `adapted` once the PR has a number. The PR closes #114.

#### AC to test

| AC   | Proof                                         |
| ---- | --------------------------------------------- |
| AC-6 | `packages/harness/src/context-budget.test.ts` |
| AC-5 | recorded in the spec (already seen passing)   |

No checker code changes.

#### Differences from the template

- The MCP detail goes to `docs/setup.md` as there, but the Architecture map stays a code block, because a test here reads it that way.
- Skills, Commands, Limits and Conventions are also trimmed; the template didn't need that.

#### Risks

- About 350 core lines (target 400, cap 600), mostly moved lines, which count twice.
- Only 1 line is free afterwards, so a new rule has to replace a line or go in a rule file.
- A rule file loads only when a matching file is touched. The queue and merge limits therefore stay in `AGENTS.md` (Boundaries and Pull requests).
- It changes `.claude/`, `packages/harness/` and `AGENTS.md` rules, so the agent can't queue the PR unless Sam asks.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-42sske | #117 |
| 2   | merged    | claude/project-thread-1bvy80 | #119 |
| 3   | in review | claude/project-thread-xmadbk |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: none. Every slice is built, AC-5 is recorded in the spec, and the spec is `implemented`. When slice 3's PR has merged, the next port's PR sets its row to `merged`.

Lessons:

- `AGENTS.md` has 1 line and about 250 bytes left under its caps. A new rule replaces a line, joins one, or goes in a rule file.
- Prettier pads table cells to the widest one, so one long cell in the Limits table costs bytes on every row.
- A rule file loads only when a session touches a file its `paths:` match, so a rule every session needs stays in `AGENTS.md`.
- `git add` a new rule file before `pnpm check` if one of its globs matches only itself: the check reads `git ls-files`.
