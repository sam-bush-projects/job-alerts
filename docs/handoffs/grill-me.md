---
spec: docs/specs/grill-me.md
---

# grill-me: handoff

## Plan

Approved 2026-12-25 by Sam, with the spec. Answers: as in the spec's Decisions. One slice, one PR, which also holds the spec.

### Tests first

| Criterion | Test                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1      | `packages/harness/src/skills.test.ts`: `grill-me` joins the expected list (seven skills become eight). `grill-me.test.ts`: the `AGENTS.md` Skills section names it. |
| AC-2      | `packages/harness/src/grill-me.test.ts` (new): the interview rules in Steps, and what Never forbids.                                                                |
| AC-3      | Same file: the brief template's status and nine sections, and the uncommitted-file note.                                                                            |
| AC-4      | Same file: `write-spec` uses only an agreed brief and works without one; the README names `/grill-me`.                                                              |
| AC-5      | Live, after merge: a human runs `/grill-me <idea>` and the result goes in the spec.                                                                                 |

### Then the change

1. `docs/briefs/_template.md` (new).
2. `.claude/skills/grill-me/SKILL.md` (new), adapted from the template.
3. `.claude/skills/write-spec/SKILL.md`: additions inside steps 1, 2 and 10. No step is renumbered, because other tests check step numbers.
4. `AGENTS.md`: one line in Skills (242 bytes and one line free). `README.md`: the "Spec first" step.
5. `packages/harness/AGENTS.md`, `docs/setup.md` (the AC-5 row), the spec index, `docs/handoffs/grill-me.md` and the ai-bootstrap #90 row in `docs/template-sync.md`.

### Risks

- About 400 core lines, at the target and under the 600 cap.
- The tests prove what the skill says, not how an agent behaves. AC-5 covers that.
- It changes `.claude/` and `packages/harness/`, so I may queue the PR only if Sam asks.
- "Fix vulnerable packages in job-alerts" and the sign-in thread may merge first. I merge `main` before the push.

### Slice 2

Ports ai-bootstrap #152. Reviewed 2026-12-30 by the main session. AC-6, AC-7 and AC-8 are proved in `packages/harness/src/grill-me.test.ts`; AC-9 is live, after merge.

- **`write-spec` step 1** (AC-6): sub-bullets under step 1, no step renumbered. Replace "suggest `grill-me` once" with the new-idea rule in the spec's words (What counts as a new idea), the plan-row rule included. Keep a sentence with "no agreed brief" and "work from the request" (AC-4).
- **`grill-me`** (AC-7): the description gains "brings a new idea". Step 2: a clear idea still gets the restatement, one short round and the final question. Step 12: go back to `write-spec` when it started the interview; otherwise offer it, as today. Step 8: a skip writes no brief.
- **Docs** (AC-8): the `grill-me` text in `AGENTS.md` Skills (52 bytes left under the cap, no new line); the README's "Spec first" step; `docs/setup.md` row for AC-9; the spec index; the #152 row in `docs/template-sync.md`.
- Left out: the template's bootstrap prompt (template-only).

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-fezy6r` | #144 |
| 2   | in review | `claude/project-thread-wtxw5h` |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-5 and AC-9 of docs/specs/grill-me.md`, in a new session from latest `main`, after slice 2 merges. No slice is left to build.

Now: branch `claude/project-thread-wtxw5h`, slice 2 in review; next action: after it merges, run the AC-5 and AC-9 live procedures, record them, set the spec to `implemented` and delete this handoff.

Read: AC-5 and AC-9 in the spec, and their rows in `docs/setup.md`.

Lessons: `packages/harness/src/grill-me.test.ts` checks skill text one sentence at a time, so keep each rule in one sentence.
