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

Slice 5, files in order:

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

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-98sjpa | #129 |
| 2   | in review   | claude/project-thread-btjnq5 |      |
| 3   | not started |                              |      |
| 4   | merged      | claude/project-thread-wo0nfr | #130 |
| 5   | not started |                              |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 5 of docs/specs/conflict-autofix.md`, in a new session, from latest `main` once slice 2 has merged. Slices 1, 2 and 4 are built. Slice 3 comes after slice 5.

Read: the spec, "Slices 2 and 5 plan" above (approved, so no new approval), and Portfolio's `conflict-autofix.yml` and its test on `master`.

Lessons:

- The spec index is checked now (`spec-index.ts`): add or edit a row in slug order, as one unpadded line. `pnpm format` doesn't fix it; the failure message shows the corrected line.
- AC-6's tool list alone doesn't keep Claude from changing the copied `push-merge.sh`: `git diff --output` and `Edit` can write outside the checkout. Portfolio denies both in `--settings`. Slice 5 must add that, with a test.
- `conflict-autofix-fixture.ts` has the temp repo and PR objects for slices 2 and 3 too.
- Job `find` already writes the `prs` output. Slice 5 adds it to the job's `outputs:` and drops the "Nothing is changed yet" line.
- The workflow test runs `if:` and the concurrency group as JavaScript, so those use only `github.*`, `==`, `&&`, `||` and `format()`.
- In a git worktree, `pr-loop` AC-2 and `skills` AC-3 fail (`.git` is a file there). Run `pnpm check` and commit in a full checkout.
- GitHub signs an API-made merge commit in this SHA-256 repo (spec, Decisions). The proof with the Claude app is AC-10.
- `push-merge.sh` writes only its own one line to stderr and its last refusal to `$0.reason`. Run it as a copy outside the checkout, as the test does, so that file isn't written into the PR.
- It refuses a rename against an edit too, which Portfolio's version accepts.
