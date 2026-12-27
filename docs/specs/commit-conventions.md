---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
evidence-date: 2026-12-27
---

# commit-conventions: check commit subjects and PR titles

## Problem

Agents here write commit subjects and PR titles as `feat(harness): …` by habit. No file states the format and nothing checks it, so it holds only while each agent happens to follow it. Both texts end up on `main`: GitHub names a squash commit after the only commit of a one-commit PR, and after the PR title otherwise. The prefix has held in the last 60 merged PRs (2026-12-27), but length has not: 56 of their 117 commits, merges left out, have a subject over 72 characters.

This ports the template's spec of the same name (sam-bush-projects/ai-bootstrap #108 and #109). It follows the "AI-led development harness" section of `job-notification-app-project-plan.md`: hooks enforce rules the agent might forget.

## Scope

**In:**

- One rule in one module, `packages/harness/src/commit-subject.ts`.
- A husky `commit-msg` hook that runs it on every commit message.
- A `pr-title` CI check that runs it on the PR title.
- The rule in `AGENTS.md` Conventions and in the `open-pr` skill.

**Out (and where it goes instead):**

- Renaming past commits or PRs: not planned. History stays as it is.
- Checking commit bodies, trailers, the summary's case, or scopes against a list: not planned. Only the shape and length of the first line are checked.
- The template's change to the retro's `follow-up` flag (its AC-8): not needed. The retro here has no flag for titles that start with `Record`.
- Naming `pr-title` as a required check in the `pr-loop` spec (ai-bootstrap #110): not needed while the check isn't required (first open question).
- Changelogs or versions made from commits: not planned. Nothing here uses them.

## Behaviour

**The rule.** A commit subject or a PR title is `<type>[(<scope>)][!]: <summary>`.

- `type` is one of `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `build`, `perf`, `style`, `revert`.
- `scope` is optional: lowercase letters, digits and `-`.
- One space follows the colon, then a summary that isn't empty.
- A commit subject has at most 72 characters, a PR title at most 100. The longest title in the last 168 merged PRs has 100.

Subjects that git writes itself pass whatever their length, in commit messages only: those starting with `Merge `, `Revert "`, `Reapply "`, `fixup! `, `squash! ` or `amend! `.

The subject is the first line that isn't blank and doesn't start with `#`. A custom `core.commentChar` isn't handled.

**Script.** `node packages/harness/src/bin/commit-subject.ts --file <path>` checks a commit message file, and `--title <text>` a PR title. Node built-ins only, so it runs without an install.

- Exit 0: the text passes, with no output.
- Exit 1: one line on stderr, `commit-subject: <reason>: "<subject>"`. For an unknown type the reason lists the allowed ones.
- Exit 2: wrong arguments or an unreadable file, with a `commit-subject:` usage line.

**Hook.** `.husky/commit-msg` runs the script with `--file "$1"`, and a bad subject stops the commit. Husky already points git at `.husky/`, so nobody has a new setup step.

**CI.** `.github/workflows/pr-title.yml`, job `pr-title`, runs on `pull_request` (`opened`, `edited`, `synchronize`, `reopened`) with a read-only token and a 5 minute timeout. The title is untrusted text, so it reaches the script only through `env`. Dependabot's PRs are skipped, because it writes its own titles. The check isn't required by the ruleset, like `review-verdicts`: `pnpm pr:queue` refuses a red one, and a human can still merge. Editing the title runs it again, and the newer green run clears the red one.

**Docs.** A line in `AGENTS.md` Conventions names the format, the module and PR titles. `AGENTS.md` is 17,977 bytes and 199 lines, against limits of 18,000 bytes and fewer than 200 lines, so slice 1 shortens lines that repeat each other to make room and drops no rule. `open-pr` shows the format where it commits (step 2) and where it opens the PR (step 3), with an example such as `feat(harness): check PR titles (commit-conventions 2/2)`. Slice 2 adds to "Fixing an open PR" that a red `pr-title` check is fixed by editing the title, with no commit, and describes the check in `.claude/rules/pr.md`. The new module gets its line in `.github/security-paths.txt`.

## Acceptance criteria

Test file: `packages/harness/src/commit-subject.test.ts` unless stated.

- **AC-1:** Given commit subjects `feat: add x`, `fix(harness): y`, `feat!: drop z`, `docs(specs): w (slug 1/2)`, `Merge branch 'main' into x`, `Revert "feat: x"`, `Reapply "feat: x"` and `fixup! feat: x`, and one of exactly 72 characters, when the rule checks each, then each passes.
- **AC-2:** Given commit subjects `Add the spec`, `feat:no space`, `feat: ` with no summary, `feature: x`, `feat(Harness): x` and one of 73 characters, when the rule checks each, then each fails with a reason that names the broken part, and the reason for `feature` lists the allowed types. Given PR titles `Merge my changes` and `fixup! feat: x`, then both fail. A title of 100 characters passes and one of 101 fails.
- **AC-3:** Given a message file that starts with blank and `#` lines, when the script runs with `--file`, then it judges the first real line: exit 0 for a good one, exit 1 with one `commit-subject:` line on stderr for a bad one. A message with no subject exits 1. No argument, an unknown option or an unreadable file exits 2.
- **AC-4:** Given a temporary git repository that uses this repo's `.husky/commit-msg`, when `git commit -m "Add x"` runs, then it fails, prints the `commit-subject:` line and makes no commit; `git commit -m "feat: add x"` makes one.
- **AC-5:** Given `AGENTS.md` and `open-pr`, when the test reads them, then a line in Conventions and steps 2 and 3 of the skill each show `<type>(<scope>): <summary>`, and the Conventions line names `packages/harness/src/commit-subject.ts`. `.github/security-paths.txt` lists that module.
- **AC-6:** Given `.github/workflows/pr-title.yml`, when the test parses it, then it runs on the four `pull_request` types above, has `contents: read` as its only permission, a job `pr-title` with a 5 minute timeout that skips Dependabot, and no `run` step that contains `github.event`; the title is passed through `env`. "Fixing an open PR" in `open-pr` says to fix a red `pr-title` check by editing the title. Test file: `packages/harness/src/pr-title-workflow.test.ts`
- **AC-7:** After slice 2 merges, a draft PR titled `Try a bad title` gets a red `pr-title` check whose log has the `commit-subject:` line. When the title changes to `chore: try a good title`, then the check runs again and passes. Live procedure, below.

**Verification procedure (AC-7):** a cloud thread runs it and records the result under Results. `gh pr create --draft --title "Try a bad title"` from a scratch branch; read the `pr-title` run; `gh pr edit <n> --title "chore: try a good title"`; read the new run; close the PR without merging it.

## Slices

One slice per template PR, as `port-template` asks.

| #   | ACs                          | What ships                                                                        | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the rule, the `commit-msg` hook and the docs (template PR 108). | 280             |
| 2   | AC-6, AC-7                   | The `pr-title` check on the same rule (template PR 109).                          | 120             |

## Open questions

- **Should `main` require the `pr-title` check?** Default: A.

  | Option                  | Basis          | Evidence                                                                                                                                                    | Source                                |
  | ----------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
  | **A. No (recommended)** | data, judgment | `pnpm pr:queue` already refuses any red check. Requiring it needs a human to edit the live ruleset, and a run for each queued PR. Portfolio chose the same. | `packages/harness/src/pr-queue.ts:91` |
  | B. Yes                  | judgment       | It would also stop a human from merging a PR with a bad title. The template requires it.                                                                    |                                       |

- **How long may a commit subject be?** Default: A.

  | Option                             | Basis          | Evidence                                                                                                                                                                                                                                            | Source                                                                                                                                        |
  | ---------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
  | **A. 72 characters (recommended)** | practice, data | The same as the template and Portfolio, and closer to git's advice of 50 at most. It changes a habit: 56 of the last 117 commits here are longer. 52 of those end with a spec, slice or criterion in brackets, which the PR title can hold instead. | https://git-scm.com/docs/git-commit and `gh api repos/sam-bush-projects/job-alerts/pulls/<n>/commits --jq '.[].commit.message'` for each PR   |
  | B. 100 characters                  | practice, data | commitlint's default. 116 of the 117 commits fit, so agents would rarely be stopped.                                                                                                                                                                | https://github.com/conventional-changelog/commitlint/blob/master/@commitlint/config-conventional/src/index.ts and the command above, `gh api` |

- **Use commitlint instead of a script?** Default: A.

  | Option                            | Basis    | Evidence                                                                          | Source |
  | --------------------------------- | -------- | --------------------------------------------------------------------------------- | ------ |
  | **A. No, a script (recommended)** | judgment | The rule is small. A script adds no dependency and runs in CI without an install. |        |
  | B. commitlint                     | judgment | Maintained by others, but one more package to update for a one-line rule.         |        |

## Decisions

- 2026-12-27: drafted from the template's spec. Differences: TypeScript in `packages/harness`, a husky hook, `Reapply "` is exempt too, Dependabot's titles are skipped, the title check isn't required, and the retro change is left out.
- 2026-12-27: approved by Sam with every open question at its default: the title check is not required, commit subjects have at most 72 characters, and a script instead of commitlint.

## Dependencies

- [fast-feedback](fast-feedback.md) (implemented): husky and the pre-commit hook.
- [agent-queue](agent-queue.md) (implemented): `pnpm pr:queue` refuses a red check.
- [context-budget](context-budget.md) (implemented): the size limits of `AGENTS.md`.
- No human setup.

## Results

Live-procedure results, recorded after merge.

- **AC-7:** 2026-12-27 UTC, passed. Cloud thread, with scratch draft PR [#217](https://github.com/sam-bush-projects/job-alerts/pull/217). `gh pr` is refused there, so `gh api` opened the PR and changed its title.
  - Titled `Try a bad title`, [the first run](https://github.com/sam-bush-projects/job-alerts/actions/runs/52069140415) was red. Its log has `commit-subject: no type, expected "<type>(<scope>): <summary>": "Try a bad title"` and exit code 1.
  - The title changed to `chore: try a good title`, with no commit. [A second run](https://github.com/sam-bush-projects/job-alerts/actions/runs/52069190602) started by itself and passed.
  - #217 was closed without merging.
