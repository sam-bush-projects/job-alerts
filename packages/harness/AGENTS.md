# packages/harness — AGENTS.md

Dev-only tests that check the repository's agent configuration, so a broken agent definition fails `pnpm check` like broken code does. Not imported by any app.

Package: `@job-alerts/harness`. Root rules in `/AGENTS.md` still apply. Specs: `docs/specs/subagents.md`, `docs/specs/skills.md`, `docs/specs/hooks.md`, `docs/specs/connected-tools.md`, `docs/specs/pr-loop.md`, `docs/specs/guardrails.md`, `docs/specs/review-assignment.md`, `docs/specs/pre-push-review.md`, `docs/specs/vertical-slices.md`, `docs/specs/slice-sizing.md`, `docs/specs/kubernetes-deploy.md`, `docs/specs/template-sync.md`, `docs/specs/agent-queue.md`, `docs/specs/model-selection.md`, `docs/specs/session-per-slice.md`, `docs/specs/merge-main-before-push.md`, `docs/specs/context-budget.md`, `docs/specs/worker-egress.md`, `docs/specs/cross-pr-conflicts.md`, `docs/specs/conflict-autofix.md`, `docs/specs/network-policies.md`, `docs/specs/grill-me.md`, `docs/specs/review-verdicts.md`, `docs/specs/auto-deploy.md`, `docs/specs/refactor-step.md`, `docs/specs/approval-rules.md`, `docs/specs/setup-check.md`, `docs/specs/evidence-based-recommendations.md`, `docs/specs/commit-conventions.md`, `docs/specs/usage-handoff.md`, `docs/specs/learning-loop.md`, `docs/specs/retro-collect-accuracy.md`, `docs/specs/database-backups.md`.

## Commands

```bash
pnpm exec vitest run --project harness
pnpm --filter @job-alerts/harness typecheck
```

## Map

- `agents.ts`: `loadAgents` and `parseAgent` for `.claude/agents/*.md`.
- `agents.test.ts`: the `subagents` spec's AC-1 to AC-6.
- `refactor-step.test.ts`: the `refactor-step` spec's AC-1 to AC-3, AC-7 and AC-9: the `refactorer` agent, its `docs/models.md` row and turn cap, its step in `implement-spec` and `AGENTS.md`, `refactor:check` in the skills, and the `Refactor:` line in `open-pr` and the PR template (AC-4 is a live procedure).
- `refactor-check.ts`: `refactorCheck()`, run by `src/bin/refactor-check.ts` (`pnpm refactor:check`): did a refactor change a protected file, and `--undo` to put the files back. It snapshots with `snapshotTree()` from `.claude/hooks/review-record.ts`.
- `refactor-check.test.ts`: the `refactor-step` spec's AC-5, AC-6 and AC-8, against temp git repos.
- `commit-subject.ts`: `checkSubject` (the rule for commit subjects and PR titles) and `commitSubject()`, run by `src/bin/commit-subject.ts` (`--file <path>` or `--title <text>`) from `.husky/commit-msg` and, on the PR title, `.github/workflows/pr-title.yml`. Node built-ins only, no repo imports.
- `commit-subject.test.ts`: the `commit-conventions` spec's AC-1 to AC-5, the hook run against a temp git repo.
- `pr-title-workflow.test.ts`: the `commit-conventions` spec's AC-6: the `pr-title` workflow, its title step run with `bash`, and `open-pr`'s fix for a red one (AC-7 is a live procedure).
- `frontmatter.ts`: `parseFrontmatter`, the flat `key: value` parser shared by agents and skills.
- `skills.ts`: `loadSkills` and `SkillDefinition` for `.claude/skills/<dir>/SKILL.md`.
- `skills.test.ts`: the `skills` spec's AC-1 to AC-6 and Decision 3, the `template-sync` spec's AC-6 (`port-template`), and the expected skill list for the `grill-me` spec's AC-1.
- `grill-me.test.ts`: the `grill-me` spec's AC-1 to AC-4 and AC-6 to AC-8: the `grill-me` and `write-spec` skills, `docs/briefs/_template.md`, `AGENTS.md` and `README.md` (AC-5 and AC-9 are live procedures).
- `hooks.test.ts`: the `hooks` spec's AC-1 to AC-7 and AC-10 to AC-19 (AC-8 is a live-session procedure, AC-9 is the `pnpm check` run); runs the hook commands against a throwaway project under the system temp dir and the scripts in `.claude/hooks/` as child processes; and the `auto-deploy` spec's AC-11 (the `guard-merge` deploy rules and the `AGENTS.md` Boundaries).
- `pr-loop.test.ts`: the `pr-loop` spec's harness criteria (AC-1 to AC-8): PR template, `open-pr` skill, `ci.yml`, `pr-review.yml`, `AGENTS.md`, and the `guard-merge` hook run as a child process.
- `guardrails.test.ts`: the `guardrails` spec's AC-1 to AC-8, AC-10 and AC-13 to AC-16: sandbox and permission rules in `.claude/settings.json`, the credential scan of `git ls-files`, `maxTurns` caps, the `migration-review` workflow and `.github/scripts/migration-review.sh` (run against temp git repos), and the `guard-merge` label rule (what it allows and denies, and the deny reason). AC-9 lives in `hooks.test.ts`.
- `learning-loop.test.ts`: the `learning-loop` spec's harness criteria (AC-6 to AC-8, AC-11): the `retro` skill, `docs/retros/`, the `AGENTS.md` section and commands, and `.github/workflows/retro.yml`. Also `retro-collect-accuracy` AC-5: the workflow's steps, run with a fixed clock. The `collect` logic is tested in `packages/retro`.
- `review-assignment.test.ts`: the `review-assignment` spec's harness criteria (AC-1 to AC-3 and AC-6): `.github/CODEOWNERS`, the reviewer checklist in the PR template, the `AGENTS.md` Pull requests section, and the rule in the `open-pr` skill for ticking the checklist.
- `review-gate.test.ts`: the `pre-push-review` spec's AC-1 to AC-3 and AC-5 to AC-8: `review-record` and `review-gate` run as child processes against temp git repos; and the `merge-main-before-push` spec's AC-1 to AC-3.
- `merge-main-before-push.test.ts`: the `merge-main-before-push` spec's AC-4: the `open-pr` skill and the `AGENTS.md` `review-gate` line (AC-5 is a live procedure).
- `specs.ts`: `checkSpecSlices`, `checkGoldenSlice` (the `AGENTS.md` Golden slice lines: paths exist, spec has a walking skeleton, handler imports the domain), `LEGACY_UNSLICED` and `readLimit` (the `AGENTS.md` Limits reader); `checkSpecEvidence` (the options table of each spec's open questions) and `LEGACY_NO_EVIDENCE`.
- `evidence.test.ts`: the `evidence-based-recommendations` spec's AC-1 to AC-7: the checker (fixture in `test-fixtures/evidence/`), the `write-spec`, `implement-spec` and `retro` skills, the `planner` and `reviewer` agents, and the retro template.
- `vertical-slices.test.ts`: the `vertical-slices` spec's criteria (AC-8 is in `slice-size.test.ts`); fixtures in `test-fixtures/slices/` and `test-fixtures/golden-slice/` (one project root per case; its README lists them).
- `approval-rules.test.ts`: the `approval-rules` spec's AC-1 to AC-4: the rule texts that say who reviews a plan and when to commit, push and open a PR (AC-5 is a live procedure).
- `handoffs.ts`: `checkHandoffs`, the check of `docs/handoffs/*.md` (`spec:`, the three sections and the slice table; `spec: none` needs only a filled `Now:` line; a handoff of an `implemented` or `superseded` spec must be deleted; `_template.md` is skipped); `nowLine`, the text of that line; `handoffFiles` and `finishedStatus`.
- `handoffs-cli.ts`: `handoffs()`, run by `src/bin/handoffs.ts` (`pnpm handoffs`): the open handoffs, each with its next slice and `Now:` line, then a `cleanup:` line for each finished handoff, merged local branch and worktree on one.
- `handoffs-cli.test.ts`: the `usage-handoff` spec's AC-7 and AC-8, against temp git repos.
- `session-per-slice.test.ts`: the `session-per-slice` spec's AC-1 to AC-5: the handoff check, the `implement-spec` and `open-pr` skills and the `AGENTS.md` Sessions section (AC-6 is a live procedure).
- `slice-size.ts`: the core-lines rule (`isCoreFile`, imported from `packages/retro/src/core-lines.ts`; `coreLines`, `specsTouched`) and `sliceSize()`, run by `src/bin/slice-size.ts` (`pnpm slice:size`).
- `slice-size.test.ts`: the `vertical-slices` spec's AC-8: `pnpm slice:size` run as a child process against temp git repos.
- `security-paths.ts`: the sensitive-path list (`.github/security-paths.txt`): `parsePatterns` and `sensitivePaths`. A new module that a `src/bin/` script imports needs its own line in the list.
- `review-verdicts.ts`: `reviewVerdicts()`, run by `src/bin/review-verdicts.ts` (`pnpm review:verdicts`): does the branch change a sensitive path? With `--check` (`.github/workflows/review-verdicts.yml`), do the PR description's review lines pass?
- `pr-verdicts.ts`: `verdictProblems`, the pure rules for those two lines.
- `review-verdicts.test.ts`: the `review-verdicts` spec's AC-1 to AC-4, AC-6 to AC-9, AC-11 and AC-12: the script against temp git repos, the repo's list, the workflows, and the `open-pr` skill, PR template, `reviewer`, `.claude/rules/pr.md` and `AGENTS.md` (AC-5, AC-10 and AC-13 are live procedures).
- `slice-sizing.test.ts`: the `slice-sizing` spec's AC-1 to AC-5: the size signs and the target and cap wording in `docs/specs/README.md`, the agents, the skills and the PR template.
- `template-sync.ts`: `parseLedger` (`docs/template-sync.md`), `pendingPulls` and `run` (`--open` opens the issues), with `gh` injected; run by `src/bin/template-sync.ts` (`pnpm template:sync`) and daily by `.github/workflows/template-sync.yml`.
- `template-sync.test.ts`: the `template-sync` spec's AC-1 to AC-5, AC-7 and AC-9, with a fake `gh`; fixture in `test-fixtures/template-sync/`.
- `setup-check.ts`: `run`, with `gh` injected: GitHub's ruleset (against `.github/rulesets/main.json`), secret scanning, push protection, auto-merge, CodeQL, the labels, the workflows, the `production` environment and the secret names, plus the ledger's pending live procedures. Only the CodeQL, `production` and secrets calls turn HTTP 403 or 404 into a `skip`. Run by `src/bin/setup-check.ts` (`pnpm setup:check`).
- `setup-check.test.ts`: the `setup-check` spec's AC-1 to AC-8, with a fake `gh` (AC-9 is a live procedure); fixture in `test-fixtures/setup-check/`.
- `context-budget.ts`: `checkContextBudget`: the `AGENTS.md size` row in `AGENTS.md` Limits, no skill or agent line that tells the model to read root `AGENTS.md`, and each `.claude/rules/*.md` has `paths:` globs that match tracked files and is named in `AGENTS.md`.
- `context-budget.test.ts`: the `context-budget` spec's AC-1 to AC-4 and AC-6 (size cap, re-reads, short Status, rule files, the 18,000-byte and 200-line limits and `.claude/rules/pr.md`; AC-5 is a live procedure).
- `models.ts`: `checkModels`: the Agents table in `docs/models.md` against the agent files' `model` and `effort`, and `--model` and `--effort` in Claude workflows.
- `models.test.ts`: the `model-selection` spec's AC-1 to AC-4 (AC-5 is a live procedure).
- `gh.ts`: `gh`, the runner for the `gh` CLI used by `src/bin/template-sync.ts`, `src/bin/pr-queue.ts` and `src/bin/setup-check.ts`.
- `pr-queue.ts`: `notReadyReasons` (may this PR be queued?) and `run`, with `gh` injected; checks a PR, then turns on auto-merge so the merge queue takes it. Run by `src/bin/pr-queue.ts` (`pnpm pr:queue`). Agents run it on their own PR once its checks pass, and on any other only when the human asked for that PR (`open-pr` step 6).
- `pr-queue.test.ts`: the `agent-queue` spec's AC-1 to AC-4 and the `review-verdicts` spec's AC-14, with a fake `gh`.
- `merge-tree.ts`: the simulated merge (`git merge-tree --write-tree`, git 2.38 or later), the git version check, and `addsNothing` (would merging a branch change anything?). Node built-ins only.
- `pr-conflicts.ts`: `prConflicts()`, run by `src/bin/pr-conflicts.ts` (`pnpm pr:conflicts`): does this branch conflict with other open PRs' heads? With `--all --json`, which pairs of them conflict (`.github/workflows/pr-conflicts.yml`). Node built-ins only.
- `pr-conflicts.test.ts`: the `cross-pr-conflicts` spec's AC-1, AC-2 and AC-4, against a temp git repo.
- `cross-pr-conflicts.test.ts`: the `cross-pr-conflicts` spec's AC-3, AC-5 and AC-7: the `open-pr` skill, `package.json`, `AGENTS.md` and the `pr-conflicts` workflow, whose two shell steps AC-7 runs with stubs from `test-fixtures/cross-pr-conflicts/` (AC-6 is a live procedure).
- `conflict-autofix.ts`: `conflictAutofix()`, run by `src/bin/conflict-autofix.ts --list`: which open PRs conflict with `origin/main` and may be fixed (`.github/workflows/conflict-autofix.yml`). Node built-ins only.
- `conflict-autofix.test.ts`, `conflict-autofix-workflow.test.ts`: the `conflict-autofix` spec's AC-1 to AC-3, and in the workflow test also AC-6 to AC-9 (job `fix`, `pr-review.yml` and the docs; AC-10 is a live procedure), with the temp dirs, git repo and PR objects in `conflict-autofix-fixture.ts` and, for the last step of `fix`, a stub `gh` (`test-fixtures/conflict-autofix/gh-report.js`).
- `push-merge.test.ts`: the `conflict-autofix` spec's AC-4 and AC-5: `.github/scripts/push-merge.sh`, which checks a resolved merge and pushes it as a signed commit, run with real git, a bare origin and a stub `gh` (`test-fixtures/conflict-autofix/gh.js`).
- `spec-index.ts`: `checkSpecIndex`: the index table in `docs/specs/README.md` is in slug order, not padded and under `<!-- prettier-ignore -->`, with no duplicate rows.
- `spec-index.test.ts`: the `conflict-autofix` spec's AC-11 and AC-12; it runs `checkSpecIndex` over the real index.
- `pr-queue-rules.test.ts`: the `agent-queue` spec's AC-5 and AC-6: the rule texts in `AGENTS.md`, `.claude/rules/pr.md` (queue wording), `.claude/rules/guardrails.md` (the `pr:queue` known gaps), the skills, the PR template and the docs that repeat them, and the `ask` rules in `.claude/settings.json`; and the `guard-merge` hook run as a child process.
- `mcp.test.ts`: the `connected-tools` spec's harness criteria (AC-1 to AC-5, AC-8, AC-10): reads `.mcp.json` and `AGENTS.md` only, never starts a server.
- `deploy.test.ts`: the `kubernetes-deploy` spec's harness criteria (AC-2 to AC-8, the manifest half of AC-11, and a text check that the README holds the manual AC-9 and AC-10 commands), and the `watch-dashboard` spec's AC-20 to AC-22 with a text check for AC-23: reads the `Dockerfile`, `.dockerignore`, `images.yml` and `deploy/k8s/`, and the API's and worker's `env.ts` as text. It runs no Docker or `kubectl`; `yaml` is a dev dependency for it and for the checks that read YAML (`models.ts`, `context-budget.ts`).
- `worker-egress.test.ts`: the `worker-egress` spec's AC-1 to AC-3: `deploy/k8s/worker-egress.yaml`, with its blocked ranges compared to `apps/worker/src/fetch/url-guard.ts` read as text (AC-4 is a live procedure).
- `network-policies.test.ts`: the `network-policies` spec's AC-1 to AC-3: `deploy/k8s/network-policies.yaml` against the pod labels in the manifests (AC-4 and AC-5 are live procedures; text checks that the README holds their commands, and that the README and spec create the migration Job from the worker's current image).
- `auto-deploy.test.ts`: the `auto-deploy` spec's AC-1 (the `deploy` job and the concurrency groups in `images.yml`, parsed, and the Tailscale identity in the runbook's "CI access"), AC-2 (`deploy/k8s/deployer.yaml`, `namespace.yaml` and `worker.yaml`, parsed), AC-3 and AC-4 (`deploy/k8s/deploy.sh` run in a temp SHA-256 repo with stand-ins for `kubectl`, `curl`, `sleep` and `date`, and `activeDeadlineSeconds`), AC-6 and AC-7 (`.github/scripts/deploy-needed.sh` with a `gh` stand-in, and the `changed` job) and AC-8 (a text check of the runbook; the check itself was a live procedure).
- `database-backups.test.ts`: the `database-backups` spec's AC-1 to AC-3 and AC-5 to AC-8: `deploy/k8s/backup/` parsed (the CronJob and its network rules), `dump.sh` and `upload.sh` run with `sh` against stand-ins for `pg_dump`, `pg_restore`, `rclone` and `wget` (`test-fixtures/database-backups/`), and the commands and values of the Backups runbook in `deploy/k8s/README.md`.
- `usage-handoff.test.ts`: the `usage-handoff` spec's AC-1 to AC-5, AC-9 and AC-10 (the `resume` skill and its `AGENTS.md` lines): the `spec: none` and finished-spec handoff checks, the deletion rule in `docs/specs/README.md` and `implement-spec`, the `Now:` line in `AGENTS.md`, the handoff template and the `implement-spec` and `open-pr` skills; `.claude/hooks/statusline.ts`, `usage-watch.ts` and `run.sh` run as child processes, the first two against temp projects, and the settings, `.gitignore` and Limits row (AC-6 is a live procedure).

## Conventions

- Keep agent frontmatter flat (`key: value`, `tools` comma-separated). The parser doesn't read nested YAML.
- Changing an agent's role, tools or model is a behaviour change: update `docs/specs/subagents.md` (for the `refactorer`, `docs/specs/refactor-step.md`) and these tests in the same change. For a model, also update its row in `docs/models.md`, the agent file, and Decision 1 of `subagents` with its test.
- Skill frontmatter is flat too (`name`, `description`). Skill bodies may name only `pnpm` scripts and repo paths that exist.
- A test that runs a repo script as a child process starts it from a clean env. Drop `GIT_*`, plus the GitHub Actions variables `GITHUB_EVENT_NAME`, `GITHUB_EVENT_PATH` and `GITHUB_OUTPUT`: in CI they describe the real PR event. Set them explicitly in the cases that need one (see `cleanEnv` in `guardrails.test.ts`).
