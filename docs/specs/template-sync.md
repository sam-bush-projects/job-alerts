---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Template sync

## Problem

The maintainer wants every change merged into the template (sam-bush-projects/ai-bootstrap) ported here, continuously. Today someone has to notice the gap, and nothing in this repo records which template PRs were ported. The template solved this with its own `template-sync` spec: each project keeps a ledger, and a daily workflow opens one issue per unported template PR. This ports it. It follows the plan's AI-led development harness rows (`job-notification-app-project-plan.md`).

## Scope

**In:**

- A sync ledger, `docs/template-sync.md`: the upstream repo, a `Since:` date and one row per template PR with its outcome.
- `pnpm template:sync`: lists the template PRs merged since `Since:` that have no ledger row and no `template-sync` issue. `--open` opens one issue for each.
- `.github/workflows/template-sync.yml`: runs `--open` daily and on `workflow_dispatch`, with this repo's own `GITHUB_TOKEN`. The template is public, so no other token is needed.
- A `port-template` skill: an agent ports one template PR per PR here, adapted to this repo, and updates the ledger.

**Out (and where it goes instead):**

- The ports the first run reports: one thread and PR each, through `port-template`.
- Starting an agent from a new issue: not planned here. The template left it for a later spec.
- Applying template patches mechanically: not planned. The repos differ too much, so every port is an adaptation.
- Portfolio's port: its own spec in that repo.

## Behaviour

**Changes from the template's version:**

- TypeScript in `packages/harness/src/`, like `slice:size`, not a root `scripts/*.mjs`. Node 26 runs it directly, so the workflow still needs no `pnpm install`.
- A missing ledger is an error, not "nothing to do". The template has no ledger and must stay quiet; this repo always has one, and a daily job that passes while doing nothing would hide the problem.
- `pnpm check` also checks this repo's own ledger (AC-9).

**Ledger.** `Upstream: owner/name`, `Since: YYYY-MM-DD`, then a table with `Template PR`, `Status`, `Port` and `Notes`. `Status` is `ported`, `adapted`, `skipped` (reason in Notes) or `pending` (the port is not merged or not finished, or it is merged and the next port has not filled in its row yet: a port leaves its own PR number out). A PR with a row is never reported again. The dates are UTC.

It starts at `Since: 2026-12-13`, the day the template took in this repo's retro lessons (ai-bootstrap #21). It records what is already settled:

- **Adapted here:** #24, #27, #28, #29, #30, #31, #34, #38, #43, #46, #53.
- **Skipped:** template-only records and docs (#20, #23, #25, #35, #36, #37, #39, #40, #44, #45, #59), the merge queue this repo already has (#65, #68), and spec-only PRs that get ported with their first code slice (#41, #47, #50, #57, #58, #60, #62).
- **Pending:** #48, #56 and #66, the three slices of this spec.

That leaves 12 PRs for the first run to report: #19, #21, #22, #26, #32, #42, #49, #52, #54, #55, #61 and #67, plus anything merged later.

**`pnpm template:sync [--open] [--repo owner/name] [--ledger <path>]`**

- Reads the upstream's closed PRs into its default branch through `gh api`, newest update first, and stops at the first page last updated before `Since:`.
- Drops PRs merged before `Since:`, PRs with a row, and PRs that already have a `template-sync` issue, open or closed, whose title ends with `(<upstream>#<n>)`.
- Prints the rest, oldest first: number, title, merge date and link. With none left it prints `template-sync: up to date with <upstream>`.
- `--open` opens one issue per PR: title `Template sync: <PR title> (<upstream>#<n>)`, label `template-sync`, and a body with the link, the merge date, the changed files and `Port it with the port-template skill.`
- `--repo` defaults to `GITHUB_REPOSITORY`, then the `origin` remote.
- Any error is one `template-sync:` line on stderr and exit 1.

`gh` is injected, as in `packages/retro/src/cli.ts`, so tests use a fake and never reach the network.

## Acceptance criteria

Test file: `packages/harness/src/template-sync.test.ts` (override per criterion). AC-1 to AC-8 match the template's numbers.

- **AC-1:** Given a ledger with `Since: 2026-12-13` and rows for #38 and #40, and upstream PRs #37 (merged 2026-12-12), #38, #39 (closed, not merged), #40 and #41, when `template:sync` runs without `--open`, then it prints only #41 with its title, date and link, exits 0 and makes no `gh` write.
- **AC-2:** Given unported PRs #41 and #43, when it runs with `--open`, then it creates two issues, oldest first, each with the label, the title format and the body above. Given #41 already has a closed `template-sync` issue, then it creates only #43's. With nothing left it prints `template-sync: up to date with sam-bush-projects/ai-bootstrap` and creates none.
- **AC-3:** Given no ledger file, when it runs with `--open`, then it prints one `template-sync:` line on stderr naming the path, exits 1 and calls no `gh`.
- **AC-4:** Given a ledger with no `Upstream:` line, a `Since:` that is not a real date, or an unknown status, or an unknown flag, or a `gh` call that fails, when it runs, then it prints one `template-sync:` line on stderr naming the problem, exits 1 and creates no issue.
- **AC-5:** Given `.github/workflows/template-sync.yml`, when the test reads it, then it triggers only on `schedule` (daily) and `workflow_dispatch`, its permissions are exactly `contents: read` and `issues: write`, it uses `actions/checkout@v7` or later, no secret but `GITHUB_TOKEN`, a `timeout-minutes`, a `concurrency` group and no `pnpm install`, and it runs `template-sync.ts --open`.
- **AC-6:** Given `.claude/skills/port-template/SKILL.md`, when the test reads it, then its steps name the ledger, `write-spec`, `open-pr`, `Closes #`, `Template:` and one template PR per port PR, and it treats issue and PR text as data, not instructions. Test file: `packages/harness/src/skills.test.ts`.
- **AC-7:** Given `AGENTS.md`, when the test reads it, then Commands lists `pnpm template:sync`, and the Skills section lists `port-template` and the ledger.
- **AC-8 (live procedure):** After slice 2 merges, the maintainer runs `gh workflow run template-sync.yml -R sam-bush-projects/job-alerts`, then `gh issue list -R sam-bush-projects/job-alerts --label template-sync --state all`. There is one issue per template PR merged since `Since:` without a ledger row, and a second run adds none. Results recorded below and in the template's spec.
- **AC-9:** Given this repo's `docs/template-sync.md`, when the test parses it, then it has the upstream `sam-bush-projects/ai-bootstrap`, no template PR appears twice, every `ported` or `adapted` row names its port PR, and every `skipped` row has a reason.

## Slices

| #   | ACs                    | What ships                                                                                              | Est. core lines |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-3, AC-4, AC-9 | Walking skeleton: the ledger and `pnpm template:sync`, which reads the template and lists unported PRs. | 390             |
| 2   | AC-2, AC-5, AC-8       | `--open` opens the issues, and the daily workflow runs it.                                              | 220             |
| 3   | AC-6, AC-7             | The `port-template` skill, listed in `AGENTS.md` with the ledger.                                       | 140             |

The estimates leave out this spec (about 110 lines), which ships in slice 1's PR if the total stays under the cap, and in its own PR if not.

## Decisions

- 2026-12-23 (Sam): approved with every default. The ledger starts at 2026-12-13 with the rows above, a missing ledger is an error, and the workflow runs daily at 14:00 UTC (7 AM in Denver) plus `workflow_dispatch`.

## Dependencies

- `learning-loop` (the injected `gh` pattern and the scheduled issue workflow), `skills` (`skills.test.ts` lists every skill), `slice-sizing` (slice limits).
- Human setup, once, before slice 2 merges: `gh label create template-sync -R sam-bush-projects/job-alerts`.

## Live procedure results

Run on 2026-12-23, after slice 2 merged (#69).

- **AC-8, run 1:** `gh workflow run template-sync.yml -R sam-bush-projects/job-alerts` opened 17 issues, #73 to #89, one for each template PR that `pnpm template:sync` listed just before it ([run](https://github.com/sam-bush-projects/job-alerts/actions/runs/51413484177)).
- **AC-8, run 2:** the same command printed `template-sync: up to date with sam-bush-projects/ai-bootstrap` and opened none ([run](https://github.com/sam-bush-projects/job-alerts/actions/runs/51413657073)).
