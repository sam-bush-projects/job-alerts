---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Context budget: a size cap on AGENTS.md

## Problem

Every session and every custom subagent loads root `AGENTS.md` at the start, through `CLAUDE.md`. It is 27,415 bytes (about 7,000 tokens), and a slice runs four subagents, so one slice pays for it about five times. All seven skills and four agents then tell the model to read it again. Nothing stops it growing: most ports add a line. The plan's "Project memory" row (`job-notification-app-project-plan.md`) asks for a short `AGENTS.md`. The template shipped this as its `context-budget` spec (sam-bush-projects/ai-bootstrap#61, #74, #86).

## Scope

**In:**

- A size cap on root `AGENTS.md`: a Limits row, checked in `pnpm check`, lowered slice by slice.
- No skill or agent tells the model to read root `AGENTS.md`, which is already in its context.
- `AGENTS.md` Status points at the spec index and no longer repeats each feature's state.
- Later slices: detail that only some tasks need moves to `.claude/rules/*.md`, which Claude Code loads only when a session touches matching files.

**Out (and where it goes instead):**

- When to hand off: already in `AGENTS.md` Sessions (`session-per-slice`).
- Early auto-compaction settings: not planned. The maintainer decided against them for the template on 2026-12-23.
- Package `AGENTS.md` files: not planned. They don't load at the start of a session.

## Behaviour

`checkContextBudget(root)` in `packages/harness/src/context-budget.ts` returns one message per problem. The harness tests run it on this repo, so `pnpm check` fails on any.

- **Size:** it reads the `AGENTS.md size` row (bytes, a plain integer) from the Limits table with `readLimit`.
  - Over the cap: `context-budget: AGENTS.md is <n> bytes, cap <cap> (AGENTS.md Limits)`.
  - No row: `context-budget: AGENTS.md Limits has no "AGENTS.md size" row`.
- **Re-reads:** in `.claude/skills/*/SKILL.md` and `.claude/agents/*.md`, it reports the file and line of `` Read `AGENTS.md` `` (with or without backticks), and of a list item that starts with `` `AGENTS.md` ``. A line with `(in context)` passes, for example `` `AGENTS.md` (in context): Limits, Boundaries ``. Reading a package's `AGENTS.md` stays allowed.
- **Rule files (slice 2):** each `.claude/rules/*.md` needs a non-empty `paths:` list whose globs match tracked files, and a mention in `AGENTS.md`.

Caps: 27,500 in slice 1, 23,000 in slice 2, 18,000 in slice 3. To add a rule when the file is full, shorten or move another one. Raising the cap is a human decision.

## Acceptance criteria

Test file: `packages/harness/src/context-budget.test.ts` (every automated criterion)

- **AC-1:** Given a temp project whose `AGENTS.md` is larger than its `AGENTS.md size` row, when `checkContextBudget()` runs, then it returns the over-cap message with the size in UTF-8 bytes; at exactly the cap it returns nothing; without the row it returns the missing-row message. On this repo it returns no errors, and the row is at most 27500.
- **AC-2:** Given a skill with `` Read `AGENTS.md` ``, an agent with `Read AGENTS.md` and a skill with a list item that starts with `` `AGENTS.md` ``, when it runs, then it returns one error for each, naming path and line. Lines with `(in context)` and lines that read a package's `AGENTS.md` return none, and neither do this repo's own skills and agents.
- **AC-3:** Given this repo's `AGENTS.md`, then its Status section is at most 700 bytes, names the index in `docs/specs/README.md`, and still says that commands marked _planned_ don't exist yet.
- **AC-4:** Given `.claude/rules/`, when `checkContextBudget()` runs, then a rule file without `paths:`, with a glob that matches no tracked file, or that `AGENTS.md` never names returns an error for each problem. On this repo, the Hooks and Guardrails sections each name their rule file, and the `AGENTS.md size` row is at most 23000.
- **AC-5 (live procedure):** On `main` after slice 2, in a new session, ask Claude to read `.claude/hooks/guard-merge.ts`. The text of the hooks rule file joins the conversation without being asked for. A cloud thread counts. Results recorded below.
- **AC-6:** Given `main` after slice 3, then the `AGENTS.md size` row is at most 18000, `AGENTS.md` has fewer than 200 lines, and `checkContextBudget()` returns no errors.

## Slices

| #   | ACs              | What ships                                                                                                                                                      | Est. core lines |
| --- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the size check in `pnpm check` with a 27,500 cap, no re-reads in skills and agents, and a short Status section that makes room under the cap. | 390             |
| 2   | AC-4, AC-5       | Hooks and Guardrails detail moves to `.claude/rules/`; the cap drops to 23,000 (issue #89).                                                                     | 350             |
| 3   | AC-6             | Pull requests, Connected tools and Architecture map detail moves out; the cap drops to 18,000, under 200 lines (issue #114).                                    | 350             |

## Decisions

Approved by the maintainer on 2026-12-24, with the slice 1 plan and these answers:

- The first cap is 27,500 bytes. The ports that land before slice 2 share the room the Status trim makes.
- The end target is the template's: 18,000 bytes and under 200 lines. If slice 3 can't get there without dropping a rule, it stops and asks.
- Slices 2 and 3 move text that other specs' tests look for in `AGENTS.md`. They may point those tests at the new file, with the criteria unchanged and each changed test listed under the PR's Risks.

## Dependencies

- `vertical-slices` (`readLimit`), `subagents` and `skills` (the files checked), `session-per-slice` (handoffs).
- Slice 2 waits for the `guard-merge` slice of `agent-queue`, which edits the same sections.

## Live procedure results

- **AC-5:** 2026-12-25 UTC, passed. Cloud thread on `main` at 79eadee: reading `.claude/hooks/guard-merge.ts` brought the hooks rule file's text into the conversation unasked (noted in [PR #121](https://github.com/sam-bush-projects/job-alerts/pull/121)).
