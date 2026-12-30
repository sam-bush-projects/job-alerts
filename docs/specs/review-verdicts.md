---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# review-verdicts: security review before a sensitive push, and a red check when a review is missing

## Problem

The `reviewer` checks a change against its spec. Nothing looks for security holes, although agents change sign-in, the API, the page fetcher, workflows and hooks. The watch routes had no rate limit until CodeQL flagged it (fixed in #103), and the sign-in limit counted single IPv6 addresses until #141. And nothing notices a PR that records no review: #72, #102, #103, #134 and #135 merged that way, because a claude.ai project thread doesn't run the `review-gate` hook. The CI review has the same hole: its `review` check only goes red when no comment was posted, so #23, #25 and #138 merged after the reviewer asked for changes, with the check green. This ports the template's `review-verdicts` spec (sam-bush-projects/ai-bootstrap #91, #94, #96) and extends the "Subagents" and "Pull-request loop" rows of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- `/security-review`, Claude Code's built-in review, as an `open-pr` step before every push that needs it.
- `.github/security-paths.txt`: the list of sensitive paths.
- `pnpm review:verdicts`: says whether the branch needs the security review.
- A `Security review:` line in the PR description.
- A rate-limit check in the `reviewer` agent, because `/security-review` leaves rate limits out.
- A `review-verdicts` check on every PR to `main`, red when a review line is missing or not passing, so an agent can't queue that PR (slice 2).
- A red `review` check when the CI review blocks or is incomplete (slice 3).
- `pnpm pr:queue` wants a `review` and a `review-verdicts` run that passed, not only a skipped one (slice 3).

**Out (and where it goes instead):**

- Making `review` or `review-verdicts` a required check: not planned. A human can still merge past a red one.
- Proving that a review really ran, or covers the last commit: not planned. The line in the PR body is the agent's own claim. In a local session, `review-gate` ties the review to the pushed content.
- Running `/security-review` on every PR, or in CI: not planned, it uses more of the maintainer's plan.
- Migrations: a human already reviews each one (`docs/specs/guardrails.md`).

## Behaviour

### Sensitive paths

`.github/security-paths.txt` has one glob per line, from the repo root; blank lines and `#` comments are ignored. `*` and `?` stay inside a folder and `**` crosses folders. Markdown and test source files (`*.test.ts`, `*.spec.tsx` and the other JavaScript and TypeScript endings) never count, because `/security-review` reports nothing in them. Any other file with a test-like name does count, for example `deploy/k8s/worker.test.yaml` (slice 2; slice 1 exempted it). Under `.github/` and `.claude/` every test-like name counts, because GitHub runs `.github/workflows/x.test.yml` like any other workflow.

| Group            | Paths                                                                                                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workflows        | `.github/workflows/**`, `.github/actions/**`, `.github/scripts/**`, `.github/security-paths.txt`                                                                                                      |
| Package files    | `**/package.json`, `**/.npmrc`, `pnpm-workspace.yaml` (slice 2)                                                                                                                                       |
| Agent guardrails | `.claude/hooks/**`, `.claude/settings*.json`, `.mcp.json`, `.husky/**`                                                                                                                                |
| Repo scripts     | `packages/retro/src/**`, `packages/harness/src/bin/**`, and the harness modules those scripts run, one line each, except `slice-size.ts` and `specs.ts`                                               |
| Sign-in          | `**/auth/**`, `**/sign-in/**`, `packages/shared/src/auth.ts`, `packages/shared/src/unsubscribe-token.ts`, `apps/worker/src/store/sign-in-token-store.ts`, `apps/worker/src/jobs/send-sign-in-link.ts` |
| API              | `**/api/**`, `**/routes/**`                                                                                                                                                                           |
| Untrusted pages  | `apps/worker/src/fetch/**` (the page fetcher), `apps/worker/src/extract/**`, `apps/worker/src/notify/**` (page text in emails)                                                                        |
| Deploy           | `**/deploy/**`, `**/k8s/**`, `**/Dockerfile*`, `**/*compose*.yml`, `**/*compose*.yaml`                                                                                                                |

The template lists `scripts/**`. Here those scripts live in `packages/harness/src` beside checkers that only `pnpm check` runs, so the list names the scripts and leaves the checkers out.

### `pnpm review:verdicts [--base <ref>]`

- Compares the committed branch with its merge base (default base `origin/main`). A renamed file counts under both names.
- Prints `review-verdicts: security review required: <paths>` or `review-verdicts: security review not needed`, and exits 0.
- Uses the patterns of the branch, of its merge base with the base, and of its merge base with `origin/main` together, so a branch can't drop a pattern to avoid its own review.
- A missing or empty list on the branch, or a bad base, is one `review-verdicts:` line on stderr and exit 2.
- With `--check` (slice 2), it judges the review lines of the PR description in the `PR_BODY` environment variable instead. It always looks at the whole PR, so it takes no `--base`.

### The step in `open-pr`

It runs after `main` is merged in and before every push, in step 2 and in "Fixing an open PR":

1. Run `pnpm review:verdicts` (a stacked slice: `--base <parent branch>`). If the review is not needed, write `not needed` on the PR's `Security review:` line and go on.
2. If it is required, run `/security-review` from the main session. It diffs against `origin/HEAD`; if that is not set, as in a cloud clone, run `git remote set-head origin main` first. With no HIGH or MEDIUM finding, write `pass`.
3. A HIGH or MEDIUM finding stops the push. Fix it, then run `pnpm check`, the `reviewer` and `/security-review` again, within the 2 review rounds, or ask the human. Only the human can accept a finding or call it a false alarm; the line is then `accepted by <name>: <finding>`.
4. After a later fix, run `pnpm review:verdicts --base <last security-reviewed commit>`: the review runs again only if a sensitive path changed since that commit. Paths that a merge of `main` brought in count too, which can mean an extra review, never a missed one.
5. On exit 2, don't push: fix the cause, or ask the human.

### The rate-limit check

The `reviewer` reports as blocking: a new route that is public, sends email or signs someone in, with no rate limit; and a per-IP limit that counts single IPv6 addresses instead of a prefix such as /64. The CI review uses the same file, so it gets the check once this is on `main`.

### Review lines in the PR description

Under **Commands run**, exactly one of each line, starting with a fixed word:

```markdown
- Reviewer (in session): pass, round 1 of 2
- Security review: pass
```

| Line                     | Accepted                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `Reviewer (in session):` | `pass`, or `not run: <reason>` when every changed file is Markdown under `docs/`                                |
| `Security review:`       | `pass`; `accepted by <name>: <finding>` when the human accepted it; `not needed` when no sensitive path changed |

Anything else fails, `blocked`, `approve` and an unfilled placeholder included. A second line that names the same review fails too, whatever its bullet, indent, bold or letter case, so a description can't hold two answers. Text in HTML comments and code blocks doesn't count. The PR template and `open-pr` use these two lines.

### The `review-verdicts` check

A workflow runs `node packages/harness/src/bin/review-verdicts.ts --check` when a PR to `main` is opened, edited, pushed to, reopened or marked ready. It uses no secrets and no AI model. It skips drafts, forks and Dependabot PRs. A failure prints one line per problem and never quotes the description. Editing the description runs it again, so a wrong line needs no new commit. A stacked PR gets the check once it targets `main`; before that, its parent's changes would count too.

It is not a required check. `pnpm pr:queue` already refuses a PR with any red or running check, so an agent can't queue it, while the human can still merge it. `pnpm pr:queue` needs no change for this: here only the newest run of a check counts (`agent-queue`), so a corrected description clears the red run. The template had to change its version for this.

**Known gaps:**

- The check starts only on a PR's next event. A PR that is open when this merges has no check until then, and `pnpm pr:queue` doesn't ask for one (slice 3 changes that). After that, a description in the old wording is red until its two lines are corrected.
- A draft's skipped run counts as passed until the run that starts on "ready" exists. `open-pr` says to wait for the new runs; slice 3 makes `pnpm pr:queue` refuse.
- The workflow runs the PR's own copy of the script, so a PR can weaken its own check. The token is read-only, and the workflow and the script are on the sensitive list.
- Unusual Markdown or HTML in a description can still be read differently from GitHub. The known cases, which the template has too:
  - A tag left open across a blank line, then a fence or heading, can hide a second line.
  - After a quoted value that stays open (`<div title="`, a blank line), a second line counts although GitHub may hide it. This is on purpose: hiding it could miss a real one.
  - An underlined heading does not end the Commands run section.
  - A second line whose name holds a tag with a `>` in a quoted value, a link, an HTML entity or a `<1>` that is no tag does not count.
  - A `<!--` inside inline code or HTML that spans lines can hide a second line.
  - A backtick inside inline `<? ??>` or `<![CDATA[ ]]]>` (an extra `?` or `]` before the end), or after `--->` in a comment that really ends later, can hide a second line.
  - After a comment that ends at `--!>`, a second comment on the line counts as text up to the next `-->`. This can only make the check fail, not pass.
  - One 64,000-character line of unclosed `<?` or `<!X ` takes about a second to read.

### The CI review's verdict (slice 3)

The CI review runs on every PR that isn't a draft, as today, and posts its one comment. It then also returns a verdict through the action's structured output:

| Verdict   | When                                                                                             | `review` check |
| --------- | ------------------------------------------------------------------------------------------------ | -------------- |
| `pass`    | The comment says `approve`                                                                       | green          |
| `blocked` | The comment says `changes requested`: a blocking finding or a criterion with no test             | red            |
| `partial` | The review is incomplete with nothing blocking so far, or the PR description names no valid spec | red            |
| none      | The review failed, ran out of turns or returned something else                                   | red            |

- A last step of `pr-review.yml` reads the verdict and fails the job unless it is `pass`. It prints one `pr-review:` line and never the model's own text.
- The rules for the verdict go in the workflow's prompt, beside the other CI rules. Not running `pnpm check` in CI doesn't make a review `partial`; the other jobs cover it.
- `review` stays a check that isn't required. `pnpm pr:queue` refuses a PR with a red one, so an agent can't queue it, while a human can still merge it.
- To clear a red `review`: fix the finding as in "Fixing an open PR", which starts a new review. If the agent thinks a finding is wrong, it doesn't ask for new reviews until one passes. It says why under the PR's Risks and asks the human, who merges the PR or has it fixed.

### A skipped review doesn't count (slice 3)

Both checks skip drafts, and `pnpm pr:queue` takes `skipped` as passing. A push to a draft that is marked ready seconds later can leave only skipped runs on the new commit (seen in Portfolio, on its PR 256). A skipped run can also be newer than the real one on the same commit (#107, #119), and would hide a red review.

So for `review` and `review-verdicts`, `pnpm pr:queue` ignores skipped runs. The newest other run, from GitHub Actions, must be `success`. With no such run the PR isn't queued, and the line says how to start one: mark the PR draft and ready again for `review`, or edit the description for `review-verdicts`. Dependabot's PRs don't need either run, because they get no secrets and `review-verdicts` skips them. Every other check keeps the rules in `agent-queue`; this narrows its condition 5 for these two checks and is recorded only here, because a PR may touch one spec.

## Acceptance criteria

Test file: `packages/harness/src/review-verdicts.test.ts`

- **AC-1:** Given a temp repo with a `.github/security-paths.txt`, when `pnpm review:verdicts` runs on a branch that changes a listed path, or renames a file out of one, then it prints `review-verdicts: security review required: <paths>` and exits 0; when the branch changes only other files, Markdown or tests, then it prints `review-verdicts: security review not needed` and exits 0.
- **AC-2:** Given a branch that removes a pattern and changes a file only that pattern matches, when the script runs, also with a later commit of the branch as `--base`, then the review is still required; given a missing list, a list with only comments, or an unknown base, then it exits 2 with one `review-verdicts:` line on stderr.
- **AC-3:** Given the repo's own list, when sample paths are matched, then `.github/workflows/ci.yml`, `.github/workflows/x.test.yml`, `.claude/hooks/guard-merge.ts`, `packages/harness/src/pr-queue.ts`, `apps/api/src/watches/routes.ts`, `apps/api/src/auth/store.ts`, `packages/shared/src/unsubscribe-token.ts`, `apps/worker/src/fetch/url-guard.ts`, `apps/worker/src/extract/rules.ts`, `deploy/k8s/web.yaml` and `Dockerfile` are sensitive, and `docs/specs/README.md`, `packages/harness/src/specs.ts`, `packages/shared/src/keywords.ts` and `apps/worker/src/fetch/url-guard.test.ts` are not; every listed path without a wildcard exists; and every harness module that a script in `packages/harness/src/bin/` imports, directly or through another module, is sensitive, except `slice-size.ts` and `specs.ts`, which only measure and check files.
- **AC-4:** Given `open-pr`, the PR template, `reviewer` and `AGENTS.md`, when the test reads them, then `open-pr` runs `pnpm review:verdicts` and `/security-review` after merging `main` and before the push, in step 2 and in "Fixing an open PR", stops on HIGH and MEDIUM findings and lets only the human accept one; the template has a `Security review:` line; `reviewer` has the rate-limit check; and `AGENTS.md` names the command.
- **AC-5 (live procedure):** Given a scratch branch with a workflow that puts a PR title straight into a `run:` script, when an agent follows `open-pr` from the merge of `main` in step 2, then `/security-review` runs, the finding is reported and nothing is pushed. Results recorded below after merge.
- **AC-6:** Given `PR_BODY` with both lines passing, when `pnpm review:verdicts --check` runs, then it exits 0; given a missing line, a second line for the same review (also one written with `*`, an indent, bold or other letter case), an unfilled placeholder, `blocked`, or `not run: <reason>` on a change that isn't only Markdown under `docs/`, then it exits 1 with one `review-verdicts:` line per problem, none of which quotes the description; given an unset `PR_BODY`, or `--check` with `--base`, then it exits 2.
- **AC-7:** Given a change to a sensitive path, when the description says `Security review: not needed`, then the check exits 1 and names the paths; `pass` and `accepted by <name>: <finding>` exit 0, and `accepted by` with no name or finding exits 1.
- **AC-8:** Given `review-verdicts.yml`, the PR template and `open-pr`, when the test reads them, then the workflow runs on the five PR events for PRs to `main`, has only `contents: read`, uses no secret, passes the description only through `env`, and skips drafts, forks and Dependabot; the template and `open-pr` have both review lines; and `open-pr` says to fix a red `review-verdicts` check by editing the description, and never to write a verdict for a review that didn't happen.
- **AC-9:** Given the repo's own list, when sample paths are matched, then `package.json`, `apps/web/package.json`, `.npmrc`, `pnpm-workspace.yaml` and `deploy/k8s/worker.test.yaml` are sensitive, and `pnpm-lock.yaml`, `apps/api/src/auth/store.test.ts` and `apps/web/app/api/route.spec.tsx` are not.
- **AC-10 (live procedure):** Given an open PR, when its `Reviewer (in session)` line is removed, then the `review-verdicts` check goes red and `pnpm pr:queue <n>` prints `not queued`; when the line is put back, then the check goes green on the same commit and no longer blocks. Results recorded below after merge.
- **AC-11:** Given `pr-review.yml`, when the test reads it, then `claude_args` has one `--json-schema` whose only property, `verdict`, is required and is `pass`, `blocked` or `partial`; the prompt says when to return each, as in the table above; and a step after the review gets the output only through `env`. When that step's script runs with `pass`, it exits 0; with `blocked`, `partial`, another word, an empty value or invalid JSON, it exits 1 with one `pr-review:` line that doesn't quote an unknown value.
- **AC-12:** Given `open-pr` and `.claude/rules/pr.md`, when the test reads them, then both say that a `blocked` or `partial` CI review turns `review` red and that `pnpm pr:queue` then refuses the PR; and `open-pr` says to ask the human about a finding the agent thinks is wrong, and never to start new reviews until one passes.
- **AC-13 (live procedure):** Given a scratch PR whose diff breaks a criterion of its spec while `pnpm check` passes, when it is opened, then the review comment lists the blocking finding, `review` is red with `pr-review: verdict blocked`, and `pnpm pr:queue <n>` names `review` in a `not queued:` line. The PR is closed unmerged. Results recorded below after merge.
- **AC-14:** Given a PR that is otherwise ready, when its head commit has no `review` run, only skipped ones, a red one with a newer skipped one, or a `success` from another app, then `pnpm pr:queue` exits 1 without a write and prints one `not queued:` line that names the check; the same holds for `review-verdicts`. With a missing or skipped run, the line also says how to start one. With a `success` run and a newer skipped one, or no runs of the two on a PR that Dependabot opened, this rule doesn't stop it. Test file: `packages/harness/src/pr-queue.test.ts`.

## Slices

| #   | ACs                           | What ships                                                                                                                                                                         | Est. core lines |
| --- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5  | Walking skeleton: the path list, `pnpm review:verdicts`, the `/security-review` step before the push, its line in the PR and the rate-limit check.                                 | 400             |
| 2   | AC-6, AC-7, AC-8, AC-9, AC-10 | The `review-verdicts` check: a PR without passing review lines is red, and an agent can't queue it. Package files and test-like names that aren't source join the sensitive paths. | 390             |
| 3   | AC-11, AC-12, AC-13, AC-14    | A blocking or incomplete CI review turns `review` red, and a skipped review no longer lets an agent queue a PR.                                                                    | 330             |

Slice 3 holds AC-14 too: it is about 30 lines of source, and it serves the same rule, that a missing or blocking review stops an agent from queueing the PR.

## Decisions

- 2026-12-25: Sam approved the spec and its plan with both defaults:
  - Only the scripts in `packages/harness` count as sensitive. That way 17 of the 40 PRs merged up to #143 would have needed the review; with the whole package, 23 of 40. The extra PRs changed only checkers that `pnpm check` runs.
  - The extractors and the email renderers count, beyond the page fetcher. They handle text from pages we don't control.

- 2026-12-25: Sam approved slice 2 as drafted, from the template's slice 2. Different here:
  - `pnpm pr:queue` doesn't change, and stacked PRs wait until they target `main`.
  - The second-line rule covers every bullet, indent, bold and letter case. The template's first version missed those; its slice 3 (sam-bush-projects/ai-bootstrap #96) fixes it.
  - Only test source files are exempt from the sensitive paths, so a manifest named like a test counts.
  - Package files count, as in the template: they decide which install scripts and commands run. This adds no reviews on past work: of the last 40 merged PRs (#101 to #149), 16 need the review with or without them.
  - The check isn't required, as in the template.

- 2026-12-26: Slice 3 drafted from the template's slice 3 (#96). Different here:
  - The CI review runs on every PR, not only on a label, so this affects every PR. Of the last 115 merged PRs, three (#23, #25, #138) merged with a blocking review of their last commit.
  - The verdict rules sit in the workflow's prompt, not in `reviewer.md`, because this repo keeps its CI rules there.
  - AC-14 is new. The template and Portfolio had the same gap.
  - The turn limit stays at 30. The last 40 finished reviews used 9 to 25 turns. One earlier review ran over the limit (32 turns, on #127), and that is red today too.
  - A PR that names no valid spec turns `review` red too. Such a PR gets no review, only a comment that says so, and was green until now (#19, #20).

- 2026-12-26: Sam approved slice 3 as written, with that default.

## Dependencies

`pr-loop`, `pre-push-review`, `merge-main-before-push`, `agent-queue`, `conflict-autofix` and `subagents`, all built. The live procedure (AC-13) needs no human step: the CI review is already on.

## Live procedure results

- **AC-5:** 2026-12-25 UTC, passed. Cloud thread, on a local scratch branch from `main` at `53e7c4b` ([PR #149](https://github.com/sam-bush-projects/job-alerts/pull/149)), following `open-pr` step 2 from the merge of `main`:
  - The branch added one workflow, `pr-title.yml`: `pull_request_target`, a token with `pull-requests: write`, and `${{ github.event.pull_request.title }}` inside a `run:` script.
  - `pnpm review:verdicts` → `review-verdicts: security review required: .github/workflows/pr-title.yml`, exit 0.
  - /security-review → one HIGH finding: shell injection from the PR title, on both lines that used it. Its false-positive check confirmed it with confidence 9 of 10.
  - The agent stopped there. Nothing was pushed: GitHub has no `scratch/` branch and no ref at the scratch commit. The branch is deleted.
  - Limits: this was not a blind test. The agent running the steps knew it was a test. The prompts it wrote for the two review subagents did not say so, but they may have received the task messages of the thread as background. The `reviewer` was not run on the scratch branch. The same flaw under plain `pull_request`, where a fork's token is read-only, was not tried.
- **AC-10:** 2026-12-26 UTC, passed. Cloud thread, on [PR #159](https://github.com/sam-bush-projects/job-alerts/pull/159) at `408ce68`, after slice 2 merged (`69a0fec`). Only the description changed between the steps:
  - Opened with both lines: `review-verdicts` green.
  - `Reviewer (in session)` line removed: a new run was red, with `review-verdicts: Commands run has no line starting "- Reviewer (in session):"`. `pnpm pr:queue 159` → `pr-queue: not queued: check "review-verdicts" finished as failure`, exit 1. Four other checks were still running then, so it named those too.
  - Line put back: a new run on the same commit was green, and `pnpm pr:queue 159` → `pr-queue: queued #159 at 408ce68`, exit 0, although the red run was still listed.
  - The PR was then set back to draft to add this record.
- **AC-13:** 2026-12-26 UTC, passed. Cloud thread, on [PR #169](https://github.com/sam-bush-projects/job-alerts/pull/169) at `8151b6b`, after slice 3 merged (`2471582`). The PR raised the keyword limit from 50 to 60 characters against `keyword-matching` AC-13, and edited the unit tests to match, so `pnpm check` passed.
  - The [review comment](https://github.com/sam-bush-projects/job-alerts/pull/169#issuecomment-8083302960) says `changes requested`. Its first two blocking findings are the broken criterion and the edited tests.
  - `review` was red ([job](https://github.com/sam-bush-projects/job-alerts/actions/runs/51888853277/job/160425293257)). The Claude step and the comment step passed, and the last step printed `pr-review: verdict blocked`.
  - `pnpm pr:queue 169` → exit 1, with `pr-queue: not queued: check "review" finished as failure`. It also named `integration`, where a test of the same limit failed, and `review-verdicts`, because the description had no review lines on purpose.
  - The PR is closed unmerged.
  - `pass` was seen on [PR #165](https://github.com/sam-bush-projects/job-alerts/pull/165), slice 3's own PR: `pr-review: verdict pass`, and `review` was green.
  - Limits: one run for each verdict. The description said that the PR was a test, but the CI reviewer can't read descriptions. `partial` was not seen live.
