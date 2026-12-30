---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Conflicts between open PRs

## Problem

GitHub only checks whether a PR conflicts with `main`. Two open PRs that edit the same lines (the spec index, `docs/setup.md`, `docs/template-sync.md`) both look fine until one merges, and then the other needs a fix. `merge-main-before-push` brings in `main` before each push, but `main` doesn't hold the other open PRs yet. The maintainer runs parallel threads and wants these conflicts named while the PRs are still open. The template shipped this as its `cross-pr-conflicts` spec (sam-bush-projects/ai-bootstrap#49 and #54). It follows the "Hooks" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- `pnpm pr:conflicts`: simulates merging this branch with each open PR, using local git only.
- `open-pr` runs it before every push and lists what it finds under the PR's Risks.
- A CI workflow that checks every pair of open PRs and keeps one comment on each PR that conflicts.

**Out (and where it goes instead):**

- Turning on a merge queue (the template's slice 3): already on here.
- Resolving conflicts in CI: the `conflict-autofix` port (issue #86).
- Two PRs that merge cleanly but break each other's tests: the merge queue catches these.
- Rebasing onto, or editing, the other PR: not planned. The human picks the merge order.

## Behaviour

**`pnpm pr:conflicts [--head <ref>] <ref>...`** uses `git merge-tree --write-tree` (git 2.38 or later), so it changes no file, index or ref. `--head` defaults to `HEAD`, and the output says `HEAD` whatever `--head` is. A ref `origin/pr/<n>` is shown as `#<n>`, any other by its name. A ref given twice is checked once. For each ref:

1. Already contained in `--head` (this branch's own PR, or a stacked slice's parent): skipped silently.
2. Conflicts with `origin/main`: reported as skipped and not counted, because GitHub already shows it.
3. Otherwise it is merged with `--head` in memory.

| Case                               | stdout                                                                                                                     | Exit |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---- |
| No refs                            | `pr-conflicts: no open PRs to check`                                                                                       | 0    |
| No conflicts                       | `pr-conflicts: no conflicts (open PRs checked: <m>)`                                                                       | 0    |
| Conflicts                          | `pr-conflicts: HEAD conflicts with #<n> in <path>, <path>` per PR, then `pr-conflicts: conflicts with <k> of <m> open PRs` | 1    |
| Skipped (step 2), before the above | `pr-conflicts: #<n> conflicts with origin/main (GitHub shows it), skipped`                                                 |      |
| Unknown ref, old git, git error    | nothing; one `pr-conflicts:` line on stderr                                                                                | 2    |

**`open-pr`**, in step 2 and in "Fixing an open PR", after the merge of `main`, its check and its review, and just before the push:

```bash
gh api 'repos/{owner}/{repo}/pulls?state=open&base=main&per_page=100' --jq '.[].number'
git fetch origin +refs/pull/<n>/head:refs/remotes/origin/pr/<n> ...
pnpm pr:conflicts origin/pr/<n> ...
```

- No open PRs: skip the other two commands.
- Exit 0: push.
- Exit 1: push anyway. List each conflict under the PR's Risks (`Conflicts with #<n> in <paths>. Whichever merges second merges main again.`) and name the PRs in the report, so the human can pick the merge order.
- Exit 2, or a failed `gh` or `git fetch`: push, and list the error under Risks as a skipped check.

**`.github/workflows/pr-conflicts.yml`** runs `pr-conflicts --all --json` over all open PRs into `main`. That mode checks every pair, leaves out PRs that conflict with `main` and pairs where one PR contains the other, and prints `{"mainConflicts": ["12"], "comments": {"14": "<markdown>"}}`. The workflow then:

- creates or edits one comment, starting `<!-- pr-conflicts -->`, on each PR in `comments`: a table of the other PRs and the files;
- edits that comment to `No conflicts with other open PRs.` once the PR has none. A PR that never conflicted gets no comment. A PR that now conflicts with `main` was not checked, so its comment says that instead;
- fetches each open PR's head on its own. A failed fetch is tried again twice, 5 seconds apart: GitHub can take a few seconds to make the ref of a new PR, and the network can fail. A PR that still fails is left out of that run: the job summary names it, and its comment stays as it is;
- is never a required check, and never goes red because of a conflict;
- queues its runs (`queue: max`) and cancels none. `pnpm pr:queue` refuses a PR with a cancelled check, so the template's cancel-in-progress would block green PRs here.

## Acceptance criteria

Test file: `packages/harness/src/pr-conflicts.test.ts` (override per criterion if needed)

- **AC-1:** Given a temp SHA-256 git repo with `origin/main` and branches `head`, `pr/1` (edits the same line of `docs/specs/README.md` as `head`) and `pr/2` (edits another file), when `pr-conflicts --head head pr/1 pr/2` runs, then stdout has `pr-conflicts: HEAD conflicts with pr/1 in docs/specs/README.md` and `pr-conflicts: conflicts with 1 of 2 open PRs`, it exits 1, and `git status --porcelain` and `git for-each-ref` are unchanged. With `pr/2` only, it prints `pr-conflicts: no conflicts (open PRs checked: 1)` and exits 0.
- **AC-2:** Given the same repo, then a ref already in `head` is not counted; a ref that conflicts with `origin/main` prints `conflicts with origin/main (GitHub shows it), skipped` and is not counted; `pr/1` given twice counts once; `refs/remotes/origin/pr/7` is shown as `#7`; no refs prints `pr-conflicts: no open PRs to check` and exits 0; an unknown ref prints one `pr-conflicts:` line on stderr, nothing on stdout, and exits 2.
- **AC-3:** Given the docs, then `open-pr` step 2 and "Fixing an open PR" name `pnpm pr:conflicts` after `git merge --no-edit origin/main` and before the push; step 2 has the three commands above, and says that a conflict goes under Risks and does not stop the push; `package.json` has the `pr:conflicts` script; `AGENTS.md` Commands lists it. Test file: `packages/harness/src/cross-pr-conflicts.test.ts`.
- **AC-4:** Given a temp repo where `pr/1` and `pr/2` conflict in `a.md`, `pr/3` merges cleanly with both and `pr/4` conflicts with `origin/main`, when `pr-conflicts --all --json pr/1 pr/2 pr/3 pr/4` runs, then it exits 0, `mainConflicts` is `["pr/4"]`, and `comments` has only `pr/1` and `pr/2`, each starting with `<!-- pr-conflicts -->` and with a table row naming the other PR and `a.md`. A path containing `|` is escaped in the cell.
- **AC-5:** Given `.github/workflows/pr-conflicts.yml`, then it runs on `pull_request` into `main` (`opened`, `synchronize`, `reopened`, `ready_for_review`, `closed`); its concurrency group has `queue: max` and no `cancel-in-progress: true`; its permissions are only `contents: read` and `pull-requests: write`; it checks out the default branch, so no PR's script runs; it skips the comment step for forks; and it runs no `pnpm` or `npm` command. Test file: `packages/harness/src/cross-pr-conflicts.test.ts`.
- **AC-6 (live procedure):** After slice 2 merges, open two scratch PRs that add different text to the same new file, and a third that adds another file. Both conflicting PRs get one comment naming each other and the file; the third gets none; no run is cancelled. Close the first PR: the second's comment changes to `No conflicts with other open PRs.` Close all three and delete their branches. Results recorded below.
- **AC-7:** Given the two shell steps of `.github/workflows/pr-conflicts.yml`, run by the test with stubs for `gh`, `git`, `node` and `sleep` and the real `jq`, when the fetch of one open PR's ref fails once, then that PR is checked. When it fails three times, then the step exits 0, passes the other PRs to `pr-conflicts --all --json`, and names the PR in the job summary, and the comment step makes no write for it. A PR in `mainConflicts` that has a comment still gets the text that it was not checked. Test file: `packages/harness/src/cross-pr-conflicts.test.ts`.

## Slices

| #   | ACs              | What ships                                                                                                                          | Est. core lines |
| --- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: `pnpm pr:conflicts` compares this branch with every open PR, and `open-pr` runs it before every push (issue #79). | 300             |
| 2   | AC-4, AC-5, AC-6 | The CI check: `--all --json`, and the `pr-conflicts` workflow that keeps one comment on each conflicting PR (issue #82).            | 330             |
| 3   | AC-7             | One failed fetch no longer fails the `pr-conflicts` run: it is tried again, then that PR is left out and named.                     | 250             |

## Decisions

Approved by the maintainer on 2026-12-25, with the plan for both slices and these answers:

- A conflict does not stop the push. Most are table rows that the second PR to merge fixes in minutes, and stopping would stall parallel threads.
- CI does not go red on a conflict. Only the merge order fixes it, and a red check would stop `pnpm pr:queue` for both PRs.
- The spec and the plan land in their own PR, before slice 1.

Approved by Sam on 2026-12-30 (decision card in the project thread), from the template's sam-bush-projects/ai-bootstrap#148 (slice 3, AC-7). That PR also makes the runs wait instead of cancelling each other, which this repo has had since slice 2. All open PRs are fetched in one command today, so one failed fetch fails the run, and `pnpm pr:queue` refuses the PR until someone runs it again.

| Option                                                                    | Basis    | Evidence                                                                                                                                            | Source                                                                                           |
| ------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Try each PR's fetch three times, then leave that PR out (recommended)** | data     | 1 of 333 runs here failed, on a network error in this fetch, and needed a re-run. The template also failed on a new PR whose ref was not there yet. | `gh api repos/sam-bush-projects/job-alerts/actions/runs/52614271203/attempts/1 --jq .conclusion` |
| Keep the single fetch                                                     | judgment | No change to make, but a failed run still needs a re-run by hand before the PR can be queued.                                                       |                                                                                                  |

## Dependencies

- `merge-main-before-push` and `pr-loop` (`open-pr`), `agent-queue` (why no run may be cancelled), `slice-sizing`.

## Live procedure results

AC-6, done 2026-12-25 in a cloud thread, on `main` at `3f09d9d`, with three draft PRs:

- #123 and #124 add different text to `docs/scratch/conflict-check.md`; #125 adds `docs/scratch/other-file.md`.
- #123 and #124 each got one comment, naming the other PR and `docs/scratch/conflict-check.md` (https://github.com/sam-bush-projects/job-alerts/pull/123#issuecomment-8055987915, https://github.com/sam-bush-projects/job-alerts/pull/124#issuecomment-8055987601). #125 got none.
- #123 closed: the comment on #124 was edited to `No conflicts with other open PRs.` within 20 seconds.
- The three `opened` runs started within two seconds of each other. Every run finished as `success`; none was cancelled.
- All three PRs are closed, unmerged. The cloud thread's git access refused to delete the branches (HTTP 403), so deleting `scratch/pr-conflicts-1`, `-2` and `-3` is a human step.
