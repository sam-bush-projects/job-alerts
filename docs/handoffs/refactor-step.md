---
spec: docs/specs/refactor-step.md
---

# refactor-step: handoff

## Plan

Spec approved 2026-12-25 by Sam. Sam said on 2026-12-25, for this project's cloud threads, to ask about specs only, so the building thread reviewed this plan itself. `AGENTS.md` still asks for a human's approval of plans; changing that needs its own spec. One slice, one PR, which also holds the spec.

### Tests first

| Criterion | Test                                                                                                                                                                               |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1      | `packages/harness/src/refactor-step.test.ts` (new). `refactorer` also joins the lists in `agents.test.ts`, `guardrails.test.ts` (`'40'`) and `models.test.ts`.                     |
| AC-2      | `refactor-step.test.ts`: the Inputs, Steps and Never sections of `refactorer.md`.                                                                                                  |
| AC-3      | `refactor-step.test.ts`: the order in `implement-spec` and in the `AGENTS.md` Subagents list, and the text of the refactor step. The agent order in `vertical-slices.test.ts` too. |
| AC-4      | Live, after merge: the next slice built with `/implement-spec`.                                                                                                                    |

No assertion is removed.

### Then the change

1. `.claude/agents/refactorer.md` (new): Inputs, Steps, Never, Output. It points to `AGENTS.md`, as `subagents` AC-6 asks of every agent.
2. `.claude/skills/implement-spec/SKILL.md`: a new step 8. Later steps move down one, and so do the references to them. Never, Stop and Report follow.
3. `AGENTS.md`: Subagents and the turns line in Limits, with no net new line and at most 82 new bytes.
4. `docs/models.md`, `README.md`, the "Subagents" row in `job-notification-app-project-plan.md` and `packages/harness/AGENTS.md`.
5. `docs/setup.md` (the AC-4 row), the spec index, this file and the ai-bootstrap #93 row in `docs/template-sync.md`.

### Slice 2: `pnpm refactor:check` (AC-5 to AC-7)

Spec change approved 2026-12-26 by Sam; the building thread reviewed this plan itself.

| Criterion  | Test                                                                                                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-5, AC-6 | `packages/harness/src/refactor-check.test.ts` (new): `src/bin/refactor-check.ts` as a child process, in temp SHA-256 git repos.                                             |
| AC-7       | `refactor-step.test.ts`: `implement-spec` step 8, `open-pr` step 6 and the `package.json` script. The own-limits pattern in `pr-queue-rules.test.ts` allows the new script. |

1. `packages/harness/src/refactor-check.ts` exports `refactorCheck(args, cwd)`, which returns `stdout`, `stderr` and `code`, as `sliceSize()` does; `src/bin/refactor-check.ts` runs it. It reuses `snapshotTree()` from `.claude/hooks/review-record.ts` and drops `GIT_*` variables.
2. `package.json` script, `.github/security-paths.txt`, `implement-spec` step 8, `open-pr` step 6.
3. `AGENTS.md` (17,995 of 18,000 bytes: trim first), `packages/harness/AGENTS.md`, the ai-bootstrap #95 row in `docs/template-sync.md` (`pending` until slice 3).
4. Run the `refactorer` on this slice, and record AC-4 in the spec.

### Slice 3: `--undo` and the `Refactor:` line (AC-8, AC-9, new thread)

1. Tests first: AC-8 in `refactor-check.test.ts`, AC-9 in `refactor-step.test.ts`. The AC-3 tests that look for a copy change to the snapshot.
2. `--undo <tree>`: restore changed `.gitignore` files first, so that an ignored file never looks added, and remove nothing if a restore fails. Leave the index alone. Compare the hash at the end.
3. `implement-spec` step 8 uses `--undo` in place of the copy, and says to restore a file under `.claude/` with Write. The `Refactor:` line in `open-pr` and the PR template.
4. Set the ai-bootstrap #95 row to `adapted`.

### Risks

- The tests prove what the skill says, not how an agent behaves. AC-4 covers that.
- `docs/specs/subagents.md` still says four agents, because a PR touches one spec.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-ty9um9 | #156 |
| 2   | merged    | claude/project-thread-8l7odd | #163 |
| 3   | in review | claude/project-thread-ewbzwi |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. Nothing is left for this spec once slice 3 merges.

Lessons:

- `AGENTS.md` is a few bytes under its 18,000-byte cap and at 199 lines: trim it before you add to it.
- In `implement-spec` step 8, no colon may stand between "If the check fails" and the word "undo": the AC-3 test's pattern stops at one.
- `--undo` refuses to put a file back when an ignored file is in the way (for example, in a folder that took the file's name). It names the path, exits 2 and removes nothing.
- In a cloud thread with several repos checked out, agents with the same name collide. Name this repo's agent file in the prompt.
