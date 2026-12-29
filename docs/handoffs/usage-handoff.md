---
spec: docs/specs/usage-handoff.md
---

# usage-handoff: handoff

## Plan

Reviewed 2026-12-28 by the main session. A port: read the named ai-bootstrap PRs and Portfolio's version (`.claude/hooks/`, `scripts/handoffs.mjs`, `harness/usage-handoff.test.js`) for the code. All tests are unit tier in `describe('usage-handoff')`: AC-7 and AC-8 in `packages/harness/src/handoffs-cli.test.ts`, the rest in `usage-handoff.test.ts`. AC-6 is live. Each slice adds its `docs/template-sync.md` rows and updates the index row, `packages/harness/AGENTS.md` and this file.

One home per rule: valid usage windows and file paths in `.claude/hooks/statusline.ts` (imported by `usage-watch.ts`); a filled `Now:` line in `nowLine()` and a finished spec in `finishedStatus()`, both in `handoffs.ts`; a merged branch in `addsNothing()` in `merge-tree.ts`.

`AGENTS.md` starts at 17,996 bytes and 199 lines (limits 18,000 and under 200), so each slice shortens it first. It is at 17,935 bytes and 199 lines after slice 3. Check with `pnpm check` that no test pins a text before you count on removing it.

### Slice 1 (AC-1, AC-2, AC-3, AC-6; ai-bootstrap #111, #114)

1. Tests: `usage-handoff.test.ts`. For no usable Node, put a fake `node` that prints `v18.0.0` first on `PATH`, with an empty `HOME`. `hooks.test.ts` AC-1: five events, two `PostToolUse` groups. `guardrails.test.ts` AC-3: add `UserPromptSubmit`.
2. `.claude/hooks/statusline.ts`: runs under `import.meta.main`, built-ins only. A failed write still prints the line.
3. `.claude/hooks/usage-watch.ts`: the Limits value is the **third** column here and the second in Portfolio, so its regex would silently fall back to 85. Test a row of 90 with 87% used.
4. `.claude/hooks/run.sh`: without Node, exit 0 for the two scripts, 2 otherwise.
5. `.claude/settings.json`: `statusLine`, `UserPromptSubmit`, and a second `PostToolUse` group with no matcher, after `after-edit` (`hooks` AC-10 runs the first group). Timeout 10. `.gitignore`: both JSON files.
6. `AGENTS.md`: join the two intro paragraphs; drop the last sentence of Learning loop (the `retro` skill has it); shorten the `github` setup in Connected tools (the command is in `docs/setup.md`). Add the Limits row and the Hooks bullet.
7. `.claude/rules/hooks.md`; `docs/setup.md` (keeping your own status line, the AC-6 row); ledger rows #111, #114, and #125 as `skipped`.

### Slice 2 (AC-4, AC-5; ai-bootstrap #112)

1. `handoffs.ts`: `nowLine()`. After the frontmatter parse, `spec: none` checks only that, before `specProblem()`.
2. `_template.md`: one `Now:` line directly under the start line (`section()` stops at a `# ` line inside a code fence), and a sentence on `spec: none`. No line may start with "Approved" (`approval-rules` AC-1).
3. `implement-spec` step 9, step 13 and the mid-slice rule, and `open-pr` step 2 name the `Now:` line. Keep the step numbers.
4. `AGENTS.md`: drop "(`pnpm check` checks the file)" in Sessions, "Explain what behaviour changed … migration details." in Pull requests, and "Don't claim success before validation is complete." Add both rules to the "Hand off when" bullet. Keep "PR is open", "summarized", "half the window" and "not reviewed again".

### Slice 3 (AC-7, AC-10; ai-bootstrap #113)

1. `handoffs-cli.ts` returns `{ stdout, stderr, code }` like `prConflicts()`, with a thin `bin/handoffs.ts`. It reuses `git()`, `failure()`, `section()`, `table()` and `nowLine()`. Only `open:` lines. `finishedStatus()` strips a trailing `# comment`.
2. Give the test repos an `origin/main` already, so slice 5 doesn't change them. Test from a subfolder, and outside git with `GIT_CEILING_DIRECTORIES`.
3. `package.json` script; `.github/security-paths.txt`: `handoffs-cli.ts`, `handoffs.ts`, `frontmatter.ts` (`review-verdicts` AC-3).
4. `resume` skill: the description has "Use when"; write origin/main without backticks (`skills` AC-3 reads it as a path); the human runs `pnpm install` and a fast-forward that touches `.claude/`; read the handoff again after `git switch`, and look for one that is only on a pushed branch.
5. `skills.test.ts`: nine skills. `README.md` names the other skills.
6. `AGENTS.md`: drop the `pnpm db:readonly-role` command line (kept in Connected tools). Add `pnpm handoffs` and `resume`, the latter at the end of the `retro` bullet.

### Before slice 4: two docs-only PRs (ai-bootstrap #119)

Read each handoff in full, and move follow-ups that are still open to the PR's Risks. Listed again on 2026-12-29: 14 were finished, with `unsupported-sites` new since the plan.

- A (done, branch `claude/project-thread-qvwag7`): `agent-queue`, `conflict-autofix`, `context-budget`, `review-verdicts`. The known parser gaps moved into `docs/specs/review-verdicts.md`.
- B (done, branch `claude/project-thread-hul3gl`; the list was still right): `auth-magic-link`, `commit-conventions`, `cross-pr-conflicts`, `evidence-based-recommendations`, `network-policies`, `refactor-step`, `setup-check`, `unsupported-sites`, `watch-dashboard`, `worker-egress`.

### Slice 4 (AC-9; ai-bootstrap #121, part of #124)

1. `handoffs.ts`: a finished spec gives only `spec is <status>; delete this handoff`.
2. `session-per-slice.test.ts` AC-1: require only `_template.md`.
3. `docs/specs/README.md` step 6 and `implement-spec` step 14: the PR that finishes a spec deletes its handoff.

### Slice 5 (AC-8; the rest of ai-bootstrap #124)

1. `merge-tree.ts`: `addsNothing(cwd, base, baseTree, ref)` with `--allow-unrelated-histories`. Exit 1 means no, above 1 throws. Leave the other exports alone.
2. `handoffs-cli.ts`: the `cleanup:` lines, with full ref names, all computed before anything is printed. Test a conflicting branch, an orphan branch, a tag with the branch's name and a run from a linked worktree.
3. `AGENTS.md`: ", cleanup due" on the `pnpm handoffs` line.
4. Left from slice 3: an unreadable handoff file gives a stack trace instead of one `handoffs:` line.

### Answers

- `guardrails` AC-3 lists the same events as `hooks` AC-1: slice 1 changes its test, recorded in the spec's Decisions.
- The plan ships with the spec, in its own PR before slice 1, which keeps slice 1 under the cap.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-togo71 | #232 |
| 2   | merged      | claude/project-thread-gi5w0h | #233 |
| 3   | merged      | claude/project-thread-8liwt2 | #239 |
| 4   | in review   | claude/project-thread-0n2eja |      |
| 5   | not started |                              |      |

## Next session

Start line: `Build slice 5 of docs/specs/usage-handoff.md`, in a new session, after slice 4's PR has merged.

Now: branch claude/project-thread-0n2eja, slice 4 built, nothing uncommitted, last `pnpm check` passed, next action: once its PR has merged, build slice 5 from latest `main`.

Read: the spec, and slice 5 of the plan above.

Lessons:

- Slices 2 to 5 change the agents' own limits, so each needs Sam's ask before its PR is queued (`open-pr` step 6). Sam's ask of 2026-12-28 covered slice 1 only.
- `nowLine()` takes the whole handoff text and returns the text after `Now:`, or undefined (a line that still has a template placeholder counts as unfilled). Only `spec: none` requires the line, so `pnpm handoffs` prints `Now: none` for a handoff without it.
- `pnpm check` needs Node 26. A cloud container has 22: install `node@26` outside the repo and put it first on `PATH`.
- `pnpm check` fails on an `adapted` ledger row with no PR number: commit it as `pending`, then fill it in once the PR exists.
- Cloud threads may load another repo's agents. Tell each one to follow this repo's `.claude/agents/<name>.md`.
- `connected-tools` AC-8 wants Connected tools to say how to set `GITHUB_MCP_TOKEN`, which this plan had missed.
- `finishedStatus(root, spec)` in `handoffs.ts` returns `implemented`, `superseded` or undefined, also when the spec can't be read. `checkHandoffs()` uses it, and slice 5 does for its first `cleanup:` line. `handoffFiles()` is the one list of handoff files.
- `pnpm handoffs` lists a handoff with broken frontmatter as open, so its work isn't hidden.
- The tests of `pnpm handoffs` look only at its `open:` lines, so slice 5 can print more. Its `resume` skill already describes the `cleanup:` lines.
- Still open from slice 1: a window counts as already warned only when `resets_at` is exactly the same, so a reset time that shifts by a second would warn again. Not seen so far.
- Slice 5 leaves AC-6 (live) open, so its PR keeps this handoff and the spec `approved`. The PR that records AC-6 sets `implemented` and deletes this file (`implement-spec` step 14).
- The ledger's ai-bootstrap #124 row stays `pending` until slice 5 ports the rest: slice 5 sets it to `adapted`, with its PR.
