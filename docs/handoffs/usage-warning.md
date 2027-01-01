---
spec: none
---

# usage-warning: handoff

## Next session

Start line: `Stop usage-watch from warning twice when the reset time shifts`, in a new session from latest `main`.

Now: branch none, nothing uncommitted, last `pnpm check` passes, next action: only if a second warning is seen, let `usage-watch` treat reset times a few seconds apart as the same window.

Read: `.claude/hooks/usage-watch.ts`.

Lessons:

- From `usage-handoff` slice 1: a window counts as already warned only when `resets_at` is exactly the same, so a reset time that shifts by a second would warn again. Not seen so far.
