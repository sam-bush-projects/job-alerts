# packages/retro — AGENTS.md

Dev-only. Reads the week's merged PRs through `gh` and prints a markdown summary for the weekly retro. Not imported by any app.

Package: `@job-alerts/retro`. Root rules in `/AGENTS.md` still apply. Spec: `docs/specs/learning-loop.md`.

## Commands

```bash
pnpm retro:collect --since YYYY-MM-DD [--until YYYY-MM-DD]   # default: the 7 days before today; needs `gh auth login`
pnpm --filter @job-alerts/retro test
pnpm --filter @job-alerts/retro typecheck
```

A week of 127 PRs takes about 3.5 minutes. Give the command a timeout over that; `retro.yml` stops after 10 minutes.

## Map

- `src/github.ts`: `readMergedPrs` reads the range's PRs with `gh api`, every list page by page (no `--paginate`: it can stop after the first page in a cloud thread). The run list holds only a run's last attempt, so it also reads each earlier one of a re-run that counts, one request each.
- `src/collect.ts`: pure `summarizePr` and `renderSummary` over `gh`'s JSON. A `Totals:` line adds up the count columns (`?` core lines left out). The table has a `Core lines` column before Flags.
- `src/core-lines.ts`: `isCoreFile` (the core-lines rule, also used by `packages/harness/src/slice-size.ts`) and `prCoreLines(files)`: additions plus deletions of core files, or `?` without file stats. GitHub's per-file stats include whitespace-only changes, so the column can read higher than `pnpm slice:size`. GitHub lists at most [3000 files](https://docs.github.com/rest/pulls/pulls#list-pull-requests-files) and [250 commits](https://docs.github.com/rest/pulls/pulls#list-commits-on-a-pull-request) per PR, and [1,000 runs](https://docs.github.com/rest/actions/workflow-runs#list-workflow-runs-for-a-repository) per branch.
- `src/cli.ts`: `run(argv, gh)` validates dates (exit 2 on bad input), calls `gh` and renders. `gh` is injected, so tests use the fake in `src/fake-gh.ts`.
- `src/bin/collect.ts`: the `pnpm retro:collect` entry. Wires the real `gh` with `execFile`.
- `test-fixtures/`: REST-shaped JSON for the CLI tests.

## Rules

- Read-only: only `gh api` GET requests, with no flags. Never a write.
- A commit counts as a merge if `parents` is 2 or more, or its headline starts with `Merge branch `, `Merge remote-tracking branch `, `Merge pull request ` or `Merge commit ` (a missing `parents` counts as 1).
- A run counts only if it is `CI` or `PR review` and its `headSha` is one of the PR's commit oids; branch names get reused (`isOwnCiRun`). Each failed attempt of it counts. Runs with no `headSha` are skipped with a stderr warning.
- Tests run offline with a fake `gh`; never call the real one.
