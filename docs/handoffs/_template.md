---
spec: docs/specs/<slug>.md
---

# <slug>: handoff

For a task without a spec (a CI fix, a retro), set `spec: none` and keep only Next session.

## Plan

Reviewed YYYY-MM-DD by the main session.

<The reviewed plan for every slice: AC → test map, files in order, risks, and the answers to its questions.>

## Slices

| #   | State       | Branch | PR  |
| --- | ----------- | ------ | --- |
| 1   | not started |        |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice <n> of docs/specs/<slug>.md`, in a new session. Add `from branch <branch>` when the work isn't on `main` yet. If work is uncommitted, add `continue in <worktree path or patch file>`.

Now: branch <name>, uncommitted <files or none>, last `pnpm check` <result>, next action <one step>.

Read: <what to read>.

Lessons: <what this session learned that the next one needs>.
