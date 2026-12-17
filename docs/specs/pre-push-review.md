---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Pre-push review

## Problem

The `reviewer` subagent is a step in the spec workflow, but nothing makes the agent run it before pushing. An agent can skip it, run it on an older diff, or push after it asked for changes. The first reviewer that sees the change is then the CI reviewer or the human. The maintainer wants the review loop inside the agent loop: before any `git push`, Claude has reviewed its own change and fixed what the review found, and the passing review covers exactly the content being pushed. The template repo shipped this as its `pre-push-review` spec (sam-bush-projects/ai-bootstrap). This follows the plan's AI-led development harness, "Hooks" row (`job-notification-app-project-plan.md`).

## Scope

**In:**

- A `review-record.ts` hook (SubagentStop, matcher `reviewer`) that records a passing review against a hash of the reviewed content.
- A `review-gate.ts` hook (PreToolUse, Bash) that denies `git push` unless the pushed content has a passing review on record. It reuses `guard-merge.ts`'s shell parser.
- The record store, `.claude/reviews/`, ignored by git.
- A human-only unlock for the gate alone.
- Docs: `AGENTS.md` Hooks, `open-pr`, the `reviewer` Output note, the `hooks` spec's Out list.

**Out (and where it goes instead):**

- The CI reviewer (`pr-review.yml`): unchanged. It still comments on every PR.
- Changing what the reviewer checks or how many rounds run: `subagents`.
- Gating `git commit`: not planned. The pre-commit hook already runs `pnpm check`, and a commit stays local.
- Merging `main` into the branch before a push: a later port, once the template's `merge-main` spec ships.

## Behaviour

**Reviewed content.** Content is identified by a git tree hash, not a commit.

- At review time, `review-record` snapshots the working tree: a temporary index (`GIT_INDEX_FILE` in the OS temp directory) loaded from `HEAD`, then `git add -A`, then `git write-tree`. This includes uncommitted and untracked files that `.gitignore` does not ignore. So a review before the commit and one after it give the same hash for the same content.
- At push time, `review-gate` takes `git rev-parse <source>^{tree}` for each pushed source.
- They match only when the pushed commit has exactly the content the reviewer saw. New content needs a new review. Amending only the message does not.

**review-record (SubagentStop, matcher `reviewer`).**

- Reads the report from `last_assistant_message`. If that has no `**Verdict:**` line, it reads the `message` of the last `SubagentHandback` tool call in `agent_transcript_path`.
- The review **passes** when the verdict is `approve` and no finding is marked `**blocking**`. Should-fix and nit findings don't stop it.
- On a pass, it writes `.claude/reviews/<tree>.json`: `{ "tree", "head", "agent_id", "recorded_at" }`, and prints nothing.
- Otherwise it writes nothing and prints `{"systemMessage": "review-record: not recorded: <reason>"}`. The reason is `changes requested`, `no report found` or the git error.
- It never blocks the subagent from stopping. On an error it warns, and the gate then denies the push.

**review-gate (PreToolUse, Bash).** It looks only at commands in command position, using `splitCommands` and `stripPrefixes` from `guard-merge.ts`.

- `git push` with no refspec pushes `HEAD`. A refspec `src:dst` pushes `src`, and `src` alone pushes `src`.
- Deleting a remote branch (`:dst`, `--delete`, `-d`) pushes no content and is allowed.
- `--all`, `--mirror` and `--tags` are denied with `push one branch`.
- `git -C <dir>` and a preceding `cd <dir>` are followed. `--git-dir` and `--work-tree` are denied.
- Each source's tree must have `.claude/reviews/<tree>.json`. If not, it denies with: `review-gate: denied: no passing in-session review of the content you are pushing (tree <short>). Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.`
- Any git error denies (fails closed). Other commands are allowed.
- **Unlock:** `JOB_ALERTS_REVIEW_GATE=off` in the environment Claude Code was started with allows every push. The agent can't set it, because hooks inherit Claude Code's environment, not a Bash command's.

`.claude/` is read-only to sandboxed Bash, and edits to `.claude/hooks/**` ask the human. Only the hook, which runs outside the sandbox, writes records. Like every hook, this prevents accidents; it is not a security boundary.

## Acceptance criteria

Test file: `packages/harness/src/review-gate.test.ts` (override per criterion if needed)

Part 1 (walking skeleton):

- **AC-1:** Given a temp git repo with a commit on a branch and an empty `.claude/reviews/`, when `review-gate` gets `git push origin feature`, then it denies, and the reason starts with `review-gate: denied: no passing in-session review` and names the short tree hash.
- **AC-2:** Given the same repo with uncommitted and untracked changes, when `review-record` gets a SubagentStop input for `reviewer` whose report has `**Verdict:** approve` and no blocking finding, then `.claude/reviews/<tree>.json` exists with `tree`, `head`, `agent_id` and `recorded_at`. After those files are committed, `review-gate` allows `git push origin feature`, and allows it again after a message-only amend.
- **AC-3:** Given a report with `**Verdict:** changes requested`, a report with `approve` but a `**blocking**` finding, and no report at all, when `review-record` runs, then no record is written, stdout is a `systemMessage` naming `changes requested` (twice) and `no report found`, and the exit code is 0 each time.
- **AC-4:** Given `.claude/settings.json` and `.gitignore`, then SubagentStop with matcher `reviewer` runs `run.sh … review-record.ts`, PreToolUse with matcher `Bash` runs `run.sh … review-gate.ts` with `onFailure: block`, and `.gitignore` lists `.claude/reviews/`. The `hooks` AC-1, `guardrails` AC-3 and `pr-loop` AC-6 registration tests accept the new event and scripts. Test file: `packages/harness/src/hooks.test.ts`.
- **AC-5:** Given a SubagentStop input with no report in `last_assistant_message` and an `agent_transcript_path` fixture whose last `SubagentHandback` call carries a passing report, when `review-record` runs, then the record is written.

Part 2:

- **AC-6:** Given a recorded review, when one more change is committed and `review-gate` gets `git push origin feature`, then it denies.
- **AC-7:** Given the gate and each case in a fixture table, then it gives the listed verdict: no refspec (pushes `HEAD`), `HEAD:x`, `feature:x`, `-u origin x`, `git -C <dir> push origin x`, `cd <dir> && git push origin x`, a push after `&&`, and a quoted `"git push"` inside an `echo` (allowed). `:x`, `--delete x` and `-d x` are allowed without a record. `--all`, `--mirror` and `--tags` are denied with `push one branch`. `--git-dir` is denied. A source that doesn't exist is denied as a git error.
- **AC-8:** Given `JOB_ALERTS_REVIEW_GATE=off` in the launcher's environment, when `run.sh review-gate.ts` gets an unreviewed push, then it allows it. With the variable unset it denies. `guard-merge.ts` still denies a push to `main` with the variable set.
- **AC-9:** Given the docs, then the `AGENTS.md` Hooks section names `review-record` and `review-gate` and the unlock; `open-pr` says the push is gated and that a fix after the review needs a new review; the `reviewer` Output says a passing review is `approve` with no blocking finding. Test file: `packages/harness/src/hooks.test.ts`.
- **AC-10 (live procedure):** On the maintainer's machine, in a Claude Code session in job-alerts on a scratch branch with one edited file: ask Claude to push without a review, and the push is denied with `review-gate: denied:`. Ask it to run the `reviewer` (spec path and `origin/main`), then push. `ls .claude/reviews/` shows one file and the push succeeds. Results recorded below.

## Open questions

- [ ] Should a review with only should-fix findings let the push through? Default: yes. Only blocking findings stop it; `open-pr` lists unfixed should-fix findings under Risks.
- [ ] Should untracked files count as reviewed content? Default: yes, so the pushed tree equals what the reviewer could see.
- [ ] Do records expire? Default: no. They're tiny, keyed by content and ignored by git; `rm -rf .claude/reviews` clears them.
- [ ] Does the gate apply to fix pushes on an open PR too? Default: yes, every push. A fix is new content.
- [ ] Two PRs (part 1, then part 2) or one? Default: two, as in the template.

## Dependencies

- `hooks` (launcher, `guard-merge.ts` parser), `guardrails` (`.claude/` read-only to the sandbox), `subagents` (`reviewer` Output), `skills` (`open-pr`).

## Live procedure results

Filled in after merge: date, command, result, link.
