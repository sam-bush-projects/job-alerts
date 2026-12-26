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

### Risks

- The tests prove what the skill says, not how an agent behaves. AC-4 covers that.
- `docs/specs/subagents.md` still says four agents, because a PR touches one spec.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | in review | claude/project-thread-ty9um9 | #156 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-4 of docs/specs/refactor-step.md`, in the session that builds the next slice of any spec, after slice 1 merges. No slice is left to build here.

Read: AC-4 in the spec, and its row in `docs/setup.md`. The template's slice 2 (a command that proves no test changed and undoes a failed refactor) is ported later as new criteria, once it merges there.

Lessons:

- `AGENTS.md` is a few bytes under its 18,000-byte cap: trim it before you add to it.
- The `refactorer` was skipped for this slice, because it changes no source file (tests, docs and agent text only).
