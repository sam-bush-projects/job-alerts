---
paths:
  - '.claude/hooks/**'
  - '.claude/settings.json'
  - 'packages/harness/src/{hooks,review-gate,merge-main-before-push,usage-handoff}.test.ts'
---

# Hooks

Detail behind the Hooks section of `AGENTS.md`. Claude Code hooks in `.claude/settings.json` run scripts from `.claude/hooks/`. Spec: `docs/specs/hooks.md`.

- `guard-env.ts` (before Read/Edit/Write/NotebookEdit/Grep/Bash): denies any access to `.env` and `.env.*` files, except `.env.example`. This is blocked by design. It covers paths, Grep globs, and Bash commands that name a `.env` file directly or through quoting, brace expansion or a dot-file glob (a Bash word whose file name starts with `.` and contains `*?[{` is denied only if, with braces expanded, it can match a `.env` file name: `.e*` and `.[e]nv` are denied; `.eslint*`, `jq '.jobs[]'` and `--template '{{.number}}'` are allowed). `--env-file` flags are allowed. Any internal error blocks the call (exit 2). It prevents accidents; it is not a security boundary (spec Decision 5).
- `guard-merge.ts` (before Bash): denies `gh pr merge`, auto-merge, `gh pr review --approve`, merge API calls, direct queue calls (`enqueuePullRequest`, `ccr/auto_merge`, any method; the reason names `pnpm pr:queue`), `git push` to `main` or with force flags, adding the `migration-reviewed` label (`--label`/`--add-label` on `gh pr`/`gh issue` create, new (alias of create) or edit, `gh label` create, edit or clone, and `gh api` writes to a `/labels` path; removing it and reading it are allowed), and approving a deployment or changing the `production` environment (`gh api` writes, `DELETE` included, to `…/pending_deployments` or to `…/environments/production` and below it, in any letter case; `gh secret` and `gh variable` `set`, `delete` or `remove` with `-e`/`--env production`; the GraphQL `approveDeployments`, `updateEnvironment` and `deleteEnvironment`; reading both is allowed). Merging, migration review and deploying are human steps.
- `after-edit.ts` (after Edit/Write): formats the file with Prettier, then typechecks the owning package. Type errors come back as `file:line` with the TS code.
- `review-record.ts` (on SubagentStop, `reviewer` only): when the reviewer's verdict is `approve` with no blocking finding, records the working tree's hash in `.claude/reviews/<tree>.json` (ignored by git). Otherwise it warns. It never blocks.
- `review-gate.ts` (before Bash): denies `git push` if the branch is behind the local `origin/main`, or the pushed tree has no passing review. Commit, merge `main`, run the `reviewer` (spec path and base ref only), commit fixes for blocking findings, then push. New content needs a new review; a message-only amend doesn't. Push one branch: `--all`, `--mirror` and `--tags` are denied, deletions are allowed, and `git -C` and `cd` are followed. Any git error denies. Unlock (a human only): start Claude Code with `JOB_ALERTS_REVIEW_GATE=off`; an agent can't set it, because hooks inherit Claude Code's environment. Specs: `pre-push-review`, `merge-main-before-push`.
- `stop-check.ts` (on Stop): if the tree has uncommitted changes, runs `pnpm check`. It blocks the stop once on failure, then allows it with a warning.
- `usage-watch.ts` (on UserPromptSubmit and after every tool): when a usage window in `.claude/usage.json` is at or over the `Usage handoff threshold` (AGENTS.md Limits) and hasn't reset, tells the model to update the handoff and end the session, once per session and window (remembered in `.claude/usage-warned.json`). It fails open. Spec: `docs/specs/usage-handoff.md`.

**Status line.** `statusline.ts` is not a hook, but runs through the same launcher. Claude Code gives the usage percentages only to the status line, so it saves them to `.claude/usage.json` for `usage-watch.ts` and prints them.

**Known gaps of the usage warning.** There is none in cloud threads (they run neither script), on API-key or gateway sessions, in subagents, before the first response, or with a personal status line that replaces this one and doesn't feed `statusline.ts` (`docs/setup.md`). Parallel tool calls can repeat it once.

Each hook runs through `.claude/hooks/run.sh`. Claude Code starts hooks in a bare `/bin/sh` without your shell profile, so the launcher uses `node` from PATH or else finds it through fnm and `.nvmrc`. If a hook can't find Node, the `.env` guard blocks every tool: unlock with `! mv .claude/settings.json .claude/settings.json.off`. For `statusline.ts` and `usage-watch.ts` the launcher exits 0 instead, with its message on stderr: exit 2 on UserPromptSubmit would block every prompt.

Run `/hooks` in Claude Code to see them. To disable one, remove it from `.claude/settings.json` (a human decision).
