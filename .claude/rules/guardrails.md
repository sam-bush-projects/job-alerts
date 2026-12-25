---
paths:
  - '.claude/settings.json'
  - '.github/workflows/{pr-review,migration-review}.yml'
  - '.github/scripts/migration-review.sh'
  - 'packages/db/migrations/**'
  - 'packages/harness/src/pr-queue.ts'
  - 'packages/harness/src/bin/pr-queue.ts'
  - 'packages/harness/src/guardrails.test.ts'
---

# Guardrails

Detail behind the Guardrails section of `AGENTS.md`: limits that the operating system, Claude Code's permissions and GitHub enforce. Spec: `docs/specs/guardrails.md`.

- **Sandbox:** the Bash sandbox is on in `.claude/settings.json` and fails closed, so a session won't start without its packages. On Linux and WSL2 run `sudo apt-get install bubblewrap socat`. Sandboxed commands write only inside the repo, the temp directory and `~/.local/state/fnm_multishells`, and reach only npm and GitHub hosts; any other host prompts a human.
- **Excluded commands** run outside the sandbox but still go through permissions and hooks: `docker`, `sg docker`, `git push`, `git fetch`, `git pull`, `pnpm install`, `pnpm test:int`, `pnpm test:e2e`, `pnpm db:migrate`, `pnpm db:readonly-role`, `pnpm dev`.
- **Permission rules:** `allow` for routine read and check commands; `ask` for edits to `.claude/settings.json`, `.claude/hooks/**`, `.claude/agents/**`, `.github/workflows/**` and `packages/db/migrations/**`, and for `pnpm pr:queue`, `pnpm run pr:queue` and `node packages/harness/src/bin/pr-queue.ts`; `deny` for `.env` files (not `.env.example`), `gh pr merge` and `drizzle-kit push`. Bypass permissions mode is disabled.
- **No production credentials:** none in the repo, a `.env` file or an agent's shell. Credential variables (`GITHUB_MCP_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`) are hidden from sandboxed commands. A harness test scans tracked files for credential shapes. GitHub secret scanning and push protection must be on; `docs/setup.md` has their state and the command.
- **Migration label:** the required `migration-review` check fails a PR that changes `packages/db/migrations` unless a human added the `migration-reviewed` label after reading the SQL. Agents never add it. The check also fails if an existing migration file is edited or deleted. A push that adds or changes a migration after the label was applied fails the check until a human re-applies the label.
- **Queueing, known gaps** (`pnpm pr:queue`, spec `docs/specs/agent-queue.md`): on the cloud route, a push between the last read and the queue call isn't caught; the `code_quality` rule shows no check run, so GitHub may hold a PR the script reported as `queued`; the script can't read review comments, so the agent checks for blocking findings; it doesn't check the other stops in `open-pr` step 6 either, and cloud threads have no prompt; a stacked PR retargeted to `main` may have no `CodeQL` check, so it is refused until a new push.
- **Git inside the sandbox:** `.git/config` and `.claude/` (settings, hooks, skills, agents) are read-only to Bash.
  - Branch with `git switch --no-track -c <branch> origin/main`, and push with `git push origin <branch>` (no `-u`).
  - `git stash`, a rebase, and a switch to a branch whose `.claude/` files differ all fail halfway. Recover with `git reset -q` then `git restore .`. To set work aside, copy the files to `$TMPDIR`. If a `.claude/` file is in the way, do the other branch's work in a clone under `$TMPDIR`.
  - Stage named files and commit with `git commit -F <file>`. Never use `git commit -a`: it sets `GIT_INDEX_FILE`, which breaks the hooks tests in the pre-commit check.
- **CI reviewer:** runs with the sandbox off (`--settings` in `claude_args`, guardrails Decision 7), because GitHub's runners can't start it. It loads `.claude/` from the base branch, so a change to settings or hooks reaches CI only after it merges.
- **Optional, personal:** to refuse unlisted hosts without asking, set `sandbox.network.strictAllowlist: true` in `~/.claude/settings.json`. Claude Code ignores it in repo settings.
