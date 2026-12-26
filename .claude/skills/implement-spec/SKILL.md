---
name: implement-spec
description: Builds an approved spec, one slice per session, by running the five subagents in order, with a human approving the plan. Use when a spec in docs/specs/ has status approved and the human asks to build it.
---

# implement-spec

You are the main session. You run the subagents in `.claude/agents/` one after another, pass each the right inputs, and check their claims yourself. Subagents never start subagents.

## Read first

- The spec. Its frontmatter must say `status: approved`. Its Slices table sets the order of the work.
- `docs/handoffs/<slug>.md`, if it exists: the approved plan, the state of each slice, and what the last session learned.
- `AGENTS.md` (in context): Subagents, Limits, Definition of done, Boundaries.
- `docs/specs/subagents.md` and, for the `refactorer`, `docs/specs/refactor-step.md`: what each agent gets and returns.
- The agent files: `.claude/agents/planner.md`, `.claude/agents/test-writer.md`, `.claude/agents/implementer.md`, `.claude/agents/refactorer.md`, `.claude/agents/reviewer.md`.

## Steps

1. Check the spec says `status: approved`. Fetch the base ref, so the reviewer diffs against current main: `git fetch origin main`.
2. Look for `docs/handoffs/<slug>.md`, on `main` and on the branches of this spec's open PRs or unfinished slices (`git ls-remote --heads origin`, and the branch the human's start line names): a slice's row reaches `main` only when its PR merges. Read the newest one. With no handoff, run `planner` with the spec path. It returns a plan with an AC → test map, an Invariants table, one section per slice and questions. For a partly built spec (some slices already merged), tell it which, so it plans the remaining slices.
3. Show the plan to the human, with each question, its options and your recommended default. **Wait for the human to approve the plan.** Then write `docs/handoffs/<slug>.md` from `docs/handoffs/_template.md`: the approved plan and the answers under Plan, and every slice in Slices as `not started`, except that a slice of a partly built spec that has already merged is `merged`, with its branch and PR. Later agents read the plan from that file, not from a retelling.
   With a handoff, read it instead of running `planner`, and use the plan in the file with no new approval. First check each slice marked `in review`: if its PR has merged, set it to `merged`, with its PR; if it has no merged PR, ask the human whether to finish it, wait or stack on it. Then finish the slice that is `in progress`, on its branch, or else build the first one that is `not started`. If the slice needs something the plan doesn't cover, stop and ask.
4. A session builds exactly one slice. For each slice, a new session runs steps 5 to 15 once, then ends. Give each agent the slice: its number and its criteria from the spec's Slices table.
5. Run `test-writer` with the spec path, the slice and the approved plan. It writes failing `AC-n:` tests for that slice's criteria and shows why each fails.
6. Re-run the new tests yourself (`pnpm exec vitest run <path>`) and confirm they fail for the reason the report gives: a missing module or missing behaviour, not a typo in the test.
7. Run `implementer` with the spec path, the slice, the approved plan and the test report. It changes source and docs until `pnpm check` passes. It never edits tests, fixtures or criteria.
8. Run `refactorer` once per slice, with **only** the spec path, the slice and the base ref (for a stacked slice, the previous slice's branch). Skip it when no source file changed (docs or configuration text only), and say so. Don't run it again after review fixes.
   - Before it, save the output of `git status --short -uall` in `$TMPDIR`, note the slice's file list (`git diff --merge-base <base> --name-only`, plus the untracked files), and run `pnpm refactor:check --start` and keep the hash it prints. The slice's latest work isn't committed, so git can't restore it; the snapshot holds it.
   - After it, compare `git status --short -uall` with the saved output, and run `pnpm check` and `pnpm refactor:check <tree>` (the kept hash) yourself. The command reports protected files, such as tests, fixtures, specs and migrations, but not a source file outside the slice.
   - If the check fails or that command exited non-zero, a test, fixture, spec or migration changed, a file outside the slice's list changed or was added, or the agent hit its turn cap, undo the refactor with `pnpm refactor:check --undo <tree>`. It puts the files back to the snapshot, those outside the slice too, and removes added ones. If it exits 2, it names what it couldn't restore. A file under `.claude/`, which Bash can't change: restore it with Write (`git show <tree>:<path>` prints it), then run `--undo` again to confirm. A file added there can't be deleted from Bash: ask the human to delete it before step 9, because the review gate counts untracked files. Then run `pnpm check` again and go on to the review with the `implementer`'s code. A failed refactor never blocks a slice.
9. Update the handoff, so that the review covers it: set the slice's row to `in review` with its branch (the one step 13 commits on), and write Next session (the start line `Build slice <n> of docs/specs/<slug>.md` for the next slice, with `from branch <branch>` when it must not start from `main`, or that every slice is built; what to read; and what this session learned). Then run `reviewer` with **only the spec path and the base ref** (for example `docs/specs/<slug>.md` and origin/main; for a stacked slice, the previous slice's branch). Never pass it a summary, the plan, the test report, the refactor report or your reasoning.
10. Blocking findings about code or docs go back to `implementer`; test gaps go to `test-writer`. Then run `reviewer` again, again with only the spec path and the base ref. After 2 review rounds that still have blocking findings, stop and ask the human.
11. When an agent hits its `maxTurns` (see Limits in `AGENTS.md`), its output is partial. Tell the human what is done and ask before going on. The `refactorer` is the exception: step 8 undoes it and goes on.
12. Verify it yourself. A report is a claim, not proof: run `pnpm check`, `git status` and `git diff`, and read the whole diff. Check that no test, fixture or spec was edited after the test-writer's run, by the `implementer` or the `refactorer`, every criterion of the slice has its `AC-n:` test (`grep -rn "AC-n:" apps packages e2e`), and the docs the change affects are updated.
13. Run `pnpm slice:size` (for a stacked slice, `--base <previous slice branch>`) and show its line. Check that the handoff names this slice's branch and its Next session is current. Then commit the slice, with the handoff, push its branch and open its PR with `open-pr` (give it step 8's result for the PR body's `Refactor:` line), without asking: the human approved the spec and the plan, and `open-pr` step 6 says whether you may queue it. Commit on a slice branch, never on `main`, as `open-pr` step 2 says (branch from an up-to-date `main`, no Claude trailer, stage named files). A stacked slice gets its own branch, cut from the previous slice's branch named in the handoff, and its PR targets that branch.
14. If the spec has a live-procedure criterion, note it for the human: it is run and recorded after merge.
15. Give the human the PR link and the start line, and ask before the next slice: wait for this PR to merge, or stack the next slice on it. Then stop and end the session. The next slice starts in a new session.

## Never

- Never start on a spec that is not `approved`, or before the human approves the plan.
- Never give `reviewer` anything but the spec path and the base ref.
- Never run more than 2 review rounds with blocking findings without asking the human.
- Never edit tests yourself to make them pass, and never let `implementer` or `refactorer` do it.
- Never tell the human the work is done before you ran `pnpm check` and read the diff.
- Never start a second slice in the same session, even if the context seems to have room. If it is summarized mid-slice or passes half the window, finish the step, set the slice's row to `in progress` with its branch, write in Next session which step comes next, tell the human, and end the session. Work that can't be committed yet (`pnpm check` fails, or no passing review) stays uncommitted: write where it is (machine, worktree path, branch) in the handoff's Next session and in the start line you give the human, because an uncommitted handoff is only in that worktree. In the cloud, where the container can be lost, save a patch outside the container (project files), if such a folder exists, and name it there. Never skip the hook to save the work.
- Never merge, push to `main` or force-push. Push and open the PR only through `open-pr`, after a passing review.

## Stop and report if

- The spec is not `approved`, or the human rejects the plan.
- `test-writer` or `implementer` reports a test that looks wrong. Show the test and the criterion to the human.
- A change is needed outside the plan's files or the spec's **In** scope.
- Blocking findings remain after 2 review rounds.
- An agent other than the `refactorer` stops at its turn limit.
- `pnpm check` fails for a reason unrelated to the change.
- A slice is too big: its core lines pass `Core lines per slice, hard cap`, or its criteria pass `Acceptance criteria per slice` (`AGENTS.md` Limits). Over the core-lines target but within the cap is no stop: the reason goes under the PR's Risks.

## Report

```markdown
## implement-spec: <spec slug>

### Plan

<approved when, and by whom>

### Slice

| Slice | ACs | Tests (red first, reason) | Refactor (its changes, nothing to change, undone and why, or skipped) | Review rounds | PR |

### Next session

`Build slice <n> of docs/specs/<slug>.md` (or "None": every slice is built)

### Checks

- `pnpm check` → <last line, from your own run>

### Open items

- live procedures after merge, human setup, partial agent runs (or "None")
```
