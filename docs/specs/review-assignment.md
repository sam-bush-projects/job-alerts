---
status: approved
phase: Foundations
packages: [harness]
---

# Review assignment

## Problem

Pull requests get a review comment from the CI reviewer agent, and required checks decide whether they can merge. Asking the other maintainers (`hutchibw`, `waifupillowz`) to review every PR as well only sends them requests nobody waits for (changed 2026-12-23, Decision 4). The repository should say who is asked, that no approval is needed, and, in the PR template, what a human who does review should check. The "Pull-request loop" row in `job-notification-app-project-plan.md` is the background.

## Scope

**In:**

- `.github/CODEOWNERS`: `sbush92` owns every path, so GitHub requests a review only on PRs someone else opens. GitHub never requests the PR's author, so agent PRs, opened as `sbush92`, request nobody.
- A reviewer checklist at the end of `.github/pull_request_template.md`. The existing sections stay, including the `Spec:` line that `pr-review.yml` reads.
- `AGENTS.md` Pull requests: say who is asked to review, and that no approving review is required.

**Out (and where it goes instead):**

- Requiring a code owner's approval to merge: not planned (Decision 2).
- Who adds a PR to the merge queue: `agent-queue`.
- Owners by path: not planned.
- Issue templates: not planned.

## Behaviour

- `.github/CODEOWNERS` has one rule, `* @sbush92`, and a comment that says no review is required.
- The PR template ends with a `## Reviewer checklist` section before the footer, with these unticked boxes:
  - commits are signed (GitHub shows Verified);
  - no secrets, `.env` files or credentials in the diff;
  - a human read any migration SQL before adding `migration-reviewed`;
  - docs (`AGENTS.md`, specs) are updated with the behaviour.

## Acceptance criteria

Test file: `packages/harness/src/review-assignment.test.ts`.

- **AC-1:** Given `.github/CODEOWNERS`, then its only rule (ignoring comments and blank lines) is `*` owned by only `@sbush92`.
- **AC-2:** Given `.github/pull_request_template.md`, then it has a `## Reviewer checklist` section after `## Risks`, with at least four `- [ ]` items that mention signed commits, secrets, the `migration-reviewed` label and docs. The `Spec:` line and the sections that pr-loop AC-1 checks are still present.
- **AC-3:** Given `AGENTS.md` Pull requests, then it names `.github/CODEOWNERS`, says no approving review is required and that agent PRs request nobody, and doesn't name the other maintainers.
- **AC-4:** `pnpm check` passes.
- **AC-5 (live procedure):** after merge, the human checks that GitHub validates the file. Run `gh api repos/sam-bush-projects/job-alerts/codeowners/errors --jq '.errors | length'` and expect `0`. The next agent PR should have no requested reviewers.

## Slices

| #   | ACs                          | What ships                                                                                          | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `CODEOWNERS`, the reviewer checklist and the `AGENTS.md` rules, with their tests. | 60              |

## Decisions

1 to 3 were resolved with the product owner on 2026-12-07.

1. **All three maintainers own everything.** Replaced by Decision 4.
2. **No review is required.** The ruleset has no pull request rule, so it asks for no approvals and does not turn on "Require review from Code Owners".
3. **The template keeps its sections and gains a reviewer checklist.** `open-pr` and the CI reviewer depend on the current sections.
4. **Only `sbush92` is asked, and passing checks are enough** (Sam, 2026-12-23): PRs no longer need approval, and `hutchibw` and `waifupillowz` are no longer requested.

## Dependencies

- `pr-loop`: the PR template (its AC-1 must still pass) and the `AGENTS.md` Pull requests section.
- `guardrails`: the checklist repeats the signed-commit, secrets and migration-label rules for human reviewers.
