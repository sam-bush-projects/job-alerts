---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Merge main before every push

## Problem

An agent branches from `origin/main` once, at the start of a task, and never looks at `main` again. When another PR merges in the meantime, the conflict shows up only on GitHub, after the push, and a human has to ask for a fix. Most agent PRs here edit the same tables (the spec index, `docs/setup.md`, `docs/template-sync.md`), so parallel threads hit this. The maintainer wants the agent to merge the latest `main` into its branch before every push, so that conflicts are resolved in session, and `pnpm check` and the review cover the merged result. The template shipped this as its `merge-main-before-push` spec (sam-bush-projects/ai-bootstrap#42). It follows the plan's AI-led development harness, "Hooks" row (`job-notification-app-project-plan.md`), and picks up the port that `pre-push-review` left for later.

## Scope

**In:**

- A new check in the `review-gate.ts` hook: deny `git push` when a pushed source does not contain `origin/main`.
- `open-pr`: fetch and merge `main` after the commit and before the review and push, for a new PR and for a fix to an open one, with rules for conflicts and stacked slices.
- Docs: the `review-gate` line in `AGENTS.md`, `packages/harness/AGENTS.md`, and a pending row in `docs/setup.md`.

**Out (and where it goes instead):**

- Rebasing onto `main`: not planned. It rewrites pushed history and needs a force-push, which `guard-merge` denies.
- Fetching inside the hook: not planned. Hooks stay offline; `open-pr` fetches just before it merges.
- Warning about conflicts with other open PRs: the `cross-pr-conflicts` port (template PR 49, issue #79).
- Resolving conflicts in CI: the `conflict-autofix` port (template PR 69, issue #86).

## Behaviour

**`review-gate`, new check.** For each source a push sends (the same sources as today):

- It runs `git merge-base --is-ancestor refs/remotes/origin/main <src>` in the repository being pushed.
- Exit 1 (not an ancestor) denies with: `review-gate: denied: <src> is behind origin/main. Run git fetch origin main and git merge --no-edit origin/main, resolve any conflicts, run pnpm check, review again, and push again.`
- Any other failure, such as a missing `origin/main`, denies as a git error that names `origin/main` (fails closed).
- It runs before the review-record check, so the agent merges first and reviews once, on the merged tree.
- It reads the local ref only, so a stale `origin/main` passes. The merge queue, which tests the PR merged with `main`, is the backstop.
- Deletions send no content and stay allowed. `JOB_ALERTS_REVIEW_GATE=off` still allows every push.

**`open-pr` step 2, between the commit and the push.** The tree is clean there, so git never refuses the merge because of local changes.

```bash
git fetch origin main
git merge --no-edit origin/main
```

- **Already up to date:** the tree is unchanged, so an earlier passing review still covers it.
- **Merged cleanly:** run `pnpm check` and the `reviewer` again, because the tree changed.
- **Conflicts:** keep the intent of both sides (in a table, both rows), `git add` the files by name, `git commit --no-edit`, then run `pnpm check` and the `reviewer`.
- **Can't resolve:** a conflict that needs a product decision, any conflict in `packages/db/migrations`, or a merge that fails because `main` changed `.claude/` (read-only to sandboxed Bash). Run `git merge --abort`; if git says there is no merge to abort, `git reset -q` then `git restore .`. Then stop and ask the human to run `git merge origin/main` in the worktree from their own terminal.

"Fixing an open PR" does the same after the fix is committed. No step is added or renumbered, because tests and other files cite `open-pr` steps by number.

**Stacked slices.** The reviewer and `pnpm slice:size` compare a stacked slice with its parent branch. Merging `main` straight into it would make `main`'s new commits look like the slice's own work. So `main` comes in through the parent: update the parent branch first (merge `main`, check, review, push), then run `git merge --no-edit <parent branch>` in the slice's branch. If the parent PR is already queued, or belongs to another session, don't push to it: wait for it to merge, then merge `main` and use `origin/main` as the base.

## Acceptance criteria

Test file: `packages/harness/src/review-gate.test.ts` (override per criterion if needed)

- **AC-1:** Given a temp git repo where `origin/main` has a commit that branch `feature` lacks, and a passing review recorded for `feature`'s tree, when `review-gate` gets `git push origin feature`, then it denies, and the reason starts with `review-gate: denied: feature is behind origin/main` and names `git merge --no-edit origin/main`.
- **AC-2:** Given the same repo, when `feature` merges `origin/main`, then with only the record from before the merge the gate denies with `no passing in-session review`, and after a passing `review-record` run on the merged tree it allows `git push origin feature`.
- **AC-3:** Given a repo with no `origin/main` ref, when `review-gate` gets `git push origin feature`, then it denies with `review-gate: denied: git error` and names `origin/main`. Given a branch behind `origin/main`, then `git push origin --delete feature` is allowed. The existing `pre-push-review` cases still pass, with `origin/main` set to the shared test repo's first commit.
- **AC-4:** Given the docs, then `open-pr` step 2 has `git fetch origin main` and `git merge --no-edit origin/main` after the commit and before `git push origin <branch>`, and "Fixing an open PR" has the same merge before its push; its conflict rule names `git merge --abort` and `packages/db/migrations`; its stacked-slice rule merges the parent branch; "Stop and report if" lists a merge it can't resolve; and the `review-gate` line in `AGENTS.md` says that it denies a branch behind the local `origin/main`. Test file: `packages/harness/src/merge-main-before-push.test.ts`.
- **AC-5 (live procedure):** On the maintainer's machine, in a job-alerts Claude Code session with the hooks loaded, after `git fetch origin main`:
  1. `git switch --no-track -c scratch/merge-main origin/main~1`, commit one new file, have Claude run the `reviewer` (spec path and `origin/main`), then ask it to push without merging. The push is denied with `is behind origin/main`.
  2. Ask Claude to merge `main` as `open-pr` step 2 says, and push. `git merge-base --is-ancestor origin/main HEAD` exits 0, a new review ran, and the push succeeds.
  3. Clean up: `git push origin --delete scratch/merge-main`, which the gate allows.

  If `main~1` to `main` changes `.claude/`, the sandbox blocks step 2's merge: use a later day. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                                                                                                                                    | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `review-gate` denies a push of a branch behind `origin/main`, `open-pr` merges `main` before every push, with the docs, the tests and the live check's row. | 390             |

## Decisions

Approved by the maintainer on 2026-12-24, with the plan and these answers:

- A stacked slice gets `main` through its parent branch, as above. The template merges `main` straight into the slice, which here would count `main`'s changes as the slice's own in the review and in `pnpm slice:size`.
- The agent never resolves a conflict in `packages/db/migrations`: it stops for a human, because every migration needs human review.
- A missing `origin/main` denies, like every other git error in this hook.

## Dependencies

- `pre-push-review` (`review-gate`, `review-record`, their tests), `skills` and `pr-loop` (`open-pr`), `guardrails` (`.claude/` is read-only to sandboxed Bash), `agent-queue` (the merge queue as the backstop).

## Live procedure results

Filled in after merge: date, command, result, link.
