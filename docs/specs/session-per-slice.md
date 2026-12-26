---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# One session per slice

## Problem

`implement-spec` loops over every slice of a spec in one session, and keeps the approved plan in that session's scratchpad. So a session's context fills with work that has already merged, and a new session can't pick up where the last one stopped. The maintainer wants short sessions: one per slice or task, each ending at a handoff file that the next session starts from (2026-12-17). This ports the template's `session-per-slice` spec (sam-bush-projects/ai-bootstrap #52 and #55) and extends the "Reusable skills" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- `docs/handoffs/<slug>.md`, one per spec being built: the approved plan, the state of each slice, and what the next session needs. It replaces the scratchpad copy of the plan.
- `checkHandoffs()` in `packages/harness/src/handoffs.ts`, run by `pnpm check`.
- `implement-spec` builds one slice per session. `open-pr` updates the handoff and never waits on CI.
- A `## Sessions` section in `AGENTS.md`, with the template's later rule on when to hand off (ai-bootstrap #70).

**Out (and where it goes instead):**

- A hook that stops a second slice: not planned. A session can't count its own slices reliably. AC-6 shows whether the rule is enough.
- An automatic context limit in `.claude/settings.json`: not planned. The template added one in #70 and removed it in #74.
- Handoffs for specs whose slices have all merged: not planned. Their PRs are the record.
- The template's bootstrap prompt changes (its AC-6): template-only.
- A size cap on `AGENTS.md`: the `context-budget` port (#84).

## Behaviour

**The handoff file** is written from `docs/handoffs/_template.md` and committed with the slice. It has frontmatter `spec: docs/specs/<slug>.md` and three sections:

- **Plan:** `Approved YYYY-MM-DD by <human>.`, the plan for every slice, and the human's answers.
- **Slices:** a table with columns `#`, `State`, `Branch`, `PR`. `State` is `not started`, `in progress`, `in review` or `merged`.
- **Next session:** the exact start line (`Build slice <n> of docs/specs/<slug>.md`), what to read, and what this session learned.

A slice's own PR can't record its merge, so its row says `in review`. The next session checks that the PR merged and sets the row to `merged`. After the last slice the file stays as the record of the build.

**`checkHandoffs(root)`** returns one `handoffs: docs/handoffs/<file>: <problem>` message per problem, and `[]` when there is none. It skips `_template.md`. A file with no frontmatter gives a message, not an exception.

**`implement-spec`:**

- With no handoff, it runs the `planner`, gets the plan approved, writes the handoff and builds the first slice.
- With a handoff, it builds the first `not started` slice from the plan in the file, with no new approval. If the slice needs something the plan doesn't cover, it stops and asks.
- A session that has to end mid-slice sets the row to `in progress` with its branch, and says in **Next session** which step comes next. The next session finishes that slice before it starts another. An `in review` slice whose PR hasn't merged means asking the human.
- A spec that was partly built before this change has no handoff. The next session plans the remaining slices, and writes the merged ones as `merged` with their branch and PR.
- Before the commit it sets the slice's row and writes **Next session**. After the PR is open it gives the human the start line, and never starts another slice.

**When to hand off:** when the slice's PR is open, after the context has been summarized, or when it passes half the window. A session in the middle of a step finishes that step first.

**After the PR is open.** The template ends the session there, and a red check is always a new session's task. Here agents also queue their own PRs once CI passes (`agent-queue`), and only the session or thread that opened a PR may queue it without an ask. So:

- No session polls, watches or sleeps on CI. `open-pr` reports the PR link and the CI state at that moment, then stops.
- **Cloud thread:** GitHub events wake the thread that opened the PR. It may then do three things for that PR only: fix a red check or a blocking finding (the existing limit of 2 rounds), queue it under `open-pr` step 6, and report. It never starts another slice.
- **Local session:** nothing wakes it, so it ends. A red check, or queueing the green PR, is a new session's task that starts from the handoff, the PR and the failing log. That session didn't open the PR, so it queues it only when the human asks.

## Acceptance criteria

Test file: `packages/harness/src/session-per-slice.test.ts`

- **AC-1:** Given the repo, when `checkHandoffs()` runs, then `docs/handoffs/_template.md` and this spec's own handoff exist and it returns `[]`. Given a temp project with a handoff that has no frontmatter, has no `spec:`, names a spec file that doesn't exist, or lacks one of the three sections, then it returns exactly one message, which names the file and the problem. A project with no `docs/handoffs/` returns `[]`.
- **AC-2:** Given the `implement-spec` skill, then its steps read the plan from `docs/handoffs/<slug>.md` with no new approval when the file exists, write that file after the plan is approved when it doesn't, cover a partly built spec, build one slice per session, set the slice's row to `in review` with its branch, write `Next session`, and end the session. Its Never section forbids a second slice in the same session, and it no longer mentions a scratchpad.
- **AC-3:** Given `AGENTS.md`, then a `## Sessions` section says one session per task or slice, that a building session ends at a handoff, that an approved plan isn't approved again, and the three moments to hand off. The Architecture map has a `docs/handoffs` row.
- **AC-4:** Given a temp project whose handoff has slice numbers that differ from the spec's Slices table, a state that isn't one of the four, two rows `in progress`, or an `in review` or `merged` row with no branch, when `checkHandoffs()` runs, then it returns exactly one message naming that problem. A valid table returns `[]`.
- **AC-5:** Given `open-pr` and `AGENTS.md` Sessions, then `open-pr` updates the handoff before the commit, reports the PR link and the CI state and stops, has no `gh pr checks --watch`, and forbids polling or sleeping on CI under Never. Both say what a woken cloud thread may do for its own PR, and that after a local session a red check is a new session's task. The queueing rules that the `agent-queue` AC-5 tests check still pass unchanged.
- **AC-6 (live procedure):** After slice 2 merges, the maintainer has the next spec with two or more open slices built, each slice in a new session started with only the handoff's start line. Expected: the second session builds its slice without being told the plan again, and no session builds two slices or polls CI. Results recorded below.

## Slices

| #   | ACs              | What ships                                                                                                                                                                             | Est. core lines |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the handoff template and its basic check, this spec's own handoff, `implement-spec` with one slice per session, and `AGENTS.md` Sessions. Includes this spec (~110). | 390             |
| 2   | AC-4, AC-5, AC-6 | The slice table rules in the check, `open-pr` without CI watching, and the live check's row in `docs/setup.md`.                                                                        | 220             |

Slice 1 ports ai-bootstrap #52 and slice 2 ports #55. The "never wait on CI" rule ships with slice 2, not slice 1 as in the template, so that `AGENTS.md` and `open-pr` never disagree on `main`.

## Open questions

None.

## Decisions

2026-12-24, by the maintainer, who approved this spec and its plan as written:

1. **After the PR is open:** the split in Behaviour. The cloud thread that opened a PR may fix, queue and report on that PR only; a local session ends. The template's rule, where every red check goes to a new session, was turned down.
2. **`pr-loop` AC-2:** slice 2 may change it, because it requires the `gh pr checks --watch` that this spec removes. Slice 2 then edits two specs, so `pnpm slice:size` exits 1. This approves that one exception.
3. **Where the handoff lives:** `docs/handoffs/<slug>.md`, committed with the slice, so local and cloud sessions both see it.
4. **Plan approval:** once per spec. A new session asks again only when the slice needs something the plan doesn't cover.

- 2026-12-26 (Sam, `approval-rules`): this replaces the plan approval in Decision 4. The main session reviews the plan once, and the end of a slice no longer asks how to go on.

## Dependencies

- `vertical-slices`: the Slices table and the `implement-spec` loop. Its AC-6 test must still pass.
- `agent-queue`: who may queue a PR. Its rules don't change.
- `pr-loop`: its AC-2 and step 3 name `gh pr checks --watch`. Slice 2 changes both, and that test.
- `slice-sizing`, `skills`: the stop list and the skill format.

## Live procedure results

AC-6: not run yet.
