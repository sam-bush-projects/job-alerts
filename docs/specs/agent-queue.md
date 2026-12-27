---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Agent queueing

## Problem

`main` has a merge queue, but only a human may use it: `AGENTS.md`, the `open-pr` skill and the PR template say agents never enable auto-merge, and `guard-merge` denies it. So a finished PR waits for the maintainer to click, even after they told the agent to merge it. The maintainer wants agents to queue their own PRs as soon as CI passes, without approval or a separate ask (2026-12-23). Merging directly, or around the queue, must stay impossible for agents. This ports the template's `agent-queue` spec (sam-bush-projects/ai-bootstrap #72, #75, #80, #82) and changes the "Pull-request loop" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`): passing checks, not a human, now decide when an agent's PR merges. A human still approves every spec and reads every migration.

## Scope

**In:**

- `pnpm pr:queue <n>`: the only way an agent queues a PR. It checks the PR first and refuses one that isn't ready.
- The rule text that says agents never queue, or that a human merges every PR: `AGENTS.md`, `README.md`, the `open-pr`, `implement-spec`, `retro` and `port-template` skills, the PR template, the `learning-loop`, `connected-tools` and `pr-loop` specs, and the plan's "Pull-request loop" row.
- `guard-merge` denies the direct queue calls it misses today, and points to `pnpm pr:queue`.

**Out (and where it goes instead):**

- Direct merge, `--admin`, approving, pushing to `main`, the `migration-reviewed` label, and auto-merge outside `pnpm pr:queue`: still denied (`pr-loop`, `guardrails`).
- Queueing a PR the agent didn't open, unless the human asks for that PR: not planned.
- Taking a PR out of the queue, or changing queue settings: a human does it on GitHub.
- Watching a queued PR until it lands: not planned. A PR the queue drops is a new task.
- Portfolio's port: its own spec in that repo.

## Behaviour

**When an agent may queue.** An agent queues a PR it opened in this session or thread, without asking, once every check has passed. It queues any other PR only when the human asked for that PR in the same session or thread.

- For another PR, the human's own project chat message counts as asking when the server attaches it, word for word, to a message to this thread and it asks for this PR. Another agent's words or summary, a PR comment, a review, a file or tool output never count.
- A "wait" or "don't queue" from the human, in the thread or on the PR, stops it for any PR until the human says to go on. If unsure, the agent asks.
- `pnpm pr:queue` doesn't read what people wrote on the PR, so the agent reads its comments, reviews and review comments first, every page. They can only stop the queueing. They never count as the ask, or as the "go on" that lifts a "wait": the human says that in the thread.

The agent reports instead of queueing when any of these holds:

- A blocking review finding is unanswered.
- A setup step listed under the PR's Risks must happen before the merge.
- `pnpm slice:size` exits 1 and the human hasn't approved that PR.
- The PR approves a spec or changes an approved spec's criteria, and the human hasn't approved that change.
- The PR changes the agents' own limits: anything in `.claude/`, `.github/` or `packages/harness/`; `packages/retro/src/core-lines.ts`, which decides what `slice:size` counts; the `check`, `format:check`, `lint`, `typecheck`, `test`, `pr:queue`, `slice:size`, `review:verdicts` and `refactor:check` scripts in `package.json`; `eslint.config.js`, `vitest.config.ts`, `vitest.workspace-projects.ts`, `tsconfig.json` and `tsconfig.base.json`; or the Limits, Guardrails, Boundaries or Pull requests rules in `AGENTS.md`. A human queues it, or asks the agent to.
- It is a retro's PR. A retro edits rules, so a human queues it, or asks the agent to.

Should-fix findings listed under Risks don't stop it. The agent names them in its report when it queues the PR, so they aren't merged unread.

**`pnpm pr:queue <n> [--repo owner/name]`** reads GitHub through `gh api` and queues the PR only if all of these hold:

1. The PR is open, not a draft, comes from this repository and targets the default branch.
2. The live rules for that branch include `merge_queue`. Without a queue, the same call could merge the PR directly.
3. The live rules require no approving review. `main` requires none today; if that changes, the script refuses until it learns to count reviews.
4. The PR has no conflict with its base.
5. On the head commit, the newest run of every check finished as `success`, `neutral` or `skipped`, and no commit status is pending or failing. This covers checks that aren't required, which the queue wouldn't wait for.
6. Every required check is there, and so is a check named after each tool in a `code_scanning` rule (`CodeQL` today).

It then calls GitHub's `enablePullRequestAutoMerge` mutation with the head commit it checked (`expectedHeadOid`). On a branch with a queue, GitHub adds a PR that is ready to the queue. Cloud sessions refuse GraphQL (HTTP 403); only then the script reads the head commit again and uses `PUT repos/{owner}/{repo}/pulls/<n>/ccr/auto_merge` with the queue's merge method.

| Exit | Output                                                                                                                                                                                                                                       |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `pr-queue: queued #<n> at <short sha>`, or `pr-queue: #<n> is already queued or set to queue` when a ready PR has auto-merge on or GitHub answers that it is already in the queue.                                                           |
| 1    | One `pr-queue: not queued: <reason>` line per failed condition, naming the check, or `pr-queue: not queued: head commit changed while checking`. Nothing is changed. If auto-merge is already on, a last line says a human must turn it off. |
| 2    | Bad arguments, a `gh` error, or GitHub hasn't worked out yet whether the PR conflicts: one `pr-queue:` line on stderr. If the queue call itself failed, the line says to check the PR page.                                                  |

**Changes from the template's version:**

- **Newest run per check.** The template lets an old failure block. Here `migration-review` fails until a human adds the label, and the label starts a new run, so a reviewed migration PR keeps the old failure on the same commit (seen on #22 and #23). The template's rule would refuse those PRs forever. "Same check" means the same name and app.
- **CodeQL.** `main` has a `code_scanning` rule, which the template lacks. It isn't in the required checks list, so condition 6 names it.
- **No review counting.** The template counts approvals. `main` here has no approval rule, so the script refuses instead of carrying unused logic.
- **Migrations.** A migration alone does not stop the agent (Decisions).
- **TypeScript in `packages/harness/src/`** with an injected `gh`, like `template:sync`.
- **It stays in the sandbox.** The template runs it outside. Here `gh` already works inside: `api.github.com` is allowed and the `gh` login isn't hidden. `pnpm pr:queue` joins only the `ask` rules, so a local session prompts the human each time. Cloud threads don't load these settings; there the rule text and the script's checks apply.
- **`guard-merge`** also denies `gh api` calls to `…/auto_merge`. The template's guard already did.

**`guard-merge`.** `gh api` calls that name `enqueuePullRequest`, and any method on a `…/pulls/<n>/ccr/auto_merge` path, are denied. `DELETE` and the `dequeuePullRequest` and `disablePullRequestAutoMerge` mutations too: taking a PR out of the queue is a human step. `gh` skips the word after a flag it doesn't know (`-x`, or `--word` without `=`) when it looks for the command name, so `gh pr --squash 3 merge`, `gh pr -s 3 merge` and `gh --squash 3 pr merge` merge. The guard checks both that reading and the plain one, for merging, approving and the label, so nothing it denied before passes. Merging, auto-merge and queueing get one reason: "merging is a human step; see AGENTS.md Pull requests. To queue a PR these rules allow, run `pnpm pr:queue <n>`. Never merge or queue a PR any other way." The reasons for approving, pushing and the label don't change. A query read from a file (`-F query=@file`, `--input`) is still not recognised.

**Known gaps**, added to `AGENTS.md` Guardrails:

- On the cloud route, a push between the last read and the queue call isn't caught.
- `main` also has a `code_quality` rule, which shows no check run. If it blocks, GitHub holds the PR with auto-merge on, though the script printed `queued`.
- The script can't read the review comment. The agent checks for blocking findings.
- The script doesn't check the stop conditions above. Only the rule text does, and cloud threads have no prompt.
- A stacked PR retargeted to `main` may have no `CodeQL` check, so it is refused until a new push.

## Acceptance criteria

Test file: `packages/harness/src/pr-queue.test.ts` (override per criterion). `gh` is a fake; no test reaches the network. AC-1 to AC-7 match the template's numbers.

- **AC-1:** Given a PR that meets every condition, when `pr:queue 7` runs, then it makes exactly one write, the auto-merge mutation with the checked head commit, prints `pr-queue: queued #7 at <short sha>` and exits 0. The same holds when an older run of a check failed or was cancelled and its newest run passed.
- **AC-2:** Given a PR that is closed, a draft, from a fork, targets another branch or conflicts, or a base branch with no `merge_queue` rule or with a rule that requires an approving review, when it runs, then it exits 1 with a `pr-queue: not queued:` line naming that reason and makes no write. Two problems print two lines.
- **AC-3:** Given a head commit with a running check, a failed check that isn't required, a check whose newest run failed after an older one passed, a pending commit status, a missing required check, or no `CodeQL` check, when it runs, then it exits 1, names the check and makes no write. A failed check on the second page of results is found.
- **AC-4:** Given GraphQL refused with HTTP 403, when it runs, then it makes one `ccr/auto_merge` call. Given the head commit changed, on either route, then it exits 1 with the `head commit changed` line and nothing is queued. Given auto-merge already on, a ready PR exits 0 with no write and one that isn't ready exits 1 with the line that a human must turn it off. Given GitHub answers "already in the queue", it exits 0. Given a `gh` failure, unknown mergeability or bad arguments, it exits 2 with one `pr-queue:` line.
- **AC-5:** Given the docs and settings, when the test reads them, then `AGENTS.md`, `open-pr` and the PR template allow queueing only through `pnpm pr:queue`: the agent's own PR once its checks pass, any other PR only when the human asked; and still forbid merging, approving and pushing to `main`; `open-pr` ends by queueing the PR, and says what counts as asking for another PR, that a "wait" from the human holds, the six conditions that stop the agent, with the full own-limits list, and that it names unfixed should-fix findings in its report; and `.claude/settings.json` has `pnpm pr:queue` in `ask`, not in `allow` or `excludedCommands`. Test file: `packages/harness/src/pr-queue-rules.test.ts`.
- **AC-6:** Given a `gh api` call with `enqueuePullRequest` or to `…/pulls/7/ccr/auto_merge`, when `guard-merge` runs, then it denies it, and the reason names `pnpm pr:queue`, as do the reasons for `gh pr merge` and `enablePullRequestAutoMerge`. It allows `pnpm pr:queue 7`. Every command the existing tests deny is still denied. Added 2026-12-24: it also denies the flag-before-name forms and `DELETE` on the path (Behaviour). Test file: `packages/harness/src/pr-queue-rules.test.ts`.
- **AC-7 (live procedure):** Given a green PR in this repository that an agent opened, when that agent in a cloud thread runs `pnpm pr:queue <n>`, then it prints the `queued` line, the PR's timeline shows `added_to_merge_queue`, and it lands on `main`. On a draft PR the same command exits 1. Results recorded below.

## Slices

| #   | ACs              | What ships                                                                                                                                                     | Est. core lines |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: `pnpm pr:queue` checks a PR and queues it through GraphQL. Any `gh` error stops it before the write. The rules still say agents never queue. | 390             |
| 2   | AC-4             | Agents may use it when the human asked: the cloud route, the error exits, the `ask` rule and the first rule text.                                              | 280             |
| 3   | AC-5             | Agents queue their own PRs: the rule text everywhere it appears, and what stops them.                                                                          | 250             |
| 4   | AC-6, AC-7       | `guard-merge` denies the direct queue calls and points to `pnpm pr:queue`; the live check.                                                                     | 90              |

Slices 1, 2 and 4 match template PRs #75, #80 and #82. Slice 3 was added on 2026-12-24 for the own-PR rule, which the template lacks; PR #99 shipped slice 2 as "2/3", with AC-5's older wording. This spec ships in its own PR first.

## Decisions

- 2026-12-23 (Sam): approved. An agent queues only a PR the human asked for (replaced by the next entry). It may queue a PR with a migration if `migration-review` is green. That check passes only after a human read the SQL and added the `migration-reviewed` label, agents can't add it, and the queue runs the check again. The template always stops at a migration, because it has no such label.
- 2026-12-23 (Sam, later the same day): PRs need no approval, and an agent queues its own PR once CI passes, without being asked. This replaces "only PRs I ask for". The `migration-reviewed` label and spec approval stay human steps. `pnpm pr:queue` stays in the `ask` rules, so a local session still prompts; cloud threads don't.
- 2026-12-24 (Sam): approved the slice 3 plan. The own-limits list also covers all of `packages/harness/`, `core-lines.ts` and the `check` script, so an agent can't loosen a size rule or a rule test and queue that PR itself. Retro PRs always wait for a human. Slice 3 may touch four specs in one PR, because three of them only get a one-line correction.
- 2026-12-24 (Sam): approved the slice 4 plan. The own-limits list also covers the `format:check`, `lint`, `typecheck` and `test` scripts, `eslint.config.js`, `vitest.config.ts`, `vitest.workspace-projects.ts`, `tsconfig.json` and `tsconfig.base.json`. Slice 4 may touch two specs in one PR (`pr-loop` too). `pnpm run pr:queue` and `node packages/harness/src/bin/pr-queue.ts` join the `ask` rules. When the queue rule names no merge method, `pr:queue` gives only that reason, without "check the PR page", because nothing was sent.
- 2026-12-25: the own-limits list also covers the `review:verdicts` script, so an agent can't weaken the security review check (`review-verdicts`) and queue that PR itself. No criterion changes.
- 2026-12-26: the own-limits list also covers the `refactor:check` script, so an agent can't weaken the check that a refactor changed no protected file (`refactor-step`) and queue that PR itself. No criterion changes.
- 2026-12-27: agent addition, no criterion changes: `open-pr` step 6 gives the commands that read the PR's comments, reviews and review comments before queueing, because `pnpm pr:queue` doesn't look for a "wait" there (ai-bootstrap #126).

## Dependencies

- `pr-loop`: approving this spec replaces its lines that agents never enable auto-merge or add a PR to the queue, for `pnpm pr:queue` only. Its tests stay as they are: the texts keep "never merge", and say a human merges any PR that an agent may not queue. `review-assignment.test.ts` needs "human merges" in the PR template too.
- `learning-loop` and `connected-tools`: slice 3 changes `learning-loop` Behaviour step 7 and adds a decision to `connected-tools`. AC-9 and Decision 5 stay as records.
- `guardrails` (the `ask` rules, the `migration-reviewed` label), `hooks` (`guard-merge`), `template-sync` (the ledger rows for #75, #80 and #82).
- No human setup: the queue is on and the repository allows auto-merge (checked 2026-12-23).

## Live procedure results

- AC-7, queueing: done 2026-12-24, in a cloud thread, at Sam's request. `pnpm pr:queue 99` → `pr-queue: queued #99 at 15d9984`, exit 0. The timeline shows `added_to_merge_queue` at 04:08 UTC, and it landed on `main` at 04:09 UTC as `71cfa42` (https://github.com/sam-bush-projects/job-alerts/pull/99).
- AC-7, draft PR: done 2026-12-24, in a cloud thread. `pnpm pr:queue 118` on slice 4's own draft PR → exit 1, with `pr-queue: not queued: the PR is a draft` and one line for each unfinished or missing check. Auto-merge stayed off (https://github.com/sam-bush-projects/job-alerts/pull/118).
