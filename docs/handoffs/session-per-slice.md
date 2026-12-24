---
spec: docs/specs/session-per-slice.md
---

# session-per-slice: handoff

## Plan

Approved 2026-12-24 by Sam.

Test file for both slices: `packages/harness/src/session-per-slice.test.ts`.

**Slice 1** (AC-1, AC-2, AC-3; the PR closes #80 and #85):

- `packages/harness/src/handoffs.ts`: `checkHandoffs(root)` (frontmatter `spec:` names an existing file; Plan, Slices and Next session sections). No slice table rules.
- `docs/handoffs/_template.md` and this file.
- `implement-spec`: one slice per session, from the plan in the handoff.
- `AGENTS.md`: Sessions section, `docs/handoffs` map row, Subagents and Skills lines. Keep the section about 900 bytes (#84 will cap the file at 27,500).
- `packages/harness/AGENTS.md`, the spec index, and `docs/template-sync.md` rows for #52 (`pending`, then `adapted` once the PR has a number) and #70 (`skipped`).

**Slice 2** (AC-4, AC-5, AC-6; the PR closes #81):

- `handoffs.ts`: slice numbers match the spec's Slices table, only the four states, at most one `in progress`, a branch on `in review` and `merged` rows.
- `open-pr`: update the handoff before the commit; replace the `gh pr checks --watch` step with "report the PR link and CI state, then stop"; say what a woken cloud thread may do; Never poll or sleep on CI. Keep step 6's number and text, which tests and other files point to.
- `AGENTS.md` Sessions: the CI rule. `docs/specs/pr-loop.md` AC-2, its step 3 and its test: drop `--watch`.
- `docs/setup.md`: a pending row for the AC-6 live check.
- The leftovers listed under Next session.

**Answers:** as in the spec's Decisions. Slice 2 edits two specs, so `pnpm slice:size` exits 1; Sam approved that one exception.

**Risks:** slice 1 is estimated at 390 core lines (target 400, cap 600). Between the two merges `open-pr` still watches CI, which is today's behaviour. Both slices change `.claude/` and `packages/harness/`, so the agent can't queue them unless Sam asks. `watch-dashboard` and `agent-queue` are partly built with no handoff: the next session on each writes one and asks for approval of the plan for the remaining slices.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | in review   | claude/project-thread-kzl6f1 | #107 |
| 2   | not started |                              |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/session-per-slice.md`, in a new session, once slice 1's PR has merged.

Read: the spec (AC-4 to AC-6, Behaviour and Decisions), this file, `.claude/skills/open-pr/SKILL.md`, `docs/specs/pr-loop.md` and `packages/harness/src/handoffs.ts`.

Lessons:

- `section()` in `specs.ts` ends at the next `#` or `##` heading, so keep a handoff's plan on `###` headings or lower.
- `vertical-slices` AC-6 and `agent-queue` AC-5 tests lock wording in `implement-spec`: "for each slice", "without asking", "`open-pr` step 6 says whether you may queue it", "only the spec path and the base ref", and a step that stops and asks before the next slice.
- `implement-spec` step 8 updates the handoff before the reviewer runs, so the review covers it. A later edit to the handoff is new content and needs a new review before the push.

Leftovers that go into slice 2's PR:

- `checkHandoffs()`: accept only a `docs/specs/<name>.md` file in `spec:`. Today any existing path passes.
- `open-pr`: its Report mentions the should-fix findings listed under the PR's Risks.
- `open-pr` step 2: skip creating a new branch when the task already started on one.
- `docs/specs/pr-loop.md`, "The loop": the fix steps mark the PR draft while fixing, as `open-pr` "Fixing an open PR" does.
- `docs/specs/learning-loop.md`, "The `retro` skill": the retro also checks `docs/setup.md`.
- `docs/specs/guardrails.md`, "No production credentials": "stay on" for secret scanning and push protection should agree with `docs/setup.md`, which records their real state.

The last two are in other specs. Sam's two-spec exception covers only `pr-loop`, so ask Sam before adding them, or give each its own PR.
