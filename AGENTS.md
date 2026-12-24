# AGENTS.md

Job-alerts: users add career-page URLs with include/exclude keywords; a worker polls the pages, extracts postings, and emails deduplicated alerts for new matching jobs. A dashboard shows watch status and health.

- Product and technical source of truth: `job-notification-app-project-plan.md`.
- Build the **MVP tier only** unless the user or a roadmap gate says otherwise.
- Each package has its own `AGENTS.md`. Read it before you edit that package.

## Status

Bootstrapping. The golden slice (keyword matching, see Golden slice) shows the file structure to copy. The check harness (`docs/specs/fast-feedback.md`), the test tiers (`docs/testing.md`), `packages/shared`, `packages/db` and the worker runtime (`apps/worker`) work. The worker runs `watch-check` and `send-alerts` with the real fetcher, extractor, keyword matching and Resend sender, and queues a check of every due watch each minute. Watches are created with `pnpm watch:add` or the API (`docs/specs/watch-management.md`). `apps/api` serves magic-link sign-in (`/auth/*`, `docs/specs/auth-magic-link.md`), the watch routes (`/watches`, signed in only) and unsubscribe. `apps/web` has the sign-in page and sign-out, lists the signed-in user's watches with their status and times, reloading every minute, and adds watches; editing, pausing and deleting come next (`docs/specs/watch-dashboard.md`). CI builds the images and publishes them to GHCR from `main`; `deploy/k8s` holds the worker and API manifests, the migration Job and the deploy runbook; applying them is a human step, and the manual deploy checks haven't been run yet (`docs/specs/kubernetes-deploy.md`). Commands marked _planned_ don't exist yet. If you need one, say so in your report and don't treat it as passing.

## Commands

Node 26 (from `.nvmrc`) and pnpm (pinned in `packageManager`).

```bash
pnpm install                          # install workspace, set up the pre-commit hook
pnpm check                            # format, lint, typecheck, unit tests (must pass before done)
pnpm format                           # fix formatting
pnpm lint                             # ESLint
pnpm typecheck                        # tsc at root + each package's typecheck script
pnpm test                             # Vitest unit + fixture tiers, all packages (no network)
pnpm test:int                         # Vitest *.int.test.ts against local Postgres + Redis
pnpm exec vitest run <path>           # one test file
pnpm --filter @job-alerts/<pkg> <script>   # run one package's script
docker compose up -d --wait           # local Postgres (host port 5433) + Redis (6379)
pnpm db:generate                      # create a migration from schema changes (no database needed)
pnpm db:migrate                       # apply migrations to DATABASE_URL (local only)
pnpm db:readonly-role                 # create/update the SELECT-only Postgres role for the postgres MCP server (local only)
pnpm fixture:capture <url> <name> <strategy>  # save a live career page as a fixture (live request; check the site's terms first)
pnpm watch:add <email> <url> --include a,b  # create a watch in the local database (--exclude too); a running `pnpm dev` checks it
pnpm retro:collect --since YYYY-MM-DD # summarize merged PRs for the weekly retro (read-only, needs `gh` logged in)
pnpm slice:size [--base <ref>]        # core lines and specs touched vs origin/main; exit 1 over the 600 cap or with two specs
pnpm pr:queue <n> [--repo owner/name] # queue a ready PR: your own once its checks pass, any other only when the human asked for it; exit 1 lists why not, 2 is an error
pnpm template:sync [--open]           # list template PRs not ported here yet (ledger: docs/template-sync.md; needs `gh` logged in; read-only unless --open, which opens an issue for each)
pnpm dev                              # worker, API (port 3001) and web (port 3000) in watch mode
pnpm dev:api                          # only the API, on port 3001 (sign-in, watches, unsubscribe)
docker build --target worker .        # build an image (also: --target api)
pnpm test:e2e                         # Playwright, focused flows only (first: pnpm exec playwright install chromium)
```

Run the narrowest check first (one package, one test file), then `pnpm check`. The pre-commit hook and CI both run `pnpm check`. Don't bypass the hook with `--no-verify`.

A new package needs a `package.json` named `@job-alerts/<name>`, a `tsconfig.json` extending `../../tsconfig.base.json`, and a `typecheck` script (`tsc -p tsconfig.json`). Its `*.test.ts` files are picked up automatically. Run `pnpm install` once after adding it: pnpm checks that `node_modules` matches the workspace before any script runs.

## Architecture map

```text
apps/web        Next.js dashboard (UI only; talks to api over HTTP)
apps/api        Fastify + Zod: auth, watches, keywords, dashboard reads
apps/worker     BullMQ consumer: fetch → extract → diff → match → email
packages/shared Zod schemas, types, queue job payloads, keyword matching rules
packages/db     Drizzle schema, migrations, DB client
packages/test-utils  Dev-only: fixture loader, network guard for tests
packages/harness     Dev-only: tests that check repo config (.claude/agents) and the ESLint dependency rules
packages/retro       Dev-only: summarizes the week's merged PRs through gh for the weekly retro
e2e             Playwright end-to-end tests (*.e2e.ts)
docs/specs      One spec per feature, with acceptance criteria
docs/setup.md   Human setup ledger: each human-only step, how to verify it, pending live procedures
docs/handoffs   One file per spec being built: approved plan, slice states, next session's start line
test-fixtures/careers-pages   Saved HTML/JSON pages for extractor tests
Dockerfile      The api and worker images (targets of one file)
deploy/k8s      Kustomize manifests for Sam's cluster; applying them is a human step
```

Dependency rules:

- Apps may import from `packages/*`. Apps never import from each other.
- `web` never touches the database or Redis directly.
- Only `worker` makes outbound requests to career pages or sends email.
- Web, API and worker deploy independently. A slow or failing career page must never block web or API.
- Shared invariants (keyword matching, watch state transitions, dedup rules) live in domain modules in `packages/shared` or `packages/db`. Slice handlers in `apps/*` call them and never re-implement them.

Stack: Next.js, Tailwind, shadcn/ui · Fastify, Zod · PostgreSQL, Drizzle · BullMQ on Redis · Resend · Vitest, Playwright · Pino, Sentry.

## Golden slice

The reference slice: new features copy its file structure. `checkGoldenSlice()` checks these lines.

- `docs/specs/keyword-matching.md` — spec
- `packages/shared/src/keywords.ts` — domain
- `apps/worker/src/processors.ts` — handler
- `packages/shared/src/keywords.test.ts` — test
- `packages/shared/AGENTS.md` — doc

The handler imports `matchPosting` from `@job-alerts/shared` and passes it to the `watch-check` job.

## Conventions

- **Specs first:** follow `docs/specs/README.md`. Start a spec from `_template.md`, and implement only specs with `status: approved`. Name each test after its criterion (`it('AC-3: …')`).
- **One worktree per session:** each Claude session works in its own git worktree under `.claude/worktrees/` (start with `claude --worktree`, or have the session enter one), never in the shared checkout. Parallel sessions in one checkout share uncommitted files and the current branch, so one session's branch switch or commit can carry another's work. A new worktree has no `node_modules`: run `pnpm install` in it first.
  - Start every task from the latest `main`, before any other work: `git fetch origin main`, branch from `origin/main` (a stacked slice: from the previous slice's branch), then get `pnpm install` run (by the human if you are sandboxed, see below). A stale checkout misses merged hooks and rules, and once it is updated its old `node_modules` no longer matches `package.json`, so the pre-commit check tries to reinstall and fails in the sandbox.
  - The sandbox can't run `pnpm install` there (pnpm's store lock is read-only), and it can't fast-forward a worktree when the change touches `.claude/` (read-only to Bash). Ask the human to run `pnpm install` or `git merge --ff-only origin/main` in the worktree from their own terminal. Don't try workarounds.
- **One slice per PR.** Every spec has a Slices table (`docs/specs/README.md`, Slice rules); a PR ships one slice. Unrelated fixes get their own PR.
- **Keep changes small and focused.** Leave unrelated fixes out.
- **Follow existing patterns.** Where none exists, choose the simplest maintainable TypeScript.
- **Validate inputs** with Zod schemas from `packages/shared`. Don't duplicate them per app.
- **Schema changes go through new migrations** in `packages/db`. Never edit or delete a migration that may have been applied.
- **Tests run offline:** use fixtures and mocks, never live sites or services. A guard fails any unit test that reaches a non-local host. Pick the lowest test tier that proves the criterion: see `docs/testing.md`.
- **Prefer existing tooling** over adding dependencies.
- **Markdown tables:** code that writes text into a table cell escapes `\` first, then `|`.

## Subagents

Spec-driven work uses four subagents in `.claude/agents/` (spec: `docs/specs/subagents.md`). The main session runs them in order. Subagents never start other subagents.

`docs/models.md` sets each agent's model and effort, and the one exception. Pass neither otherwise.

1. **`planner`** (read-only): give it the approved spec path. It returns a plan with an AC → test map. In the MVP phase a human approves the plan.
2. **`test-writer`**: give it the spec path, the slice and the plan. It writes failing `AC-n:` tests and fixtures only.
3. **`implementer`**: give it the spec path, the slice, the plan and the test files. It writes source until `pnpm check` passes. It never edits tests, fixtures or acceptance criteria, and stops to report a test it thinks is wrong.
4. **`reviewer`** (read-only): give it **only** the spec path and the base ref (e.g. `main`). Don't pass a summary, the plan or your reasoning; it reads the diff itself.

The plan is approved once. Steps 2 to 4 then run once per slice, one slice per session (see Sessions), through the `implement-spec` skill.

Send blocking findings back to `implementer` (or `test-writer` for test gaps) and review again. After 2 review rounds that still have blocking findings, stop and ask a human.

## Sessions

Spec: `docs/specs/session-per-slice.md`. Short sessions, one task each.

- One session per task or slice: write a spec, build one slice, run one retro.
- A building session ends at a handoff: `docs/handoffs/<slug>.md` holds the approved plan, the slice states and the `Next session` start line (`pnpm check` checks the file). The next session starts from latest `main` (a stacked slice: the previous slice's branch), reads it and builds. The plan is not approved again.
- Hand off when the slice's PR is open (`open-pr` finishes first), after the context has been summarized, or when it passes half the window. Finish the current step first.
- No session polls, watches or sleeps on CI: report the PR link and CI state, then stop (`open-pr` step 4).
- A cloud thread woken by its PR's events may fix, queue and report on that PR only. After a local session ends, a red check is a new session's task.

## Limits

Every cap on an agent run, in one place (spec: `docs/specs/guardrails.md`).

| Limit                          | Where                                | Value                                                   |
| ------------------------------ | ------------------------------------ | ------------------------------------------------------- |
| Subagent turns                 | `maxTurns` in `.claude/agents/*.md`  | planner 40, test-writer 60, implementer 80, reviewer 50 |
| CI reviewer turns              | `--max-turns` in `pr-review.yml`     | 30                                                      |
| Review rounds                  | `AGENTS.md` Subagents                | 2, then ask a human                                     |
| CI fix rounds                  | `open-pr` skill                      | 2, then ask a human                                     |
| Stop check                     | `stop-check.ts`                      | blocks once                                             |
| CI job time                    | `timeout-minutes`                    | 10 to 15                                                |
| Core lines per slice           | `packages/harness/src/specs.ts`      | 400                                                     |
| Core lines per slice, hard cap | `packages/harness/src/slice-size.ts` | 600                                                     |
| Acceptance criteria per slice  | `packages/harness/src/specs.ts`      | 5                                                       |

When a subagent hits `maxTurns`, its output is marked partial. Treat that as a stop: report and ask before resuming.

## Guardrails

Limits that the operating system, Claude Code's permissions and GitHub enforce (spec: `docs/specs/guardrails.md`).

- **Sandbox:** the Bash sandbox is on in `.claude/settings.json` and fails closed, so a session won't start without its packages. On Linux and WSL2 run `sudo apt-get install bubblewrap socat`. Sandboxed commands write only inside the repo, the temp directory and `~/.local/state/fnm_multishells`, and reach only npm and GitHub hosts; any other host prompts a human.
- **Excluded commands** run outside the sandbox but still go through permissions and hooks: `docker`, `sg docker`, `git push`, `git fetch`, `git pull`, `pnpm install`, `pnpm test:int`, `pnpm test:e2e`, `pnpm db:migrate`, `pnpm db:readonly-role`, `pnpm dev`.
- **Permission rules:** `allow` for routine read and check commands; `ask` for edits to `.claude/settings.json`, `.claude/hooks/**`, `.claude/agents/**`, `.github/workflows/**` and `packages/db/migrations/**`, and for `pnpm pr:queue`; `deny` for `.env` files (not `.env.example`), `gh pr merge` and `drizzle-kit push`. Bypass permissions mode is disabled.
- **No production credentials:** none in the repo, a `.env` file or an agent's shell. Credential variables (`GITHUB_MCP_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`) are hidden from sandboxed commands. A harness test scans tracked files for credential shapes. GitHub secret scanning and push protection must be on; `docs/setup.md` has their state and the command.
- **Migration label:** the required `migration-review` check fails a PR that changes `packages/db/migrations` unless a human added the `migration-reviewed` label after reading the SQL. Agents never add it. The check also fails if an existing migration file is edited or deleted. A push that adds or changes a migration after the label was applied fails the check until a human re-applies the label.
- **Queueing, known gaps** (`pnpm pr:queue`, spec `docs/specs/agent-queue.md`): on the cloud route, a push between the last read and the queue call isn't caught; the `code_quality` rule shows no check run, so GitHub may hold a PR the script reported as `queued`; the script can't read review comments, so the agent checks for blocking findings; it doesn't check the other stops in `open-pr` step 6 either, and cloud threads have no prompt; a stacked PR retargeted to `main` may have no `CodeQL` check, so it is refused until a new push.
- **Git inside the sandbox:** `.git/config` and `.claude/` (settings, hooks, skills, agents) are read-only to Bash.
  - Branch with `git switch --no-track -c <branch> origin/main`, and push with `git push origin <branch>` (no `-u`).
  - `git stash`, a rebase, and a switch to a branch whose `.claude/` files differ all fail halfway. Recover with `git reset -q` then `git restore .`. To set work aside, copy the files to `$TMPDIR`. If a `.claude/` file is in the way, do the other branch's work in a clone under `$TMPDIR`.
  - Stage named files and commit with `git commit -F <file>`. Never use `git commit -a`: it sets `GIT_INDEX_FILE`, which breaks the hooks tests in the pre-commit check.
- **CI reviewer:** runs with the sandbox off (`--settings` in `claude_args`, guardrails Decision 7), because GitHub's runners can't start it. It loads `.claude/` from the base branch, so a change to settings or hooks reaches CI only after it merges.
- **Optional, personal:** to refuse unlisted hosts without asking, set `sandbox.network.strictAllowlist: true` in `~/.claude/settings.json`. Claude Code ignores it in repo settings.

## Hooks

Claude Code hooks in `.claude/settings.json` run scripts from `.claude/hooks/` (spec: `docs/specs/hooks.md`).

- `guard-env.ts` (before Read/Edit/Write/NotebookEdit/Grep/Bash): denies any access to `.env` and `.env.*` files, except `.env.example`. This is blocked by design. It covers paths, Grep globs, and Bash commands that name a `.env` file directly or through quoting, brace expansion or a dot-file glob (a Bash word whose file name starts with `.` and contains `*?[{` is denied only if, with braces expanded, it can match a `.env` file name: `.e*` and `.[e]nv` are denied; `.eslint*`, `jq '.jobs[]'` and `--template '{{.number}}'` are allowed). `--env-file` flags are allowed. Any internal error blocks the call (exit 2). It prevents accidents; it is not a security boundary (spec Decision 5).
- `guard-merge.ts` (before Bash): denies `gh pr merge`, auto-merge, `gh pr review --approve`, merge API calls, `git push` to `main` or with force flags, and adding the `migration-reviewed` label (`--label`/`--add-label` on `gh pr`/`gh issue` create, new (alias of create) or edit, `gh label` create, edit or clone, and `gh api` writes to a `/labels` path; removing it and reading it are allowed). Merging and migration review are human steps.
- `after-edit.ts` (after Edit/Write): formats the file with Prettier, then typechecks the owning package. Type errors come back as `file:line` with the TS code.
- `review-record.ts` (on SubagentStop, `reviewer` only): when the reviewer's verdict is `approve` with no blocking finding, records the working tree's hash in `.claude/reviews/<tree>.json` (ignored by git). Otherwise it warns. It never blocks.
- `review-gate.ts` (before Bash): denies `git push` if the branch is behind the local `origin/main`, or the pushed tree has no passing review. Commit, merge `main`, run the `reviewer` (spec path and base ref only), commit fixes for blocking findings, then push. New content needs a new review; a message-only amend doesn't. Push one branch: `--all`, `--mirror` and `--tags` are denied, deletions are allowed, and `git -C` and `cd` are followed. Any git error denies. Unlock (a human only): start Claude Code with `JOB_ALERTS_REVIEW_GATE=off`; an agent can't set it, because hooks inherit Claude Code's environment. Specs: `pre-push-review`, `merge-main-before-push`.
- `stop-check.ts` (on Stop): if the tree has uncommitted changes, runs `pnpm check`. It blocks the stop once on failure, then allows it with a warning.

Each hook runs through `.claude/hooks/run.sh`. Claude Code starts hooks in a bare `/bin/sh` without your shell profile, so the launcher uses `node` from PATH or else finds it through fnm and `.nvmrc`. If a hook can't find Node, the `.env` guard blocks every tool: unlock with `! mv .claude/settings.json .claude/settings.json.off`.

Run `/hooks` in Claude Code to see them. To disable one, remove it from `.claude/settings.json` (a human decision).

## Skills

Repeatable procedures live in `.claude/skills/<name>/SKILL.md`. Invoke one with `/<name>`, or the model applies it automatically when its description fits the task.

- `write-spec`: a feature needs a spec. Produces a `draft` from `_template.md`; a human approves it.
- `implement-spec`: an approved spec is ready to build. Runs the four subagents for one slice per session, opens its PR, and asks before the next slice.
- `add-migration`: any change to `packages/db/src/schema.ts`. Generated migration, flagged for human review.
- `open-pr`: finished spec work needs a pull request. Opens it from the template, reports its CI state without waiting, handles the reviewer's comment, queues its own PR once its checks pass, or hands it to a human when step 6 stops it.
- `add-extractor`: a new or broken career-page extractor. Fixture, failing test, then code. Stops until `posting-extraction` exists.
- `port-template`: a `template-sync` issue is open. Ports one template PR per PR, adapted to this repo, or records why not, in the ledger `docs/template-sync.md`.
- `retro`: the weekly retro. Collects the week's PR data, finds the root cause of each human fix, writes the lessons into rules, skills and tests.

## Learning loop

The harness improves from its own mistakes (spec: `docs/specs/learning-loop.md`).

- Every Monday the `retro` workflow (`.github/workflows/retro.yml`) opens an issue "Retro: week of <date>" with the output of `pnpm retro:collect`. No model runs there.
- A human runs `/retro` in a session, reading the issue. The skill records the week in `docs/retros/<YYYY>-W<ww>.md` and the lessons log in `docs/retros/README.md`.
- Small fixes (an `AGENTS.md` line, a skill step) go in the retro's own PR. Behaviour changes and new tests get a spec through `write-spec`.
- A human approves the PR: the agent queues it only when the human asked. A retro never edits a test to make it pass, weakens a guardrail without the human agreeing, or edits an approved spec's acceptance criteria.

## Connected tools

MCP servers in `.mcp.json` (spec: `docs/specs/connected-tools.md`). Use them to check facts instead of guessing. Approve them once per person in `/mcp`.

- `github`: read issues, pull requests and CI runs for this repo. Use it instead of guessing what an issue says or why CI failed. Read-only: the token is fine-grained and read-only, and the server gets `X-MCP-Readonly: true` and a toolset limit. Writes stay with `gh`, within Boundaries. Setup: export `GITHUB_MCP_TOKEN` in your own shell (a fine-grained, read-only token for this repository only; never put it in a file, including `~/.bashrc`, and keep it out of shell history: `read -rs GITHUB_MCP_TOKEN && export GITHUB_MCP_TOKEN`).
- `postgres`: query the local dev database to check what a change actually wrote. Read-only two ways: the server runs in restricted mode, and it connects as a SELECT-only role. Setup: `docker compose up -d --wait`, then `pnpm db:readonly-role` (idempotent, local URLs only). Override the connection with `MCP_DATABASE_URI`.
- `playwright`: open a page and look at UI changes. Headless, throwaway profile, limited to `localhost` and `127.0.0.1` origins (not a security boundary). Serve the page locally first.
- Sentry comes with the Observability row, once the apps send errors. There is no `sentry` entry yet.

## Definition of done

A change is done when every applicable item holds:

1. An approved spec exists in `docs/specs/`, every acceptance criterion has a passing `AC-n:` test, and the spec's status is updated.
2. `pnpm check` passes. Report the exact commands you ran and their results.
3. Schema changes have a new migration, flagged for human review.
4. Watch-loop changes test the baseline, no-change, new-posting, keyword match/exclude, duplicate and page-failure paths.
5. The diff contains no secrets, `.env` files, generated noise or unrelated edits.
6. The report states any unresolved risks or skipped checks.
7. New human setup steps, and live procedures left for after merge, have a row in `docs/setup.md`.

Don't claim success before validation is complete.

## Boundaries

- Never read, print or modify secret values. Never commit `.env` files or credentials.
- Never connect to production systems or add production credentials.
- Don't add or remove users, watches, DB rows or external resources unless the task requires it.
- No destructive Git (`reset --hard`, `checkout --`, force push) without explicit approval.
- A human approves the draft spec. Once it is approved, commit, push its branch and open its PR without asking, then queue that PR without asking (the plan approval in Subagents still applies). Never enable auto-merge or queue a PR, except with `pnpm pr:queue <n>`: a PR you opened in this session or thread, once every check has passed and nothing in `open-pr` step 6 stops you; any other PR only when the human asked for that PR. Never merge, approve a PR or push to `main`. Every migration needs human review.
- Ask before acting when product behaviour is ambiguous in a way that changes scope.

## Pull requests

Explain what behaviour changed and why. Include test evidence and any migration details. The PR body follows `.github/pull_request_template.md`.

The loop: when a slice is finished and reviewed, the agent opens the PR with the `open-pr` skill; CI runs `check`, `e2e` and `integration`; the reviewer agent (`.github/workflows/pr-review.yml`) posts one comment; the agent queues its own PR with `pnpm pr:queue <n>` once every check has passed, unless `open-pr` step 6 stops it. A human merges any PR an agent may not queue, or asks the agent to queue it. Agents never merge, approve or push to `main`; the `guard-merge` hook denies these. They enable auto-merge only through `pnpm pr:queue <n>`, and queue a PR they didn't open only when the human asked for that PR (`docs/specs/agent-queue.md`). See `docs/specs/pr-loop.md`.

- No approving review is required to merge: a PR may enter the queue once its checks pass. `.github/CODEOWNERS` names only sbush92, and GitHub skips the author, so agent PRs request nobody. Don't request the other maintainers (spec: `docs/specs/review-assignment.md`).
- `main` uses a GitHub merge queue: the agent adds its own PR once its checks pass (`pnpm pr:queue <n>`), a human adds any other or asks an agent to, and the queue re-runs `check`, `e2e`, `integration` and `migration-review` on the PR merged with `main` before it lands. Workflows behind required checks must also trigger on `merge_group`, or queued PRs wait forever. Queue a stacked PR only after its base has merged and GitHub has retargeted it to `main`.
- Merge only after every check has finished. Merging while a run is still going, or past a red check, puts what it would have caught on `main` (PR #8, fixed in #9).
- While an agent fixes an open PR (a red check, a blocking finding), it marks the PR draft, so nobody merges it half-fixed (`open-pr`, Fixing an open PR).
- Every repository setting (ruleset, secret scanning, secrets, labels) is a human step. Give the exact command and keep its row in `docs/setup.md` current.
- Should-fix findings the PR doesn't fix go under its **Risks**, each with a reason or a follow-up, and the agent names them in its report when it queues the PR, so they aren't merged unread (`open-pr` steps 2 and 5). Unlisted, they were merged from #32 and #34 and needed a follow-up PR (#41).
- A PR that adds or removes a language lists the CodeQL default-setup change under Risks: it is a repository setting, so a human makes it.
- When a required check fails for an infrastructure reason (a missing secret, a broken CI step), fix it in its own PR first. A check that is red by default stops being trusted.
- This repository uses SHA-256 object IDs: `actions/checkout` must be v7 or later.
