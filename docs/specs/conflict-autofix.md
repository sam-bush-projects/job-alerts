---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Fix open PRs' merge conflicts when main moves

## Problem

When one PR merges, other open PRs that touched the same lines start to conflict with `main`, most often in the spec index, `docs/setup.md` and `docs/template-sync.md`. The maintainer then has to ask Claude, PR by PR, to merge `main` again. The template fixes this in CI (sam-bush-projects/ai-bootstrap#69): each merge starts a workflow in which Claude merges `main` into the PRs that now conflict. That workflow can't be copied as it is. It pushes unsigned commits, and `main` here requires signed ones. It would also resolve database migrations, and its pushes would turn the PR review red. This follows the "Hooks" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- `.github/workflows/conflict-autofix.yml`: after each merge, finds the open PRs that conflict with `main`, has Claude resolve each one, and pushes a **signed** merge commit. If Claude can't, it labels the PR and comments.
- `packages/harness/src/conflict-autofix.ts` (finds the PRs) and `.github/scripts/push-merge.sh` (checks and pushes the result).
- `pr-review.yml` accepts the pushes this workflow makes.
- A spec index that rarely conflicts: rows in slug order, not padded (sam-bush-projects/ai-bootstrap#84).

**Out (and where it goes instead):**

- Merging or queueing a PR, or any push to `main`: never. This only updates PR branches.
- PRs from forks: never, their content is untrusted. Dependabot's PRs: Dependabot rebases its own.
- Conflicts in `packages/db/migrations`: always a human (`open-pr` step 2).
- Rebasing: never, it needs a force-push.
- Running `pnpm` or repo code in the fix job: never, it would run next to a write token. The PR's own CI checks the result.
- Warning about conflicts between two open PRs: `cross-pr-conflicts`, already here.
- Counting these commits in the retro: not needed. `retro:collect` already leaves out merge commits, and it counts only comments that start with `## Review:` as reviews.

## Behaviour

**Trigger.** `workflow_run` of `CI` (`requested`, branch `main`), only when that run's event is `push`, so a PR's own run starts nothing. Also `workflow_dispatch` with an optional `pr` number. The Claude action rejects a plain `push` trigger. One run at a time, never cancelled halfway.

**Off switch.** The job that changes PRs runs only while the repository variable `CONFLICT_AUTOFIX` is `on`. The template uses a missing `CLAUDE_CODE_OAUTH_TOKEN` as its off state, but that secret is already set here for the PR review.

**Job `find`** (read-only, 5 minutes) always runs. It checks out `main`, fetches every open PR head as `refs/remotes/origin/pr/<n>`, and runs `node packages/harness/src/bin/conflict-autofix.ts --list [--only <n>]` with GitHub's list of open PRs on stdin. It writes the result to the job summary. The script:

- simulates each merge with `merge-tree.ts` and changes no file or ref;
- prints `[{"number", "branch", "files"}]`, oldest PR first, at most 5; stderr says how many are left for the next run;
- skips, with a reason on stderr: forks, Dependabot, drafts, PRs with auto-merge on, PRs labelled `conflict-autofix-failed` or `no-conflict-autofix`, PRs with no history in common with `main`, and branch names outside `A-Za-z0-9._/-` or starting with `-` or `refs/`. `--only <n>` skips every other PR and allows a draft;
- exits 2 with one `conflict-autofix:` line on stderr and nothing on stdout for bad input, a missing ref or an old git.

**Job `fix`** (one PR at a time, 15 minutes):

1. Checks out the PR branch without saved credentials and runs `git merge --no-commit --no-ff origin/main`. If that is clean, it stops.
2. If a conflicted file is under `packages/db/migrations`, it skips Claude and goes to step 6.
3. Copies `push-merge.sh` from `origin/main` to the runner's temp folder, so a PR can't change it.
4. Runs the Claude action, pinned to the same commit as `pr-review.yml`, as the Claude GitHub App (no `github_token`, so its push starts the PR's CI). Claude edits the conflicted files, stages them and runs the copied script. It can run nothing else that writes: no `git commit`, `git push`, `pnpm`, `npm`, `npx` or `node`. The PR's own `.claude/` and `.mcp.json` don't load. Limit: 20 turns.
5. Claude keeps both sides' intent. It keeps each file's final newline. If a conflict needs a product decision, it changes nothing and stops.
6. The last step checks that the PR branch now contains the merged `main` commit. If not, it adds the `conflict-autofix-failed` label and one `<!-- conflict-autofix -->` comment that names the files. If the Claude step broke for a reason that isn't the PR's (token, quota, outage), or GitHub refused to create or sign the commit, the job fails without a label, so the next merge tries again.

**`push-merge.sh`** refuses, with one `push-merge:` line and exit 1, if:

- a file is still unmerged, a conflict marker is left, or a file changed that had no conflict;
- a conflicted file is under `packages/db/migrations`, is `pnpm-lock.yaml`, is binary, or was deleted or renamed on one side;
- a workflow file changed on both sides, because the Claude app can't push new workflow content.

Otherwise it uploads the merged files under a temporary ref and creates the merge commit through GitHub's API, which signs commits an app makes. It moves the PR branch only if GitHub reports the commit as verified and the move is a fast-forward, and always deletes the temporary ref.

**PR review.** The push comes from `claude[bot]`, and the action refuses bots it isn't told about. A red review would make `pnpm pr:queue` refuse the PR. So `pr-review.yml` lists exactly `claude[bot]` in `allowed_bots`, and its last step doesn't count the `<!-- conflict-autofix -->` comment as a review.

**`open-pr`.** After a label: merge `origin/main` by hand (step 2), review, push, then remove the label. Before queueing a PR whose last push was an autofix, the agent reads that resolution (`git show --remerge-diff <sha>`), because no in-session review saw it.

**Spec index.** Rows are in slug order, one unpadded line each, under `<!-- prettier-ignore -->`. `pnpm check` fails otherwise.

## Acceptance criteria

Test file: `packages/harness/src/conflict-autofix.test.ts` (override per criterion if needed)

- **AC-1:** Given a temp SHA-256 git repo where PR 1 conflicts with `origin/main`, PR 2 doesn't, and PRs 3 to 9 conflict but are a draft, labelled `conflict-autofix-failed`, labelled `no-conflict-autofix`, from a fork, by Dependabot, with auto-merge on, and with an unsafe branch name, when `--list` runs, then stdout has only PR 1 with its files, stderr has a reason for each of 3 to 9, it exits 0, and no file or ref changed. With `--only 3` it lists PR 3.
- **AC-2:** Given 7 conflicting PRs, when `--list` runs, then it lists the 5 oldest and stderr says 2 are left; given bad JSON, a missing ref, a wrong argument or git older than 2.38, it exits 2 with one `conflict-autofix:` line on stderr and empty stdout.
- **AC-3:** Given `conflict-autofix.yml`, when the test reads it, then its triggers, `if:` and concurrency are as in Trigger; job `find` has only `contents: read` and `pull-requests: read`, checks out the default branch with full history and runs no `pnpm` or `npm`; and when its list step runs against a stub `gh`, the job summary names each PR to fix, or says `none`. Test file: `packages/harness/src/conflict-autofix-workflow.test.ts`.
- **AC-4:** Given a resolved merge and a stub GitHub API that answers `verified: true`, when `push-merge.sh` runs, then the commit it creates has the staged tree and exactly two parents (the PR head, then `main`), sets no author or committer, the PR branch is updated without force, the temporary ref is gone, and it exits 0. Test file: `packages/harness/src/push-merge.test.ts`.
- **AC-5:** Given each refusal listed under `push-merge.sh`, an answer of `verified: false`, or a refused branch update, when `push-merge.sh` runs, then it exits 1 with one `push-merge:` line naming the reason, the PR branch hasn't moved, and no temporary ref is left. Test file: `packages/harness/src/push-merge.test.ts`.
- **AC-6:** Given job `fix`, when the test reads it, then it runs only while `CONFLICT_AUTOFIX` is `on`, takes one PR at a time with a 15-minute timeout, skips Claude when a conflicted file is under `packages/db/migrations`, copies `push-merge.sh` from `origin/main`, passes no `github_token`, loads user settings only, has `--max-turns 20`, allows exactly `Read`, `Edit`, `Grep`, `Glob`, `git status`, `git diff`, `git log`, `git show`, `git add` and the copied script, and no shell step contains a branch name, file name or input directly. `docs/models.md` has its row. Test file: `packages/harness/src/conflict-autofix-workflow.test.ts`.
- **AC-7:** Given `pr-review.yml`, when the test reads it, then `allowed_bots` is exactly `claude[bot]`; and when its last step runs against a stub `gh` whose only new comment starts with `<!-- conflict-autofix -->`, it exits 1. Test file: `packages/harness/src/conflict-autofix-workflow.test.ts`.
- **AC-8:** Given the last step of `fix`, when it runs against a stub `gh`, then a branch that contains `main` gets no label; one that doesn't, or that conflicts in `packages/db/migrations`, gets the label and one comment, which a second run edits instead of adding another; running out of turns or time also labels; a broken Claude step or a refusal by GitHub exits non-zero and labels nothing. Test file: `packages/harness/src/conflict-autofix-workflow.test.ts`.
- **AC-9:** Given the docs, when the test reads them, then `.claude/rules/pr.md` describes the workflow and says that it never touches forks, `main` or `packages/db/migrations`; the `AGENTS.md` Limits have the 20 turns, 15 minutes and 5 PRs per run that match the files; `docs/setup.md` has a row for each human step below; and `open-pr` removes the label after the push and reads an autofix's resolution before queueing. Test file: `packages/harness/src/conflict-autofix-workflow.test.ts`.
- **AC-10 (live procedure):** Given slice 3 is merged and the human steps are done, when scratch PR A merges and scratch PR B conflicts with it in a text file and scratch PR C in a binary file, then one run finishes green; B gets a merge commit by `claude[bot]` that GitHub shows as Verified, its CI starts, its `review` check isn't red because of the bot, and GitHub allows B into the merge queue; C gets the label and one comment and no push; and the next merge skips C. Scratch files go under `docs/` and are removed after.
- **AC-11:** Given the spec index, when `pnpm check` runs, then the real file passes, and a copy with two rows swapped, with a padded row, or without the `prettier-ignore` line fails with a message naming the problem. Test file: `packages/harness/src/spec-index.test.ts`.
- **AC-12:** Given two branches that each add an index row in slug order, not next to each other, when git merges them, then there is no conflict; and the README Workflow and `write-spec` say "in slug order". Test file: `packages/harness/src/spec-index.test.ts`.

## Slices

| #   | ACs               | What ships                                                                                                                                         | Est. core lines |
| --- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3  | Walking skeleton: each merge starts the workflow, which lists the PRs that now conflict in its summary. No PR is changed.                          | 360             |
| 2   | AC-4, AC-5        | `push-merge.sh`: checks a resolved merge and pushes it as a signed commit. Nothing calls it until slice 5.                                         | 400             |
| 3   | AC-8, AC-9, AC-10 | The label and comment when Claude can't, the docs and the live test. The maintainer turns it on after this slice, which closes issue #86.          | 300             |
| 4   | AC-11, AC-12      | A spec index that rarely conflicts, checked by `pnpm check` (issue #112). Independent of the others, so it can be built at any time.               | 200             |
| 5   | AC-6, AC-7        | Claude resolves each listed PR, and the PR review accepts the push. Built after slice 2, before slice 3. It stays off: the variable isn't set yet. | 300             |

## Decisions

Approved by the maintainer on 2026-12-25, with the slice 1 plan and these answers:

- GitHub's API signs the merge commit as the Claude app, with no new secret, as in Portfolio. Not an SSH signing key on the maintainer's account: the commits would show as the maintainer's, and anyone who got the key could sign as them.
- PRs with auto-merge on are skipped. The fix could merge before anyone read it.
- Drafts are skipped, because an agent is usually mid-fix. A manual run with `pr` does fix one.
- An agent may queue its own PR after an autofix, once every check has passed and it has read the resolution.
- The spec index goes in slug order. It loses the "rough build order", which the Phase column still shows in part.
- 2026-12-25 (with the slice 2 plan): the first slice 2 is split in two, because Portfolio's version of it came out at 549 core lines with less in it. Slice 5 is the second half. The criteria don't change.
- 2026-12-25 (checked before slice 2): GitHub's API creates and signs a two-parent merge commit in this SHA-256 repo. A temporary workflow made one with the job token, and GitHub answered `verified: true` (https://github.com/sam-bush-projects/job-alerts/actions/runs/51858876178). AC-10 checks the same for the Claude app.
- 2026-12-25 (with the slice 2 plan): `push-merge.sh` saves its last refusal in `<its own path>.reason`, starting with `GitHub: ` if GitHub refused. Slice 3's last step reads it, so a problem on GitHub's side doesn't label the PR.
- 2026-12-25 (slice 5): job `fix` passes `allowed_bots: github-merge-queue[bot]`, because the merge queue's merges start the run and the action refuses unlisted bots.
- 2026-12-25 (slice 5): `push-merge.sh` also refuses a rename onto a path that the other side adds or renames another file to. It counts as "renamed on one side", but git reports it as an add/add conflict.
- 2026-12-25 (slice 3): `push-merge.sh` still succeeds when it can't delete the temporary ref, and says so in the job summary.
- 2026-12-25 (slice 3): job `fix`'s job token gets `pull-requests: write`, for the label and the comment.
- 2026-12-25 (slice 3): a migration conflict is labelled and commented, though Claude never ran.
- 2026-12-25 (slice 3): the last step prints what Claude was denied and said.
- 2026-12-30 (port of sam-bush-projects/ai-bootstrap#147): the prompt also tells Claude to keep each file's final newline, and how to check it before it runs `push-merge.sh`. A merge dropped one on #166, and Claude can't run Prettier there. No criterion changes. Sam agreed to the rule for the template on 2026-12-30.

## Dependencies

- `cross-pr-conflicts` (`merge-tree.ts`), `pr-loop` (`pr-review.yml`), `agent-queue` (`pnpm pr:queue` refuses a red check), `model-selection` (`docs/models.md`), `guardrails` (`migration-review`), `context-budget` (263 bytes free in `AGENTS.md`).

## Human steps

After slice 3 merges, before AC-10:

1. Claude GitHub App: check that `job-alerts` is included in the `sam-bush-projects` installation at https://github.com/apps/claude. Verify: the installation page lists it.
2. Labels: `gh label create conflict-autofix-failed -R sam-bush-projects/job-alerts` and `gh label create no-conflict-autofix -R sam-bush-projects/job-alerts`. Verify: `gh label list -R sam-bush-projects/job-alerts` shows both.
3. Turn it on: `gh variable set CONFLICT_AUTOFIX --body on -R sam-bush-projects/job-alerts`. Verify: `gh variable list -R sam-bush-projects/job-alerts` shows it.

To turn it off: `gh variable set CONFLICT_AUTOFIX --body off -R sam-bush-projects/job-alerts`. To skip one PR: add the `no-conflict-autofix` label.

## Live procedure results

- **AC-10:** 2026-12-26 UTC, passed, in two runs instead of one. Cloud thread, with scratch PRs A ([#162](https://github.com/sam-bush-projects/job-alerts/pull/162)), B ([#160](https://github.com/sam-bush-projects/job-alerts/pull/160), text conflict) and C ([#161](https://github.com/sam-bush-projects/job-alerts/pull/161), binary conflict):
  - A merged as `199af10`. Its description said "should fix" followed by B's number, which GitHub read as a closing keyword, so B closed with it. [The run A started](https://github.com/sam-bush-projects/job-alerts/actions/runs/51887147118) therefore handled C only. B was reopened and fixed by [a manual run](https://github.com/sam-bush-projects/job-alerts/actions/runs/51887300573) (`workflow_dispatch` with B's number). Both runs finished green. One run that fixes one PR and labels another was not seen.
  - B got the merge commit `77e48a4` by `claude[bot]`: two parents, shown as Verified, both PRs' lines kept, no other change. Its CI started without help, every check passed, `review` included, and `pnpm pr:queue 160` put it in the merge queue.
  - The merge also brought `conflict-autofix.yml` and `review-verdicts.yml` into B, which only `main` had changed. The Claude app may push that.
  - C got the `conflict-autofix-failed` label and one comment naming `docs/scratch-autofix.bin`. Nothing was pushed: its head stayed `c1bfad3`.
  - [The next merge's run](https://github.com/sam-bush-projects/job-alerts/actions/runs/51887664198) (#163) logged `conflict-autofix: PR 161 skipped: labelled conflict-autofix-failed`. C was then closed unmerged, and the PR that added this record removed the scratch files.
  - [A later run](https://github.com/sam-bush-projects/job-alerts/actions/runs/51888731105) resolved a real conflict in `docs/setup.md`, on the PR that added this record (#166). It kept the right rows but dropped the file's final newline, so `check` and `review` went red for that, not because of the bot, and a session had to run Prettier. Claude can't run it there: `node` and `pnpm` are denied.
