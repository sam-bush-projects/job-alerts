---
spec: docs/specs/agent-queue.md
---

# agent-queue: handoff

## Plan

Slice 4, approved 2026-12-24 by Sam in full, follow-ups included. Slices 1 to 3 were planned outside the repo.

### Hook (`.claude/hooks/guard-merge.ts`)

- Deny `gh api` calls that name `enqueuePullRequest`, and any method on a `…/pulls/<n>/ccr/auto_merge` path. `DELETE` too: taking a PR out of the queue is a human step.
- Deny `gh pr --squash 3 merge`, `gh pr -s 3 merge` and `gh --squash 3 pr merge`. `gh` skips the word after a flag it doesn't know (`-x`, or `--word` without `=`) when it looks for the command name. Check both that reading and today's, for merging, approving and the label, so nothing denied today passes.
- New reason for merging, auto-merge and queueing: "merging is a human step; see AGENTS.md Pull requests. To queue a PR these rules allow, run `pnpm pr:queue <n>`. Never merge or queue a PR any other way." The approve, push and label reasons don't change.
- Known gaps stay: a query read from a file (`-F query=@file`, `--input`).

### Follow-ups in the same PR

1. The own-limits list (spec Behaviour, `open-pr` step 6) gains the `format:check`, `lint`, `typecheck` and `test` scripts, and `eslint.config.js`, `vitest.config.ts`, `vitest.workspace-projects.ts`, `tsconfig.json` and `tsconfig.base.json`.
2. `pr-loop.md`: step 5 points to `agent-queue`, and the merge guard list names the new denials. Sam approved touching two specs in one PR.
3. `.claude/settings.json` `ask` rules: `Bash(pnpm run pr:queue:*)` and `Bash(node packages/harness/src/bin/pr-queue.ts:*)`.
4. `pr-queue.ts`: when the queue rule names no merge method, exit 2 with only that reason, without "check the PR page", because nothing was sent.

### AC to test

| AC                       | Proof                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| AC-6                     | `packages/harness/src/pr-queue-rules.test.ts`, running the hook as `pr-loop.test.ts` does             |
| AC-5 (list, `ask` rules) | the list and settings tests in the same file, extended                                                |
| AC-4 (error text)        | one case in `packages/harness/src/pr-queue.test.ts`                                                   |
| AC-7                     | live: #99 queued from a cloud thread; then `pnpm pr:queue` on this slice's own PR while it is a draft |

`pr-loop.test.ts` and `guardrails.test.ts` stay as they are and must pass.

### Docs

`AGENTS.md` (the `guard-merge` line; the file stays under 27,500 bytes), `packages/harness/AGENTS.md`, the spec's Decisions, slice 1 to `merged` in `docs/handoffs/context-budget.md`. Once the PR is an open draft: the AC-7 record, spec and index to `implemented`, the AC-7 row out of `docs/setup.md`, the #82 row in `docs/template-sync.md`.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-xcvwju | #94  |
| 2   | merged    | claude/project-thread-0awb8h | #99  |
| 3   | merged    | claude/project-thread-sxfica | #101 |
| 4   | in review | claude/project-thread-m0xkgj |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built once slice 4 merges. Next: `Build slice 2 of docs/specs/context-budget.md`, in a new session (issue #89).

Read: `docs/handoffs/context-budget.md`.

Lessons:

- `gh <command> --help` shows how `gh` reads odd flag orders without running anything.
