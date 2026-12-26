---
spec: docs/specs/conflict-autofix.md
---

# conflict-autofix: handoff

## Plan

Approved 2026-12-25 by Sam. Answers: as in the spec's Decisions. It covers slice 1 only. Slices 2 to 4 each get a short plan at the start of their own session, because slice 2 depends on what Portfolio's live test shows.

First, a docs PR with the spec, its index row, this file and the leftovers below. Then slice 1's PR.

### Docs PR

1. `docs/specs/conflict-autofix.md`, its row in `docs/specs/README.md`, and this file.
2. `docs/template-sync.md`: rows for #69, #84 and #85 as `pending`. Issues #86, #112 and #113 stay open.
3. Leftovers from #127: ai-bootstrap#86 to `adapted`, `#127` in `docs/template-sync.md`; slice 3 to `merged` in `docs/handoffs/context-budget.md`.

### Slice 1, files in order

1. `packages/harness/src/conflict-autofix.test.ts` (new, red): AC-1 and AC-2, with real git in a temp SHA-256 repo, like `pr-conflicts.test.ts`.
2. `packages/harness/src/conflict-autofix-workflow.test.ts` (new, red): AC-3, the parsed YAML, and the list step run with a stub `gh`.
3. `packages/harness/src/conflict-autofix.ts` and `src/bin/conflict-autofix.ts` (new): the list. It uses `merge-tree.ts` as it is, and Node built-ins only, because CI runs it with no install.
4. `.github/workflows/conflict-autofix.yml` (new): triggers, concurrency and job `find`.
5. Docs: a line and the new paths in `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, and the spec index status. No `AGENTS.md` change: it has 263 bytes free, and slice 3 needs them for its Limits row.

### AC to test

| AC         | Proof                                                    |
| ---------- | -------------------------------------------------------- |
| AC-1, AC-2 | `packages/harness/src/conflict-autofix.test.ts`          |
| AC-3       | `packages/harness/src/conflict-autofix-workflow.test.ts` |

### Differences from the template and Portfolio

- TypeScript in `packages/harness/src/`, and no `pnpm` script: only the workflow runs it.
- Job `find` always runs. Nothing it does needs the Claude token, so the list can be checked before anything writes.
- `CONFLICT_AUTOFIX` turns the fixing on, because the Claude token is already set here.

### Risks

- About 360 core lines (target 400, cap 600).
- The trigger can only be seen working after the merge. The next merge to `main` should show a green `conflict-autofix` run whose summary lists the PRs, or `none`.
- For slice 2: this repo uses SHA-256 object IDs and Portfolio doesn't. That GitHub's API creates and signs a commit here is untested, so slice 2 checks it first. If it fails, the signing question goes back to Sam.
- For slice 2: Portfolio's live test hasn't passed yet. On 2026-12-25 its Claude step failed in two runs before Claude did any work (cause not confirmed). Read how that ended before slice 2.
- Slice 1 changes `.github/`, `.claude/` and `packages/harness/`, so the agent can't queue its PR unless Sam asks.

### Slice 4 plan

Approved 2026-12-25 by Sam. AC-11 and AC-12, about 200 core lines. Files in order:

1. `packages/harness/src/spec-index.test.ts` (new, red), `describe('conflict-autofix')`.
   - AC-11: the real index passes. A copy with two rows swapped, a padded row, or no `<!-- prettier-ignore -->` fails with a message naming the problem. So do a padded header and two rows for the same spec.
   - AC-12: in a temp SHA-256 repo, two branches each add a row in slug order, apart from each other, and run Prettier before committing. They merge with no conflict. A control with both rows in the same gap must conflict.
   - AC-12: README Workflow step 1 and `write-spec` step 11 say "in slug order".
2. `packages/harness/src/spec-index.ts` (new): `checkSpecIndex(readme: string): string[]`, one message per problem, each saying how to fix it. It reads the raw lines, because `table()` in `specs.ts` trims the padding away.
3. `docs/specs/README.md`: rows sorted, unpadded, with the comment; "in rough build order" becomes "in slug order". Only the `conflict-autofix` status text changes.
4. Docs: `write-spec` step 11, `packages/harness/AGENTS.md`, and ai-bootstrap#84 to `adapted` in `docs/template-sync.md`. No root `AGENTS.md` change.

Risks: two new specs whose names sort next to each other still conflict (accepted in the spec). An open PR that edits the index conflicts once with the re-sort. `pnpm format` no longer tidies the index.

### Slices 2 and 5 plan

Approved 2026-12-25 by Sam, as two PRs. The first slice 2 is now slices 2 (AC-4, AC-5) and 5 (AC-6, AC-7), built in the order 2, 5, 3. Slice 5 needs no second approval.

Slice 2, files in order:

1. `packages/harness/src/push-merge.test.ts` (new, red): AC-4 and AC-5, with real git, a local bare SHA-256 repo as `origin` and a stub `gh`. It reuses `conflict-autofix-fixture.ts`.
2. `.github/scripts/push-merge.sh` (new), from Portfolio's `scripts/push-merge.sh` on `master`. Env: `BRANCH`, `GITHUB_REPOSITORY`, `GH_TOKEN`. It differs in three ways: it refuses a conflict under `packages/db/migrations`, it refuses `pnpm-lock.yaml` instead of `package-lock.json`, and the base is `main`. It keeps every refusal Portfolio added, and writes the last one to `$0.reason`.
3. Docs: `packages/harness/AGENTS.md`, the paths in `.claude/rules/pr.md`, the spec and its index row, this file.

Slice 5, files in order (plus two follow-ups from the review of #148 in `push-merge.sh`: refuse a rename onto a path the other side adds, and report a temporary ref it couldn't delete):

1. `conflict-autofix-workflow.test.ts` (red): AC-6 and AC-7. `conflict-autofix.test.ts` (red): a stricter check of GitHub's PR list (`labels` items, missing `draft` or `auto_merge`).
2. `.github/workflows/conflict-autofix.yml`: job `fix`, from Portfolio's current version without its last step, which is slice 3.
   - Only while `CONFLICT_AUTOFIX` is `on`. `sonnet`, `medium`. The action commit that `pr-review.yml` pins.
   - `allowed_bots: github-merge-queue[bot]`, because the queue's merges start the run. The spec doesn't name it: add a Decisions entry.
   - The prompt says "Change them only with the Edit tool: the Write tool and shell redirects are denied." (Portfolio #243).
   - `--settings` denies edits outside the checkout and `git ... --output`, so Claude can't change the copied script. Test this too.
3. `.github/workflows/pr-review.yml`: `allowed_bots: claude[bot]`, and its last step doesn't count the `<!-- conflict-autofix -->` comment.
4. `packages/harness/src/conflict-autofix.ts`: the stricter input check.
5. Docs: the `docs/models.md` row, `.claude/rules/pr.md`, the spec index row, this file. No root `AGENTS.md` change in either slice.

Printing the actions Claude was denied (Portfolio #242) goes in slice 3, with the last step of `fix`.

### Slice 3 plan

Reviewed by the building session on 2026-12-25: Sam approves specs only. AC-8 and AC-9; AC-10 runs after the merge. Files in order:

1. `packages/harness/src/conflict-autofix-workflow.test.ts` (red): AC-8 and AC-9, with a stub `gh` in `packages/harness/test-fixtures/conflict-autofix/gh-report.js`. The AC-6 test expects the new `pull-requests: write`.
2. `.github/workflows/conflict-autofix.yml`, job `fix`, from Portfolio's current version:
   - The merge step outputs `main_sha`, `started` (seconds) and `files` (a JSON array of names) on every conflict, and `conflict=true` only when Claude may try.
   - The Claude step gets `continue-on-error: true`.
   - A last step, `if: always()` and `main_sha` set. In order: the branch contains `main_sha` (GitHub's compare API) → stop. Claude was skipped (a migration conflict) → label. `push-merge.sh.reason` starts with `GitHub: ` → fail, no label. Claude broke, and it wasn't turns (`error_max_turns`) or time (595 seconds) → fail, no label. Otherwise → label.
   - It prints what Claude was denied and said (Portfolio #242), never as a workflow command. The comment is written first and the label last, so a labelled PR always has its comment. Only a comment by `github-actions[bot]` is edited.
   - The job token gets `pull-requests: write`. File names go in an indented code block.
3. Docs: `.claude/rules/pr.md`; one `AGENTS.md` Limits row (trim elsewhere: the cap is 83 bytes away); `docs/setup.md` rows for the app, both labels and the variable, and AC-10 under Pending live procedures; `open-pr` (remove the label after the push, read an autofix's resolution before queueing); `packages/harness/AGENTS.md`; `docs/template-sync.md` (#69 and #85 to `adapted`); the spec's Decisions and index row; this file.

Differences from Portfolio: a migration conflict is labelled although Claude never ran, and git object IDs here are SHA-256.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-98sjpa | #129 |
| 2   | merged    | claude/project-thread-btjnq5 | #148 |
| 3   | in review | claude/project-thread-drp2wy |      |
| 4   | merged    | claude/project-thread-wo0nfr | #130 |
| 5   | merged    | claude/project-thread-g5e7sz | #151 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. What is left is AC-10, the live test, once slice 3 has merged and the maintainer has done the `conflict-autofix` rows in `docs/setup.md`. Start line: `Run AC-10 of docs/specs/conflict-autofix.md and record the result`, from latest `main`. If it passes, the same PR sets the spec to `implemented`, updates its index row, and removes or updates its rows in `docs/setup.md`.

Read: the spec (AC-10, Human steps, Live procedure results) and Portfolio's result under Results in its `docs/specs/conflict-autofix.md`.

Lessons:

- The last step of `fix` decides by the merge step's `conflict` output if Claude was allowed to try. The Claude step's own outcome is also `skipped` when someone cancels the run, which must not label the PR.
- When a PR isn't fixed, the last step's log says what Claude was denied and what it said.
- The pinned Claude action commit differs from the one Portfolio's live test used, so AC-10 is its first proof.
- `AGENTS.md` is almost at both its caps (18000 bytes, 200 lines): a new line needs a trim first.
- The hook tests need Node 26.
- In a git worktree, `pr-loop` AC-2 and `skills` AC-3 fail (`.git` is a file there). Run `pnpm check` in a full checkout.
