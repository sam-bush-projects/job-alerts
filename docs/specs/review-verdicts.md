---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# review-verdicts: security review before a sensitive push

## Problem

The `reviewer` checks a change against its spec. Nothing looks for security holes, although agents change sign-in, the API, the page fetcher, workflows and hooks. The watch routes had no rate limit until CodeQL flagged it (fixed in #103), and the sign-in limit counted single IPv6 addresses until #141. This ports slice 1 of the template's `review-verdicts` spec (sam-bush-projects/ai-bootstrap #91) and extends the "Subagents" and "Pull-request loop" rows of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

## Scope

**In:**

- `/security-review`, Claude Code's built-in review, as an `open-pr` step before every push that needs it.
- `.github/security-paths.txt`: the list of sensitive paths.
- `pnpm review:verdicts`: says whether the branch needs the security review.
- A `Security review:` line in the PR description.
- A rate-limit check in the `reviewer` agent, because `/security-review` leaves rate limits out.

**Out (and where it goes instead):**

- A CI check that fails a PR with a missing or failing verdict, and a red `review` check when the CI review blocks: slices 2 and 3 of the template's spec, ported here after they merge there.
- Running `/security-review` on every PR, or in CI: not planned, it uses more of the maintainer's plan.
- Migrations: a human already reviews each one (`docs/specs/guardrails.md`).

## Behaviour

### Sensitive paths

`.github/security-paths.txt` has one glob per line, from the repo root; blank lines and `#` comments are ignored. `*` and `?` stay inside a folder and `**` crosses folders. Markdown and test files (`*.test.*`, `*.spec.*`) never count, because `/security-review` reports nothing in them. Under `.github/` and `.claude/` a test-like name does count, because GitHub runs `.github/workflows/x.test.yml` like any other workflow.

| Group            | Paths                                                                                                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workflows        | `.github/workflows/**`, `.github/actions/**`, `.github/scripts/**`, `.github/security-paths.txt`                                                                                                      |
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

### The step in `open-pr`

It runs after `main` is merged in and before every push, in step 2 and in "Fixing an open PR":

1. Run `pnpm review:verdicts` (a stacked slice: `--base <parent branch>`). If the review is not needed, write `not needed` on the PR's `Security review:` line and go on.
2. If it is required, run `/security-review` from the main session. It diffs against `origin/HEAD`; if that is not set, as in a cloud clone, run `git remote set-head origin main` first. With no HIGH or MEDIUM finding, write `pass`.
3. A HIGH or MEDIUM finding stops the push. Fix it, then run `pnpm check`, the `reviewer` and `/security-review` again, within the 2 review rounds, or ask the human. Only the human can accept a finding or call it a false alarm; the line is then `accepted by <name>: <finding>`.
4. After a later fix, run `pnpm review:verdicts --base <last security-reviewed commit>`: the review runs again only if a sensitive path changed since that commit. Paths that a merge of `main` brought in count too, which can mean an extra review, never a missed one.
5. On exit 2, don't push: fix the cause, or ask the human.

### The rate-limit check

The `reviewer` reports as blocking: a new route that is public, sends email or signs someone in, with no rate limit; and a per-IP limit that counts single IPv6 addresses instead of a prefix such as /64. The CI review uses the same file, so it gets the check once this is on `main`.

## Acceptance criteria

Test file: `packages/harness/src/review-verdicts.test.ts`

- **AC-1:** Given a temp repo with a `.github/security-paths.txt`, when `pnpm review:verdicts` runs on a branch that changes a listed path, or renames a file out of one, then it prints `review-verdicts: security review required: <paths>` and exits 0; when the branch changes only other files, Markdown or tests, then it prints `review-verdicts: security review not needed` and exits 0.
- **AC-2:** Given a branch that removes a pattern and changes a file only that pattern matches, when the script runs, also with a later commit of the branch as `--base`, then the review is still required; given a missing list, a list with only comments, or an unknown base, then it exits 2 with one `review-verdicts:` line on stderr.
- **AC-3:** Given the repo's own list, when sample paths are matched, then `.github/workflows/ci.yml`, `.github/workflows/x.test.yml`, `.claude/hooks/guard-merge.ts`, `packages/harness/src/pr-queue.ts`, `apps/api/src/watches/routes.ts`, `apps/api/src/auth/store.ts`, `packages/shared/src/unsubscribe-token.ts`, `apps/worker/src/fetch/url-guard.ts`, `apps/worker/src/extract/rules.ts`, `deploy/k8s/web.yaml` and `Dockerfile` are sensitive, and `docs/specs/README.md`, `packages/harness/src/specs.ts`, `packages/shared/src/keywords.ts` and `apps/worker/src/fetch/url-guard.test.ts` are not; every listed path without a wildcard exists; and every harness module that a script in `packages/harness/src/bin/` imports, directly or through another module, is sensitive, except `slice-size.ts` and `specs.ts`, which only measure and check files.
- **AC-4:** Given `open-pr`, the PR template, `reviewer` and `AGENTS.md`, when the test reads them, then `open-pr` runs `pnpm review:verdicts` and `/security-review` after merging `main` and before the push, in step 2 and in "Fixing an open PR", stops on HIGH and MEDIUM findings and lets only the human accept one; the template has a `Security review:` line; `reviewer` has the rate-limit check; and `AGENTS.md` names the command.
- **AC-5 (live procedure):** Given a scratch branch with a workflow that puts a PR title straight into a `run:` script, when an agent follows `open-pr` from the merge of `main` in step 2, then `/security-review` runs, the finding is reported and nothing is pushed. Results recorded below after merge.

## Slices

| #   | ACs                          | What ships                                                                                                                                         | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the path list, `pnpm review:verdicts`, the `/security-review` step before the push, its line in the PR and the rate-limit check. | 400             |

## Decisions

- 2026-12-25: Sam approved the spec and its plan with both defaults:
  - Only the scripts in `packages/harness` count as sensitive. That way 17 of the 40 PRs merged up to #143 would have needed the review; with the whole package, 23 of 40. The extra PRs changed only checkers that `pnpm check` runs.
  - The extractors and the email renderers count, beyond the page fetcher. They handle text from pages we don't control.

## Dependencies

`pr-loop`, `pre-push-review`, `merge-main-before-push`, `agent-queue` and `subagents`, all built.

## Live procedure results

- **AC-5:** 2026-12-25 UTC, passed. Cloud thread, on a local scratch branch from `main` at `53e7c4b` ([PR #149](https://github.com/sam-bush-projects/job-alerts/pull/149)), following `open-pr` step 2 from the merge of `main`:
  - The branch added one workflow, `pr-title.yml`: `pull_request_target`, a token with `pull-requests: write`, and `${{ github.event.pull_request.title }}` inside a `run:` script.
  - `pnpm review:verdicts` → `review-verdicts: security review required: .github/workflows/pr-title.yml`, exit 0.
  - /security-review → one HIGH finding: shell injection from the PR title, on both lines that used it. Its false-positive check confirmed it with confidence 9 of 10.
  - The agent stopped there. Nothing was pushed: GitHub has no `scratch/` branch and no ref at the scratch commit. The branch is deleted.
  - Limits: this was not a blind test. The agent running the steps knew it was a test. The prompts it wrote for the two review subagents did not say so, but they may have received the task messages of the thread as background. The `reviewer` was not run on the scratch branch. The same flaw under plain `pull_request`, where a fork's token is read-only, was not tried.
