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
- The leftovers from slice 1 (listed in this file at #107).

**Answers:** as in the spec's Decisions. Slice 2 edits two specs, so `pnpm slice:size` exits 1; Sam approved that one exception.

**Risks:** slice 1 is estimated at 390 core lines (target 400, cap 600). Between the two merges `open-pr` still watches CI, which is today's behaviour. Both slices change `.claude/` and `packages/harness/`, so the agent can't queue them unless Sam asks. `watch-dashboard` and `agent-queue` are partly built with no handoff: the next session on each writes one and asks for approval of the plan for the remaining slices.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-kzl6f1 | #107 |
| 2   | in review | claude/project-thread-fmui71 |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. Once slice 2's PR has merged, two things are left, each in its own session:

- **AC-6, live check:** start line: `Build slice 4 of docs/specs/watch-dashboard.md`, then the next slice in another new session, with nothing but the start line. `watch-dashboard` has no handoff yet, so the first of those sessions plans the remaining slices and asks for approval once. Record the result in the spec, set it to `implemented`, and remove its row from `docs/setup.md`.
- **Two one-line doc fixes,** left out because Sam's two-spec exception covers only `pr-loop`. Each needs its own PR: `docs/specs/learning-loop.md`, "The `retro` skill" (the retro also checks `docs/setup.md`), and `docs/specs/guardrails.md`, "No production credentials" ("stay on" should agree with the real state in `docs/setup.md`).

Read: the spec (AC-6 and Live procedure results) and `docs/setup.md`.

Lessons:

- `section()` in `specs.ts` ends at the next `#` or `##` heading, so keep a handoff's plan on `###` headings or lower.
- Tests cite `open-pr` steps by number (1, 2 and 6). Change the steps in place, without renumbering.
- `AGENTS.md` is about 27,300 bytes. #84 will cap it at 27,500, so that port has to trim first.
