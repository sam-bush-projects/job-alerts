---
spec: none
---

# worktree-check: handoff

## Next session

Start line: `Fix pnpm check in a git worktree`, in a new session from latest `main`.

Now: branch none, nothing uncommitted, last `pnpm check` fails in a linked worktree, next action: make `pr-loop.test.ts` AC-2 pass where `.git` is a file.

Read: `missingPaths()` and `pr-loop.test.ts` AC-2.

Lessons:

- Found by the `usage-handoff` AC-6 run on 2027-01-01, and seen again in a cloud container. `open-pr` names `.git/config`, and AC-2 wants every path that a skill names to exist. In a linked worktree `.git` is a file, so the check, and with it the pre-commit hook, fails there. `AGENTS.md` asks for one worktree per session.
- Also open, from `usage-handoff` slice 1: a window counts as already warned only when `resets_at` is exactly the same, so a reset time that shifts by a second would warn again. Not seen so far.
