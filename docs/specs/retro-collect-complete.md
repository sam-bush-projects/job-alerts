---
status: implemented
phase: Foundations
packages: [retro]
evidence-date: 2026-12-28
---

# Retro collect complete

## Problem

`pnpm retro:collect` could not collect the week of 2026-12-21 by itself (`docs/retros/2026-W52.md`). It stops at 100 PRs and the week had 127. It calls `gh pr` and `gh run`, which cloud threads refuse, and the weekly retro runs in one. It also counts only the last attempt of a CI run, so #212, which failed four times before it passed, shows 0 failures. This follows the plan's "Learning loop" row (harness table in `job-notification-app-project-plan.md`): "Weekly retro: which tasks needed human fixes, then update AGENTS.md, skills and tests".

## Scope

**In:**

- Reading every merged PR of the range, however many, with `gh api` only.
- Counting each failed attempt of a CI run.
- A totals line, so the retro doesn't add columns up by hand.

**Out (and where it goes instead):**

- Counting red deploys on `main`: not planned. The retro reads them from the Actions page when they matter.
- New flags or a changed meaning of the existing ones: not planned.
- The template's own collector (`scripts/retro-collect.mjs`): it already uses `gh api`. Changes to it belong in `ai-bootstrap`.

## Behaviour

- **Requests:** every call is `gh api` with a GET, and every list is read with `per_page=100` and `page=<n>` until a page has fewer than 100 items. `--paginate` isn't used: it can stop after the first page in a cloud thread.
- **PRs in the range:** closed PRs whose `merged_at`, as a UTC date, is from `--since` to `--until`, both included.
- **CI failures:** the failed attempts of the `CI` and `PR review` workflows on the PR's own commits. An attempt that a later one replaced still counts.
- **Totals:** under the first line, `Totals: <n> agent commits, <n> human commits, <n> review rounds (<n> blocking), <n> CI failures, <n> core lines.` A PR with `?` core lines is left out of that sum.
- **Replaced:** the limit warning of `retro-collect-accuracy` AC-4 goes, because nothing is cut off any more. That criterion is marked removed in the slice that ships this. The table, its columns and its flags stay as they are.

## Acceptance criteria

Test file: `packages/retro/src/complete.test.ts`. All offline, with a fake `gh`.

- **AC-1:** Given a fake `gh` with 127 PRs merged in the range over two pages, when the collector runs, then the first line says `127 merged PRs`, the table has 127 rows and stderr is empty.
- **AC-2:** Given any run, then every `gh` call starts with `api`, and none has a method other than GET.
- **AC-3:** Given PRs merged at `2026-12-20T23:59:59Z`, `2026-12-21T00:00:00Z`, `2026-12-27T23:59:59Z` and `2026-12-28T00:00:00Z`, and one closed without a merge, when the range is 2026-12-21 to 2026-12-27, then only the second and third are listed.
- **AC-4:** Given a second page that fails, then the exit code is 1, stderr starts with `gh failed:` and stdout is empty, so a partial week never looks complete.
- **AC-5:** Given a PR with one `PR review` run that failed on attempts 1 to 4 and passed on attempt 5, then its row shows 4 CI failures and the flags `ci-failures` and `limit-hit`. A cancelled attempt doesn't count.
- **AC-6:** Given two PRs with 2 and 1 agent commits, 0 and 1 human commits, 3 and 1 review rounds (1 and 0 blocking), 4 and 0 CI failures, and 120 and `?` core lines, then the output has `Totals: 3 agent commits, 1 human commits, 4 review rounds (1 blocking), 4 CI failures, 120 core lines.`
- **AC-7 (live procedure):** After slice 2 merges, an agent in a cloud thread runs `pnpm retro:collect --since 2026-12-21 --until 2026-12-27`. It lists 127 PRs, and #212 shows 4 CI failures. Results recorded below.

## Slices

| #   | ACs                    | What ships                                                                               | Est. core lines |
| --- | ---------------------- | ---------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: every PR of the range read through `gh api`, printed in today's table. | 300             |
| 2   | AC-5, AC-6, AC-7       | Honest counts: failed attempts and the totals line.                                      | 180             |

Slice 2 joins two small changes to the same printed counts, so it stays one slice.

## Open questions

None open.

## Decisions

1. **The CI column counts every failed attempt** (Sam, 2026-12-29, with the approval of this spec). Re-runs hid seven failed attempts on #171, #212 and #213 in the week of 2026-12-21 (`docs/retros/2026-W52.md`). The alternative was the last attempt only, which keeps older retros comparable.

## Dependencies

- `learning-loop`: the command, the table and the Monday issue. Its AC-5 names the `gh pr list` call, so slice 1 updates that criterion and its test. The CLI tests of its AC-1 and AC-2 in `packages/retro/src/collect.test.ts` use the same fake, so they move to `gh api` with their fixtures.
- `retro-collect-accuracy`: AC-4 is removed. The tests of AC-1 and AC-7 fake `gh run list`, so slice 1 moves them to `gh api`; what they prove stays.
- Texts that go stale: the Behaviour sections of `learning-loop` (the `gh` calls, "Failed runs") and `retro-collect-accuracy` ("CI runs", "List limits"). Also, `packages/retro/AGENTS.md` names the old `gh` calls and the 100-item warning (slice 1), and `retro` skill step 4 says that no totals are printed (slice 2). Each slice corrects its own.
- `agent-commits`: how agent commits are recognised stays. Its AC-3 names the `gh pr view` call, so slice 1 updates that criterion and its test.
- `vertical-slices`: AC-11 stays. Its test in `packages/retro/src/core-lines.test.ts` fakes `gh pr view`, so slice 1 moves it to `gh api`.

## Live procedure results

- **AC-7, 2026-12-30 UTC: passed.** After slice 2 merged (#251), an agent in a cloud thread ran `pnpm retro:collect --since 2026-12-21 --until 2026-12-27` from `main` at `db43388`. It exited 0 after 3 min 23 s, with no warning. The first line was `127 merged PRs from 2026-12-21 to 2026-12-27, 22 flagged.`, and #212 showed 4 CI failures with the flags `ci-failures` and `limit-hit`. The totals line was `Totals: 250 agent commits, 0 human commits, 167 review rounds (3 blocking), 15 CI failures, 32172 core lines.`
