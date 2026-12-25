# Human setup ledger

Every step only a human can do, in one place. An agent never does these steps. It gives the command, and once the human has run it, checks the result with the Verify command and updates this file.

- A PR that needs a new human step, or leaves a live procedure for after merge, adds a row here as well as listing it under Risks.
- State is as last verified. Update the date when you check. "Not checked" means nobody has recorded a check.
- Never write a secret, token or password here. Name it only.

## Repository settings

Last verified 2026-12-24 against `sam-bush-projects/job-alerts`, with read-only `gh api` calls. `gh secret list` needs a `gh` signed in on your machine: cloud threads are refused.

| Step                                                    | Command (human)                                                                                                                                                                              | Verify (anyone)                                                                                                                                                                                                                                                                                                                    | State                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Secret scanning and push protection                     | `gh api -X PATCH repos/sam-bush-projects/job-alerts -f "security_and_analysis[secret_scanning][status]=enabled" -f "security_and_analysis[secret_scanning_push_protection][status]=enabled"` | `gh api repos/sam-bush-projects/job-alerts --jq .security_and_analysis` shows both `enabled`                                                                                                                                                                                                                                       | **not done**: both `disabled`                    |
| `main` ruleset                                          | Settings → Rules → "Main Branch Protections" (no ruleset file in this repo)                                                                                                                  | `gh api repos/sam-bush-projects/job-alerts/rulesets/28761361 --jq '[.rules[].type]'` lists `deletion`, `non_fast_forward`, `required_signatures`, `required_status_checks`, `code_scanning`, `code_quality`, `copilot_code_review` and `merge_queue`. The required checks are `check`, `e2e`, `integration` and `migration-review` | done; organization admins can bypass it          |
| Auto-merge allowed (`pnpm pr:queue` needs it)           | `gh api -X PATCH repos/sam-bush-projects/job-alerts -F allow_auto_merge=true`                                                                                                                | `gh api repos/sam-bush-projects/job-alerts --jq .allow_auto_merge` prints `true`                                                                                                                                                                                                                                                   | done                                             |
| CodeQL default setup (the ruleset requires its results) | Settings → Code security → CodeQL analysis → Default. Change the languages when a PR adds or removes one                                                                                     | `gh api repos/sam-bush-projects/job-alerts/code-scanning/default-setup --jq .state` prints `configured`                                                                                                                                                                                                                            | done 2026-12-22                                  |
| `migration-reviewed` label                              | `gh label create migration-reviewed -R sam-bush-projects/job-alerts`                                                                                                                         | `gh api repos/sam-bush-projects/job-alerts/labels/migration-reviewed --jq .name` prints it                                                                                                                                                                                                                                         | done                                             |
| `template-sync` label                                   | `gh label create template-sync -R sam-bush-projects/job-alerts`                                                                                                                              | `gh api repos/sam-bush-projects/job-alerts/labels/template-sync --jq .name` prints it                                                                                                                                                                                                                                              | done                                             |
| Claude token for the CI reviewer                        | `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R sam-bush-projects/job-alerts` and paste the token                                                                       | `gh secret list -R sam-bush-projects/job-alerts` names it, and the newest `PR review` runs post a comment                                                                                                                                                                                                                          | done: the review of PR #103 passed on 2026-12-24 |

## Machines and sessions

Each machine that runs Claude Code in this repository needs these, so check them there.

| Step                               | Command (human)                                                                                                  | Verify                                           | State                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| Sandbox dependencies (Linux, WSL2) | `sudo apt-get install bubblewrap socat`                                                                          | `command -v bwrap socat` prints both paths       | check on each machine                                           |
| `github` MCP token                 | `read -rs GITHUB_MCP_TOKEN && export GITHUB_MCP_TOKEN` in the shell that starts Claude Code (token scope: below) | `/mcp` in Claude Code shows `github` connected   | done 2026-12-06 on Sam's machine; each new shell needs it again |
| `postgres` MCP role                | `docker compose up -d --wait`, then `pnpm db:readonly-role`                                                      | `/mcp` in Claude Code shows `postgres` connected | done 2026-12-06 on Sam's machine                                |
| Dependencies in a new worktree     | `pnpm install` from your own terminal (the sandbox can't run it)                                                 | `pnpm check` starts                              | every new worktree                                              |

The MCP servers are in `.mcp.json` (spec: `docs/specs/connected-tools.md`). Approve them once per person in `/mcp`.

- `github`: the token is fine-grained and read-only, for this repository only, and the server gets `X-MCP-Readonly: true` and a toolset limit. Export `GITHUB_MCP_TOKEN` in your own shell; never put it in a file, including `~/.bashrc`, and keep it out of shell history (use `read -rs`, as in the table).
- `postgres`: read-only two ways: the server runs in restricted mode, and it connects as a SELECT-only role. `pnpm db:readonly-role` is idempotent and accepts local URLs only. Override the connection with `MCP_DATABASE_URI`.
- `playwright`: headless, throwaway profile, limited to `localhost` and `127.0.0.1` origins (not a security boundary). Serve the page locally first.
- Sentry comes with the Observability row, once the apps send errors. There is no `sentry` entry yet.

## Deploy

The commands and checks are in [`deploy/k8s/README.md`](../deploy/k8s/README.md). Nobody has recorded a deploy yet.

| Step                                                                         | Where                        | State       |
| ---------------------------------------------------------------------------- | ---------------------------- | ----------- |
| Make the two GHCR packages public, or add a pull secret                      | Images; First deploy, step 1 | not checked |
| Point `jobs.samuelbush.me` at the Ingress controller, with TLS               | API                          | not checked |
| Postgres 18 or later and Redis with `noeviction`, reachable from the cluster | Prerequisites                | not checked |
| Verify `alerts.samuelbush.me` in Resend and create an API key                | Prerequisites                | not checked |
| First deploy: namespace, Secret, migrations, apps                            | First deploy                 | not run     |

## Pending live procedures

A spec stays `approved` until these are recorded in it. This lists shipped slices only. "Pending since" is the UTC date the procedure could first run, usually the merge. When you run one, write the date, command and result in the spec, then remove its row here in the same PR.

| Spec                     | Criterion   | Needs                                                                                                                               | Pending since | State                                                                                     |
| ------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------- |
| `agent-commits`          | AC-5        | `pnpm retro:collect` where `gh` is signed in, after an agent PR without trailers merged                                             | 2026-12-17    | pending                                                                                   |
| `pre-push-review`        | AC-10       | A local Claude Code session with the hooks loaded, on a scratch branch                                                              | 2026-12-17    | pending                                                                                   |
| `vertical-slices`        | AC-13       | `pnpm retro:collect --since 2026-12-17` where `gh` is signed in                                                                     | 2026-12-22    | pending                                                                                   |
| `review-assignment`      | AC-5        | `gh api repos/sam-bush-projects/job-alerts/codeowners/errors --jq '.errors \| length'`, and an agent PR with no requested reviewers | 2026-12-23    | seen passing 2026-12-24 (0 errors; #99 and #101 request nobody); not recorded in the spec |
| `kubernetes-deploy`      | AC-9, AC-10 | The first deploy (above), then the two checks in `deploy/k8s/README.md`                                                             | 2026-12-23    | pending                                                                                   |
| `watch-management`       | AC-23       | A real Resend key and sending domain in `.env` on your machine, and a page that lists a new job                                     | 2026-12-13    | pending                                                                                   |
| `session-per-slice`      | AC-6        | The next spec with two or more open slices, each slice built in a new session started with only the handoff's start line            | 2026-12-24    | pending                                                                                   |
| `merge-main-before-push` | AC-5        | A local Claude Code session with the hooks loaded, on a scratch branch from `origin/main~1`                                         | 2026-12-24    | pending                                                                                   |
