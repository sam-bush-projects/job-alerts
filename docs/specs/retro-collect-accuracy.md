---
status: implemented
phase: Foundations
packages: [retro, harness]
---

# Retro collect accuracy

## Problem

The first retro (`docs/retros/2026-W49.md`) found that `pnpm retro:collect` miscounts in ways that send a retro after the wrong cause. PRs #2 and #4 both used the branch `conf/harness-setup`, so each was charged the other's two failed CI runs. The `learning-loop` reviews raised four smaller gaps. This follows the plan's "Learning loop" row (harness table in `job-notification-app-project-plan.md`), and refines `learning-loop` AC-1, AC-3 and AC-4 without changing them.

## Scope

**In:**

- CI runs counted only for the PR's own commits.
- Merge commits detected by git's own merge headlines only.
- `fix` follow-ups matched as a conventional-commit type only.
- The weekly issue covers the last full Monday to Sunday, and its title names that Monday.

**Out (and where it goes instead):**

- Counting runs by the PR's merge commit: not planned. Runs on `main` aren't the PR's own failures.

## Behaviour

- **CI runs:** read with `gh api` from `actions/runs?branch=<head>`. Only runs whose `head_sha` is one of the PR's commit `oid`s count. Each failed attempt of such a run counts (`retro-collect-complete.md`).
- **Merge commits:** a commit is a merge if `parents >= 2`, or its headline starts with `Merge branch `, `Merge remote-tracking branch `, `Merge pull request ` or `Merge commit `. Any other headline starting `Merge` is a normal commit.
- **Fix follow-ups:** a title matches `/^fix(\(|!|:)/i`.
- **Week:** `retro.yml` passes `--since` and `--until`: the last full Monday to Sunday (UTC), worked out from the calendar and not from 7 days back. GitHub can start the job late: the run of Monday 2026-12-14 started on Tuesday at 04:07 UTC, so its issue (#46) covered Tuesday to Monday. `retro` skill step 1 passes both dates too. The command's own default stays the 7 days before today.
- **Issue title:** `Retro: week of <since>`, where `<since>` is that Monday.

## Acceptance criteria

Test file: `packages/retro/src/accuracy.test.ts` unless noted. All offline.

- **AC-1:** Given two merged PRs with the same head branch, and four failed `CI` runs, two on each PR's own commit SHAs, then each PR has 2 CI failures, not 4. A failed run whose `headSha` matches none of the PR's commits isn't counted.
- **AC-2:** Given commits with no `parents` field and these headlines, then:
  - `Merge branch 'main' into feat/x`, `Merge remote-tracking branch 'origin/main' into feat/x` and `Merge pull request #3 from o/b` are not counted;
  - `Merge duplicate keyword handling`, with no Claude trailer, counts as 1 human commit.
- **AC-3:** Given titles `fix: a`, `fix(ci): b`, `Fix!: c` and `fixtures: add careers pages`, then the first three are flagged `fix-follow-up` and the fourth is not.
- ~~AC-4~~ (removed: `retro-collect-complete.md` reads every page, so no list is cut off at a limit)
- **AC-5:** Given `.github/workflows/retro.yml`, when its steps run with a fixed clock on Monday 2026-12-28, Tuesday 2026-12-29 or Sunday 2027-01-03 (UTC), then each time they collect with `--since 2026-12-21 --until 2026-12-27` and title the issue `Retro: week of 2026-12-21`. When the collector fails, the job fails and opens no issue. Given the `retro` skill, then step 1's command has `--since` and `--until`. Test file: `packages/harness/src/learning-loop.test.ts`.
- **AC-6:** `pnpm check` passes.
- **AC-7:** Given a PR whose runs include 2 failed `CI` runs with no `headSha` and 1 on the PR's own commit, then the PR has 1 CI failure, and stderr has `warning: skipped 2 runs with no headSha`. The exit code is 0.

## Decisions

Resolved with the product owner on 2026-12-07.

1. **A run with no `headSha` isn't counted.** That happens with older `gh` versions. `retro:collect` writes `warning: skipped <n> runs with no headSha` to stderr and still exits 0 (AC-7).
2. **The weekly issue covers the last full Monday to Sunday (UTC)** (Sam, 2026-12-30). AC-5 changed after approval, from 7 days back, because of the late runs. Same rule as the template's `retro-collect-week` spec.

## Dependencies

- `learning-loop`: refines how its AC-1, AC-3 and AC-4 are computed. It changes none of its criteria. AC-5 replaces the "previous 7 days" of its Decision 1 with the last full calendar week.
