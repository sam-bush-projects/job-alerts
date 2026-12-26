# AGENTS.md

Job-alerts: users add career-page URLs with include/exclude keywords; a worker polls the pages, extracts postings, and emails deduplicated alerts for new matching jobs. A dashboard shows watch status and health.

Product and technical source of truth: `job-notification-app-project-plan.md`. Build the **MVP tier only** unless the user or a roadmap gate says otherwise. Read a package's own `AGENTS.md` before you edit it.

## Status

Bootstrapping. The check harness, `packages/shared`, `packages/db`, `apps/worker`, `apps/api` and `apps/web` work. `deploy/k8s` is deployed to Sam's cluster (first deploy checked 2026-12-25); applying it is a human step. State of each feature: `docs/specs/README.md`. Commands marked _planned_ don't exist yet: if you need one, report it, never as passing.

## Commands

Node 26 (from `.nvmrc`) and pnpm (pinned in `packageManager`).

```bash
pnpm install  # install, set up the pre-commit hook
pnpm check  # format, lint, typecheck, unit tests; each also runs alone, e.g. pnpm lint; pnpm format fixes formatting
pnpm test  # unit + fixture tiers (no network)
pnpm test:int  # Vitest *.int.test.ts against local Postgres + Redis
pnpm exec vitest run <path>  # one test file; one package's script: pnpm --filter @job-alerts/<pkg> <script>
docker compose up -d --wait  # local Postgres (host port 5433) + Redis (6379)
pnpm db:generate  # create a migration from schema changes (no database needed); pnpm db:migrate applies them (local only)
pnpm db:readonly-role  # create/update the SELECT-only role for the postgres MCP server (local only)
pnpm fixture:capture <url> <name> <strategy>  # save a live career page as a fixture (live request; check the site's terms first)
pnpm watch:add <email> <url> --include a,b  # create a local watch (--exclude too); a running `pnpm dev` checks it
pnpm retro:collect --since YYYY-MM-DD  # merged PRs for the weekly retro (read-only, needs `gh` login)
pnpm slice:size [--base <ref>]  # core lines and specs touched vs origin/main; exit 1 over the 600 cap or with two specs
pnpm pr:conflicts <ref>...  # would merging with other open PRs conflict; exit 1 yes, 2 is an error
pnpm pr:queue <n> [--repo owner/name]  # queue a ready PR: your own once its checks pass, any other only when the human asked for it; exit 1 lists why not, 2 is an error
pnpm refactor:check --start | <tree> | --undo <tree>  # check or undo a refactor (protects tests, specs, migrations, etc.)
pnpm template:sync [--open]  # list template PRs not ported here yet (ledger: docs/template-sync.md; needs `gh` logged in; --open opens issues, else read-only)
pnpm dev  # worker, API (port 3001) and web (port 3000); only the API: pnpm dev:api
pnpm test:e2e  # Playwright, focused flows only (first: pnpm exec playwright install chromium)
```

Run the narrowest check first, then `pnpm check`, which the pre-commit hook and CI both run. Don't bypass the hook with `--no-verify`. A new package needs a `package.json` named `@job-alerts/<name>`, a `tsconfig.json` extending `../../tsconfig.base.json`, and a `typecheck` script (`tsc -p tsconfig.json`). Its `*.test.ts` files are picked up automatically. Run `pnpm install` after.

## Architecture map

```text
apps/web        Next.js dashboard (UI only; talks to api over HTTP)
apps/api        Fastify + Zod: auth, watches, keywords, dashboard reads
apps/worker     BullMQ consumer: fetch → extract → diff → match → email
packages/shared Zod schemas, types, queue job payloads, keyword matching rules
packages/db     Drizzle schema, migrations, DB client
packages/{test-utils,harness,retro}  Dev-only: test helpers, repo config checks, retro data
docs/specs      One spec per feature, with acceptance criteria
docs/setup.md   Human setup ledger and pending live procedures
docs/handoffs   One file per spec being built: approved plan, slice states, next start line
deploy/k8s      Kustomize manifests; applying them is a human step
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

## Conventions

- **Specs first:** follow `docs/specs/README.md`. Start a spec from `_template.md`, and implement only specs with `status: approved`. Name each test after its criterion (`it('AC-3: …')`).
- **One worktree per session:** each session works in its own git worktree under `.claude/worktrees/` (`claude --worktree`, or have the session enter one), never in the shared checkout, where parallel sessions share uncommitted files and the branch.
- **Start from the latest `main`:** `git fetch origin main`, branch from `origin/main` (a stacked slice: from the previous slice's branch), then `pnpm install`. A stale checkout misses merged hooks and rules, and its old `node_modules` fails the pre-commit check. The sandbox can't run `pnpm install` in a worktree, or fast-forward one when the change touches `.claude/`: ask the human to run `pnpm install` or `git merge --ff-only origin/main` there from their own terminal. Don't try workarounds.
- **One slice per PR.** Every spec has a Slices table (`docs/specs/README.md`, Slice rules); a PR ships one slice. Unrelated fixes get their own PR.
- **Follow existing patterns.** Otherwise choose the simplest maintainable TypeScript. Prefer existing tooling over new dependencies.
- **Validate inputs** with Zod schemas from `packages/shared`. Don't duplicate them per app.
- **Schema changes go through new migrations** in `packages/db`. Never edit or delete an existing migration.
- **Tests run offline:** use fixtures and mocks, never live sites or services. A guard fails any unit test that reaches a non-local host. Pick the lowest test tier that proves the criterion: see `docs/testing.md`.
- **Markdown tables:** code that writes text into a table cell escapes `\` first, then `|`.

## Subagents

Spec-driven work uses five subagents in `.claude/agents/` (specs: `docs/specs/subagents.md`, `refactor-step.md`). The main session runs them in order, through `implement-spec`: the plan is approved once, then steps 2 to 5 run per slice, one slice per session. Subagents never start subagents. `docs/models.md` sets each agent's model and effort, and the one exception. Pass neither otherwise.

1. **`planner`** (read-only): give it the approved spec path. It returns a plan with an AC → test map. In the MVP phase a human approves it.
2. **`test-writer`**: give it the spec path, the slice and the plan. It writes failing `AC-n:` tests and fixtures only.
3. **`implementer`**: give it the spec path, the slice, the plan and the test files. It writes source until `pnpm check` passes, never edits tests, fixtures or criteria, and reports a test it thinks is wrong.
4. **`refactorer`**: give it the spec path, slice and base ref, no plan. It cleans up the slice's source, never tests. If it fails, undo and go on.
5. **`reviewer`** (read-only): give it **only** the spec path and the base ref (e.g. `main`). No summary, plan or reasoning; it reads the diff itself.

Send blocking findings back to `implementer` (or `test-writer` for test gaps) and review again. Blocking findings left after 2 review rounds: ask a human.

## Sessions

Spec: `docs/specs/session-per-slice.md`.

- One session per task or slice: write a spec, build one slice, run one retro.
- A building session ends at a handoff: `docs/handoffs/<slug>.md` holds the approved plan, the slice states and the `Next session` start line (`pnpm check` checks the file). The next session starts from latest `main` (a stacked slice: the previous slice's branch), reads it and builds. The plan is not approved again.
- Hand off when the slice's PR is open (`open-pr` finishes first), after the context has been summarized, or when it passes half the window. Finish the current step first.
- No session polls, watches or sleeps on CI: report the PR link and CI state, then stop (`open-pr` step 4).
- A cloud thread woken by its PR's events may fix, queue and report on that PR only. After a local session ends, a red check is a new session's task.

## Limits

Every cap on an agent run (spec: `docs/specs/guardrails.md`).

Subagent turns (`maxTurns` in `.claude/agents/*.md`): planner 40, test-writer 60, implementer 80, refactorer 40, reviewer 50. At its cap, output is partial: stop, report and ask (`refactorer`: undo, go on).

| Limit                          | Where                                    | Value               |
| ------------------------------ | ---------------------------------------- | ------------------- |
| CI reviewer turns              | `--max-turns` in `pr-review.yml`         | 30                  |
| Review rounds                  | `AGENTS.md` Subagents                    | 2, then ask a human |
| CI fix rounds                  | `open-pr` skill                          | 2, then ask a human |
| Stop check                     | `stop-check.ts`                          | blocks once         |
| CI job time                    | `timeout-minutes`                        | 10 to 15            |
| Core lines per slice           | `packages/harness/src/specs.ts`          | 400                 |
| Core lines per slice, hard cap | `packages/harness/src/slice-size.ts`     | 600                 |
| Acceptance criteria per slice  | `packages/harness/src/specs.ts`          | 5                   |
| AGENTS.md size                 | `packages/harness/src/context-budget.ts` | 18000               |
| Autofix: turns, minutes, PRs   | conflict-autofix.yml/conflict-autofix.ts | 20, 15, 5           |

## Guardrails

Limits that the sandbox, the permission rules and GitHub enforce (spec: `docs/specs/guardrails.md`). Exact values and known gaps: `.claude/rules/guardrails.md`. Read it before changing `.claude/settings.json` or `pnpm pr:queue`, or when a command is blocked.

- **Sandbox:** on, and fails closed. Bash writes only inside the repo and the temp directory, and reaches only npm and GitHub hosts; any other host prompts a human. `docker`, `git push`/`fetch`/`pull`, `pnpm install`, `pnpm test:int`, `pnpm test:e2e`, `pnpm db:migrate`, `pnpm db:readonly-role` and `pnpm dev` run outside it.
- **No production credentials** in the repo, a `.env` file or an agent's shell.
- **Migration label:** only a human adds `migration-reviewed`, after reading the SQL. Agents never add it.
- **Git inside the sandbox:** `.git/config` and `.claude/` are read-only to Bash.
  - Branch with `git switch --no-track -c <branch> origin/main`, and push with `git push origin <branch>` (no `-u`).
  - `git stash`, a rebase, and a switch to a branch whose `.claude/` files differ all fail halfway. Recover with `git reset -q` then `git restore .`. To set work aside, copy the files to `$TMPDIR`.
  - Stage named files and commit with `git commit -F <file>`. Never use `git commit -a`: it breaks the pre-commit check.

## Hooks

Scripts in `.claude/hooks/`, set in `.claude/settings.json` (spec: `docs/specs/hooks.md`). They prevent accidents; they are not a security boundary. What each covers: `.claude/rules/hooks.md`. Read it before changing a hook, or when one blocks wrongly. If a hook can't find Node, the `.env` guard blocks every tool: a human unlocks with `! mv .claude/settings.json .claude/settings.json.off`.

- `guard-env.ts`: denies `.env` and `.env.*` files, except `.env.example`.
- `guard-merge.ts`: denies merge, auto-merge, approve, direct queue calls, force-push, push to `main`, adding the `migration-reviewed` label, and deploy approvals or `production` changes.
- `after-edit.ts`: formats the edited file and typechecks its package.
- `review-record.ts`: records a passing `reviewer` report for the working tree.
- `review-gate.ts`: denies `git push` if the branch is behind the local `origin/main`, or the pushed tree has no passing review. New content needs a new review. Unlock (a human only): start Claude Code with `JOB_ALERTS_REVIEW_GATE=off`.
- `stop-check.ts`: with uncommitted changes, runs `pnpm check`; blocks the stop once on failure.

## Skills

Procedures in `.claude/skills/<name>/SKILL.md`; each skill's description says when to use it. Invoke one with `/<name>`, or it applies when its description fits.

- `write-spec` drafts a spec for a human to approve; `implement-spec` builds one slice per session; `add-migration` and `add-extractor` cover schema changes and career pages (`add-extractor` waits for `posting-extraction`).
- `open-pr`: opens the PR, reports its CI state without waiting, and queues its own PR once its checks pass, or hands it to a human. Before a push, `pnpm review:verdicts` says if /security-review is needed.
- `port-template`: ports one template PR per PR, or records why not, in the ledger `docs/template-sync.md`.
- `retro`: the weekly retro (Learning loop). `grill-me`: interviews a person about an idea and writes a brief for `write-spec`.

## Learning loop

Spec: `docs/specs/learning-loop.md`. Every Monday `retro.yml` opens a "Retro: week of <date>" issue with the output of `pnpm retro:collect` (no model runs there). A human runs `/retro` on it, which writes `docs/retros/`. Small fixes go in the retro's own PR, behaviour changes and new tests through `write-spec`. A human approves the PR: the agent queues it only when the human asked. A retro never edits a test to make it pass, weakens a guardrail without the human agreeing, or edits an approved spec's criteria.

## Connected tools

MCP servers in `.mcp.json` (spec: `docs/specs/connected-tools.md`). Check facts with them; don't guess. Setup is a human step: `docs/setup.md`, Machines and sessions.

- `github` (read-only): issues, pull requests and CI runs of this repo. Writes stay with `gh`, within Boundaries. Setup: `read -rs GITHUB_MCP_TOKEN && export GITHUB_MCP_TOKEN` in your own shell; never put the token in a file, not even `~/.bashrc`.
- `postgres` (read-only): query the local dev database to check what a change wrote. Setup: `pnpm db:readonly-role`.
- `playwright`: look at UI changes on `localhost`. Serve the page first.

## Definition of done

1. Every item here that applies holds. An approved spec exists in `docs/specs/`, every acceptance criterion has a passing `AC-n:` test, and the spec's status is updated.
2. `pnpm check` passes. Report the exact commands you ran and their results. Don't claim success before validation is complete.
3. Schema changes have a new migration, flagged for human review.
4. Watch-loop changes test the baseline, no-change, new-posting, keyword match/exclude, duplicate and page-failure paths.
5. The diff contains no secrets, `.env` files, generated noise or unrelated edits.
6. The report states any unresolved risks or skipped checks.
7. New human setup steps, and live procedures left for after merge, have a row in `docs/setup.md`.

## Boundaries

- Never read, print or modify secret values. Never commit `.env` files or credentials.
- Never connect to production systems or add production credentials.
- Don't add or remove users, watches, DB rows or external resources unless the task requires it.
- No destructive Git (`reset --hard`, `checkout --`, force push) without explicit approval.
- A human approves the draft spec. Once it is approved, commit, push its branch and open its PR without asking, then queue that PR without asking (the plan approval in Subagents still applies). Never enable auto-merge or queue a PR, except with `pnpm pr:queue <n>`: a PR you opened in this session or thread, once every check has passed and nothing in `open-pr` step 6 stops you; any other PR only when the human asked for that PR. Never merge, approve a PR or push to `main`. Never approve a deployment or change the `production` environment. Every migration needs human review.
- Ask before acting when product behaviour is ambiguous in a way that changes scope.

## Pull requests

Explain what behaviour changed and why, with test evidence and migration details. The PR body follows `.github/pull_request_template.md`. Spec: `docs/specs/pr-loop.md`.

The loop: the agent opens the PR with `open-pr`; CI runs `check`, `e2e`, `integration` and `review-verdicts`; the reviewer posts one comment; the agent queues its own PR with `pnpm pr:queue <n>` once every check has passed, unless `open-pr` step 6 stops it. A human merges any PR an agent may not queue, or asks the agent to queue it. Agents never merge, approve or push to `main`, and enable auto-merge only through `pnpm pr:queue <n>`. GitHub may still hold a `queued` result.

- No approving review is required. `.github/CODEOWNERS` names only sbush92, so agent PRs request nobody. Don't request the other maintainers.
- Merge only after every check has **finished** and is green. While fixing an open PR, mark it draft (`open-pr`, Fixing an open PR).
- Should-fix findings the PR doesn't fix go under its **Risks**, each with a reason or a follow-up.
- Every repository setting is a human step: give the exact command and keep its row in `docs/setup.md` current.
- Read `.claude/rules/pr.md` before changing a workflow or a repository setting, adding or removing a language, queuing a stacked PR, or when a required check fails for an infrastructure reason.
