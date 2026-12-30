---
paths:
  - '.github/**'
  - 'docs/setup.md'
  - '.claude/skills/open-pr/SKILL.md'
  - 'packages/harness/src/{pr-queue,pr-conflicts,merge-tree,conflict-autofix,review-verdicts,pr-verdicts,security-paths,commit-subject}.ts'
  - 'packages/harness/src/bin/{pr-queue,pr-conflicts,conflict-autofix,review-verdicts,commit-subject}.ts'
  - 'packages/harness/src/{pr-loop,pr-queue,pr-queue-rules,pr-conflicts,cross-pr-conflicts,review-assignment,conflict-autofix,conflict-autofix-workflow,push-merge,review-verdicts,commit-subject,pr-title-workflow}.test.ts'
  - 'packages/harness/src/conflict-autofix-fixture.ts'
---

# Pull requests

Detail behind the Pull requests section of `AGENTS.md`. Specs: `docs/specs/pr-loop.md`, `docs/specs/agent-queue.md`.

- The reviewer agent (`.github/workflows/pr-review.yml`) posts one comment. Agents never merge, approve or push to `main`; the `guard-merge` hook denies these. They enable auto-merge only through `pnpm pr:queue <n>`, and queue a PR they didn't open only when the human asked for that PR (`docs/specs/agent-queue.md`).
- Before every push, `open-pr` runs `pnpm review:verdicts`, and /security-review if a path in `.github/security-paths.txt` changed. The verdict is the PR body's `Security review:` line (spec: `docs/specs/review-verdicts.md`).
- `review-verdicts.yml` goes red when a PR to `main` has a missing or not passing `Reviewer (in session):` or `Security review:` line. It isn't required, but `pnpm pr:queue` refuses a red one. Editing the description runs it again.
- `pr-title.yml` goes red when a PR title fails the commit subject rule (`packages/harness/src/commit-subject.ts`, at most 100 characters). It runs on drafts and stacked PRs, and skips Dependabot. It isn't required, but `pnpm pr:queue` refuses a red one. Editing the title runs it again (spec: `docs/specs/commit-conventions.md`).
- A `blocked` or `partial` CI review turns `review` red, and `pnpm pr:queue` refuses the PR. It also wants a passed `review` and `review-verdicts` run, not a skipped one.
- No approving review is required to merge: a PR may enter the queue once its checks pass. `.github/CODEOWNERS` names only sbush92, and GitHub skips the author, so agent PRs request nobody. Don't request the other maintainers (spec: `docs/specs/review-assignment.md`).
- `main` uses a GitHub merge queue: the agent adds its own PR once its checks pass (`pnpm pr:queue <n>`), a human adds any other or asks an agent to, and the queue re-runs `check`, `e2e`, `integration` and `migration-review` on the PR merged with `main` before it lands. Workflows behind required checks must also trigger on `merge_group`, or queued PRs wait forever. Queue a stacked PR only after its base has merged and GitHub has retargeted it to `main`.
- Merge only after every check has finished. Merging while a run is still going, or past a red check, puts what it would have caught on `main` (PR #8, fixed in #9).
- While an agent fixes an open PR (a red check, a blocking finding), it marks the PR draft, so nobody merges it half-fixed (`open-pr`, Fixing an open PR).
- Every repository setting (ruleset, secret scanning, secrets, labels) is a human step. Give the exact command and keep its row in `docs/setup.md` current.
- Should-fix findings the PR doesn't fix go under its **Risks**, each with a reason or a follow-up, and the agent names them in its report when it queues the PR, so they aren't merged unread (`open-pr` steps 2 and 5). Unlisted, they were merged from #32 and #34 and needed a follow-up PR (#41).
- A PR that adds or removes a language lists the CodeQL default-setup change under Risks: it is a repository setting, so a human makes it.
- When a required check fails for an infrastructure reason (a missing secret, a broken CI step), fix it in its own PR first. A check that is red by default stops being trusted.
- A workflow that needs human setup (a secret, an environment, an outside login) skips its job until a repository variable turns it on, as `CONFLICT_AUTOFIX` does for the conflict autofix. The variable gets the last row of that setup in `docs/setup.md`. After turning it on, run the workflow once by hand, and turn it off again if that fails. Without one, #172 merged before its setup was done, and 15 deploys on `main` failed on missing or wrong setup. (That deploy has its setup now, so it needs no variable.)
- A workflow that runs `main`'s copy of a script (`pr-conflicts.yml`, for example) can't use an option that the same PR adds to that script: the run fails until the PR merges. Merge the script first, then the workflow that uses it. If one PR has both, the workflow looks for the option and skips without it, as `pr-conflicts.yml` does for `--all`: `pnpm pr:queue` refuses a red run (ai-bootstrap #54 failed four times this way).
- This repository uses SHA-256 object IDs: `actions/checkout` must be v7 or later.
- `pr-conflicts.yml` comments on PRs that conflict with each other; it never goes red for that. A PR whose ref can't be fetched after three tries is left out and named in the job summary.
- `conflict-autofix.yml` runs after each merge: Claude merges `main` into the open PRs that now conflict, only while the repository variable `CONFLICT_AUTOFIX` is `on` (its state: `docs/setup.md`). It never touches forks, `main` or `packages/db/migrations`. A PR it can't fix (also a migration conflict) gets the `conflict-autofix-failed` label and one comment, and is skipped until the label is removed (`open-pr`, Fixing an open PR). The `no-conflict-autofix` label skips a PR. A broken Claude step or a refusal by GitHub turns the run red without a label. A merge can replace a manual run that is still waiting (spec: `docs/specs/conflict-autofix.md`).
