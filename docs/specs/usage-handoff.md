---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
evidence-date: 2026-12-27
---

# usage-handoff: hand off before a usage limit, and pick work up easily

## Problem

A claude.ai subscription has a 5-hour and a 7-day usage limit. A session that hits one stops mid-step, and the next session has to rebuild what it was doing from the diff. The model never sees how close the limit is. Starting again is also harder than it should be: nothing lists which handoffs are open, and finished handoffs and merged branches pile up. This ports the template's spec of the same name (sam-bush-projects/ai-bootstrap #111 to #114, #119, #121 and #124) and extends the `Skills` row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- A project status line that saves the usage percentages, and a `usage-watch` hook that tells the model to hand off when one passes a threshold.
- A rule to keep the handoff current after every step, with a `Now:` line in the handoff template.
- Handoffs for work without a spec (a CI fix, a retro).
- `pnpm handoffs`, which lists open handoffs and the cleanup that is due, and a `resume` skill that uses it.
- Finished handoffs are deleted, and `pnpm check` fails on one that stays.

**Out (and where it goes instead):**

- Waiting for the limit to reset and going on: a setting of Claude Code itself, and a human's choice.
- Handing off when the context fills up: `session-per-slice` already covers it.
- A warning in cloud threads: not planned. They don't run this status line or these hooks. The rule to keep the handoff current still covers them.
- API-key and gateway sessions (`rate_limits.spend_limit`): not planned.
- Deleting remote branches, or any branch without asking: never automatic.

## Behaviour

**Status line.** Claude Code gives the usage percentages only to the status line. `.claude/settings.json` sets `statusLine` to run `.claude/hooks/statusline.ts` through `run.sh`. It reads JSON from stdin:

- With `rate_limits.five_hour` or `rate_limits.seven_day`, it writes `.claude/usage.json`, `{"at": <epoch s>, "five_hour": {"used_percentage": n, "resets_at": t}, "seven_day": {…}}`, and prints `<model> · 5h 23% · 7d 41%`. A window that is absent from the input is left out of both.
- With neither, it leaves the file alone and prints `<model>`.
- On bad input it prints nothing and exits 0.

It replaces a personal status line in this repo. `docs/setup.md` says how to keep your own.

**Hook.** `.claude/hooks/usage-watch.ts` runs on `UserPromptSubmit` and on `PostToolUse` for every tool, with a 10 s timeout. It reads `.claude/usage.json` and the `Usage handoff threshold` row of `AGENTS.md` Limits (percent; 85 if the row is missing). For each window at or over the threshold that hasn't reset yet, it adds one line to the model's context:

`usage-watch: 5-hour limit at 87% (resets 2026-12-17 22:00 UTC). Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the session. Commit and push only as AGENTS.md Boundaries allow.`

- It warns once per session and window, and remembers that in `.claude/usage-warned.json`. A new window, or another session, is warned again.
- It is silent in subagents, which can't hand off.
- It fails open: with no file, a corrupt file or any error, it prints nothing and exits 0. It uses Node built-ins only, so it works before `pnpm install`.
- Git ignores both JSON files.

**Launcher.** `run.sh` exits 2 when it finds no Node. On `UserPromptSubmit`, exit 2 blocks the prompt, so a machine without the right Node could not even ask for help. For `statusline.ts` and `usage-watch.ts` it exits 0 instead, with its message on stderr. The other hooks keep exit 2.

**Handoffs.** `AGENTS.md` Sessions says to update the handoff's `Now:` line after every finished step, and to hand off at the usage threshold. `Now:` is a line in **Next session** with the branch, uncommitted files, the last `pnpm check` result and the next action. `implement-spec` and `open-pr` name it where they write Next session. A handoff with `spec: none` needs only a **Next session** with a `Now:` line.

**`pnpm handoffs`** (`packages/harness/src/bin/handoffs.ts`) is read-only, never fetches, and works from a subfolder. It prints:

- `open: docs/handoffs/<file> · <first slice not merged, with its state> · Now: <text>` for each open handoff, by file name. The middle part is `no slices` for `spec: none`, and `all slices merged` when only a live check is left. With no `Now:` line it says `Now: none`. With no open handoff it prints `handoffs: nothing to pick up`.
- `cleanup: docs/handoffs/<file> (spec <status>)` for a handoff whose spec is `implemented` or `superseded`.
- `cleanup: branch <name> (merged into origin/main)` for a local branch that would change nothing if merged into `origin/main`. PRs are squash-merged, so a branch's own commits never reach `main`. The current branch and `main` are never listed. A branch can be missed when `main` has since changed the same lines.
- `cleanup: worktree <path> (branch <name> merged)` for a worktree under `.claude/worktrees/` on such a branch.
- `handoffs: nothing to clean up` when no cleanup is due.

It exits 0, or 1 with one `handoffs: <reason>` line on stderr and nothing on stdout when git fails or `origin/main` is missing.

**`resume` skill.** For a session that starts from a handoff's start line, or with no task named:

1. Start from the latest `main` and run `pnpm handoffs`.
2. Open work: take the handoff the human named, or the only open one. With several and none named, ask. Switch to its branch, read the handoff again there, and go on from its `Now:` line. Never review its plan again.
3. Nothing open: do the cleanup. Ask once before `git worktree remove` and `git branch -d`. Git refuses `-d` for most squash-merged branches: report those and give the human the `git branch -D` command.
4. Report what was picked up or cleaned.

**Finished handoffs.** The PR that sets a spec to `implemented` or `superseded` deletes its handoff; git history keeps it. `checkHandoffs()` fails one that stays. Today 13 of the 21 handoffs are finished, about 900 lines. They are deleted before slice 4, in two docs-only PRs that each stay under the 600-line cap. Follow-ups still open in them move to those PRs' Risks, or to a spec that refers to them.

## Acceptance criteria

Test file: `packages/harness/src/usage-handoff.test.ts` (AC-7 and AC-8: `packages/harness/src/handoffs-cli.test.ts`)

- **AC-1:** Given status line JSON with `rate_limits.five_hour` at 23.5 and no `seven_day`, when `statusline.ts` runs in a temp project, then `.claude/usage.json` has those `five_hour` values and no `seven_day`, and stdout is `<model> · 5h 24%`. With no `rate_limits`, the file isn't written and stdout is `<model>`. With `not json` on stdin it exits 0 with empty stdout.
- **AC-2:** Given `.claude/usage.json` with `five_hour` at 87, resetting in an hour, and a Limits row of 85, when `usage-watch.ts` runs on `PostToolUse` or `UserPromptSubmit`, then stdout is hook JSON for that event whose `additionalContext` starts `usage-watch: 5-hour limit at 87%` and points at `AGENTS.md` Boundaries. A second run with the same `session_id` prints nothing, and another `session_id` is warned. At 84, after the reset, from a subagent, with no file or with a corrupt file, it prints nothing and exits 0.
- **AC-3:** Given `.claude/settings.json`, `.gitignore` and `AGENTS.md`, when the test reads them, then `statusLine` runs `statusline.ts` through `run.sh`, `usage-watch.ts` is registered on `UserPromptSubmit` and on `PostToolUse` for every tool, both JSON files are ignored, and Limits has a `Usage handoff threshold` row of 85. Given no usable Node, `run.sh` exits 0 with empty stdout for both scripts, and still exits 2 for `guard-env.ts`.
- **AC-4:** Given `AGENTS.md`, `docs/handoffs/_template.md`, `implement-spec` and `open-pr`, when the test reads them, then Sessions says to update the handoff after every finished step and to hand off at the usage threshold, the template's Next session has a `Now:` line that names the branch, uncommitted files, last check and next action, and both skills name the `Now:` line where they write Next session.
- **AC-5:** Given a handoff with `spec: none` and a Next session with a `Now:` line, when `checkHandoffs()` runs, then it returns `[]`. Without a filled `Now:` line in that section it returns exactly `handoffs: docs/handoffs/<file>: spec: none needs a Now: line in Next session`. Handoffs with a spec are checked as before.
- **AC-6 (live procedure):** Given a local session on a Pro, Max or Ultra plan after slice 1 merges, with the Limits row set to `1` in an uncommitted edit, when the human sends a prompt that uses a tool, then the status line shows `5h n%`, `.claude/usage.json` exists, and the model reports the `usage-watch:` reminder and ends. Restore the row afterwards. Results recorded below.
- **AC-7:** Given a temp repo with handoffs `a.md` (slice 2 `in progress`, `Now: run the AC-3 test`) and `b.md` (`spec: none`, `Now: re-run CI`), when `pnpm handoffs` runs, then stdout has `open: docs/handoffs/a.md · slice 2 in progress · Now: run the AC-3 test` and `open: docs/handoffs/b.md · no slices · Now: re-run CI`, with exit 0. With no handoffs it prints `handoffs: nothing to pick up`.
- **AC-8:** Given a temp repo with a handoff whose spec is `implemented`, a local branch squash-merged into `origin/main`, a worktree under `.claude/worktrees/` on it, an unmerged branch and a local `main`, when `pnpm handoffs` runs, then it prints the three `cleanup:` lines and none for the unmerged branch, the current branch or `main`. With nothing due it prints `handoffs: nothing to clean up`. Outside a git repo, or without `origin/main`, it exits 1 with one `handoffs:` line on stderr.
- **AC-9:** Given a handoff whose spec is `implemented`, and one whose spec is `superseded`, when `checkHandoffs()` runs, then it returns `handoffs: docs/handoffs/<file>: spec is implemented; delete this handoff`, and the same with `superseded`. The repo's own handoffs return `[]`, and step 6 of the workflow in `docs/specs/README.md` says to delete the handoff.
- **AC-10:** Given `.claude/skills/resume/SKILL.md` and `AGENTS.md`, when the test reads them, then the skill's steps name `pnpm handoffs`, the `Now:` line, reading the handoff again after switching branch, and `git branch -d`. Its Never section forbids `git branch -D`, deleting remote branches and reviewing a plan again. `AGENTS.md` lists `resume` under Skills and `pnpm handoffs` under Commands.

## Slices

| #   | ACs                    | What ships                                                                                                                          | Est. core lines |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-6 | Walking skeleton: the status line, the `usage-watch` hook, their settings and the Limits row (ai-bootstrap #111 and #114).          | 390             |
| 2   | AC-4, AC-5             | The Sessions rule, the `Now:` line and handoffs without a spec (ai-bootstrap #112).                                                 | 180             |
| 3   | AC-7, AC-10            | The open list in `pnpm handoffs`, and the `resume` skill (ai-bootstrap #113).                                                       | 390             |
| 4   | AC-9                   | The check on finished handoffs (ai-bootstrap #121 and part of #124), after the two docs-only PRs that delete today's finished ones. | 130             |
| 5   | AC-8                   | The `cleanup:` lines in `pnpm handoffs` (the rest of ai-bootstrap #124).                                                            | 330             |

Size sign: slice 1 changes more than 4 files outside tests and docs. It stays one slice, because the hook has nothing to read without the status line, and the status line alone changes nothing. Slice 3 ships a command and a skill, because the skill's first step runs the command.

## Open questions

None open.

## Decisions

- 2026-12-27: Drafted from the template's spec and Portfolio's port of it. Sam chose these there on 2026-12-17 and 2026-12-26, and they are carried over: a threshold of 85%; one warning per session and window; both hook events; a branch counts as merged when merging it would change nothing; `resume` asks before it removes a worktree or a branch, and never runs `git branch -D`; a finished handoff is deleted.
- 2026-12-27: Differences from the template: five slices instead of four; TypeScript hooks; `pnpm handoffs` lives in `packages/harness` and reuses its parsers; silence in subagents is a criterion; `run.sh` lets the two new scripts through without Node; and the finished handoffs go in two PRs, because one would be over the cap.
- 2026-12-27: This spec amends five criteria elsewhere. They are recorded only here, because a slice's PR may touch one spec:
  - `hooks` AC-1: a fifth event, `UserPromptSubmit`, and a second `PostToolUse` group (slice 1).
  - `guardrails` AC-3: its test lists the same event names, so it changes with `hooks` AC-1 (slice 1; found by the plan on 2026-12-28).
  - `hooks` AC-17: `run.sh` without Node exits 0 for the two new scripts (slice 1).
  - `grill-me` AC-1: nine skills instead of eight (slice 3).
  - `session-per-slice` AC-1: that spec's own handoff no longer has to exist, and its sentence that a handoff stays after the last slice no longer holds (slice 4).
- 2026-12-28: Approved by Sam as written. Sam also asked for slice 1's PR to be queued once every check is green, although it changes the agents' own limits.

## Dependencies

- `session-per-slice`: handoff files and `checkHandoffs()`.
- `hooks` and `skills`: the launcher and the skill format.
- `cross-pr-conflicts`: `packages/harness/src/merge-tree.ts`, used by slice 5.
- `context-budget`: `AGENTS.md` has 4 bytes and no line to spare, so slices 1 to 3 shorten it before they add to it.

## Live procedure results

AC-6: passed on 2027-01-01, in a cloud thread's session on Sam's machine (Claude Code 2.1.358, Node 26.15.0, a temporary worktree at 358276f, the Limits row set to `1`). It ran twice.

- The status line showed `Opus 5.6 · 5h 27% · 7d 72%`, and `.claude/usage.json` held both windows with the same reset times in both runs.
- Claude reported the `usage-watch` reminder on the first prompt of each run. Run 1: "The usage hook also fired: you're at 25% of the 5-hour limit … It says to end the session here." Run 2: "The usage-watch hook says to end the session here: the 5-hour limit is at 25% and the 7-day limit at 71%."
- Claude then moved to end its turn each time. The uncommitted edit makes `stop-check` run `pnpm check`, which fails on a threshold of `1` (AC-3), so in run 2 it blocked the stop once, as it should.
- Run 1's session was killed when the machine (3.8 GB, other sessions busy) ran out of memory during that check, so its words come from the transcript. Before running this again, close other work on a small machine.

The template's own run passed on Sam's machine on 2026-12-26 (sam-bush-projects/ai-bootstrap #125).
