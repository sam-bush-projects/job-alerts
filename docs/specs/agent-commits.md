---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [retro, harness]
---

# Agent commits

## Problem

`pnpm retro:collect` counts a commit as an agent commit only when its message has a `Co-Authored-By: Claude` trailer (`packages/retro/src/collect.ts`). On 2026-12-16 the maintainer dropped Claude trailers from commits. From then on every agent commit would count as human, and every agent PR would get the `human-commits` flag, so the weekly retro would chase hand fixes that never happened. The template repo fixed the same problem with its `agent-commits` spec (sam-bush-projects/ai-bootstrap). This follows the plan's "Learning loop" row (harness table in `job-notification-app-project-plan.md`).

## Scope

**In:**

- A commit whose author email is on the agent list counts as an agent commit, with or without a trailer.
- The agent list lives in one place, `AGENT_AUTHORS` in `packages/retro/src/collect.ts`, default `noreply@anthropic.com`.
- The old trailer rule stays, so commits before 2026-12-16 stay counted right.
- The CLI asks `gh pr view` for commit authors.
- `open-pr` step 2 stops asking for attribution lines and says how a local session sets the agent author.

**Out (and where it goes instead):**

- Re-counting past retros: not planned. The next retro reads the new numbers; past retro files are not edited.
- A PR-level or branch-name rule: not planned while commits carry the author.

## Behaviour

- **Agent commit:** any of the commit's `authors[].email` (from `gh pr view --json commits`) matches an entry in `AGENT_AUTHORS`, compared ignoring case, or the message body has a `Co-Authored-By: Claude` trailer. Everything else that isn't a merge commit is a human commit.
- **`human-commits` flag:** unchanged. A PR with any human commit gets it.
- **Local sessions:** cloud sessions already commit as `Claude <noreply@anthropic.com>`. A local session commits with `git commit --author "Claude <noreply@anthropic.com>" -F <file>`. The commit is still signed by the human's key; only the author field changes.
- No trailer and no attribution line is added to any commit or PR body.

## Acceptance criteria

Test file: `packages/retro/src/agent-commits.test.ts` (override per criterion if needed)

- **AC-1:** Given a fixture PR with a commit whose author email is `noreply@anthropic.com` and whose message has no trailer, when `summarizePr` runs, then that commit counts in agent commits and the PR has no `human-commits` flag.
- **AC-2:** Given a commit with a `Co-Authored-By: Claude` trailer and a human author email, then it counts as an agent commit. Given a commit with neither, then it counts as a human commit and the PR gets the `human-commits` flag. An author email in upper case (`NoReply@Anthropic.com`) still counts as an agent.
- **AC-3:** Given the CLI with a fake `gh` runner, when it runs, then its `gh pr view` call asks for commit authors (`--json` includes `commits`), and an author-only agent commit in the fake output counts as an agent commit in the printed table.
- **AC-4:** Given `.claude/skills/open-pr/SKILL.md`, when the test reads it, then step 2 shows `--author "Claude <noreply@anthropic.com>"` for local sessions and does not mention attribution lines or a `Co-Authored-By` trailer. Test file: `packages/harness/src/skills.test.ts`.
- **AC-5 (live procedure):** After merge, the maintainer runs `pnpm retro:collect --since <merge date>` where `gh` is signed in, after at least one agent PR without trailers has merged. That PR shows its commits under agent commits and no `human-commits` flag. Results recorded below.

## Open questions

- [ ] What marks an agent commit? Default: the author email `noreply@anthropic.com`, as in the template.
- [ ] Should local sessions set the author? Default: yes, through `open-pr` step 2. Without it, local agent commits count as human.
- [ ] Should the old trailer rule go? Default: no. It keeps history before 2026-12-16 counted right.

## Dependencies

- `learning-loop` and `retro-collect-accuracy` (implemented): the collector and its fixtures.
- `skills` (implemented): `open-pr` and `skills.test.ts`.

## Live procedure results

Filled in after merge: date, command, result, link.
