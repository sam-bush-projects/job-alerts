---
spec: docs/specs/review-assignment.md
---

# review-assignment: handoff

## Plan

Reviewed 2026-12-26 by the main session. Slice 1 merged before handoffs existed; this plans slice 2 only.

**Tests first**, in `packages/harness/src/review-assignment.test.ts`, four tests named `AC-6: …`:

| Test              | Proves                                                                                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Template          | The Reviewer checklist's comment says the agent ticks each item it has checked itself and leaves the rest empty with a short reason; nothing says agents leave the boxes unticked |
| `open-pr` step 3  | The same rule; "Commits are signed" is ticked only after reading GitHub's verified state; the migration item stays empty when the PR has a migration                              |
| Fixing an open PR | "checklist again" comes before the text that marks the PR ready (not before `gh pr ready <n> --undo`, which comes earlier)                                                        |
| Never             | Ticking an item the agent has not checked is forbidden                                                                                                                            |

`section()` in `specs.ts` stops at `#` comments in code blocks, so split `open-pr` on `/^## /m`.

**Then the change:**

1. `.github/pull_request_template.md`: replace only the comment under Reviewer checklist. The heading, the four items and the footer stay.
2. `.claude/skills/open-pr/SKILL.md`, with no new numbered step and no new step 6 bullet, because tests pin both:
   - Step 3, a paragraph after the existing text: tick each item checked, leave the rest empty with a short reason on the same line. Read the signatures after the push and before `gh pr create`, so the body needs no later edit: `gh api 'repos/{owner}/{repo}/compare/main...<branch>' --jq '[.commits[].commit.verification.verified] | length > 0 and all'` prints `true` (a stacked slice: its parent branch instead of `main`). Tick the migration item only when the diff has no migration.
   - "Fixing an open PR": after the push, while the PR is still a draft, go through the list again, untick what no longer holds, and send the body back with the two `gh api` commands at the end of that section. A later edit starts `review-verdicts` again.
   - Never: `Never tick a checklist item you have not checked yourself.`
3. `packages/harness/AGENTS.md`: the test's line names AC-6 and `open-pr`.
4. `docs/template-sync.md`: the #101 row, `pending` first, then `adapted` with the PR number in a second commit. Keep the note within the column width.

Root `AGENTS.md` and `docs/specs/pr-loop.md` don't change.

**Risks:** the PR changes the agents' own limits, so `open-pr` step 6 needs Sam's ask; Sam gave it on 2026-12-26, with the spec's approval. No source file changes, so the `refactorer` is skipped.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `feat/review-assignment`       | #16  |
| 2   | in review | `claude/project-thread-9tr42f` | #175 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. Left: AC-5's result is seen passing in `docs/setup.md` but not recorded in the spec.

Read: the spec's AC-5 and its row in `docs/setup.md`.

Lessons: read GitHub's verified state after the push but before opening the PR, so that the description needs no edit that starts `review-verdicts` again.
