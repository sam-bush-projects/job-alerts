---
name: retro
description: Run the weekly retro on how agent-led work went, find the root cause of every task that needed a human fix, and write the lessons into the rules, skills and tests. Use when the Monday retro issue is open, the user asks for a retro, or at the end of a week of spec work.
---

# retro

Purpose: turn the week's human fixes into written rules, so the harness improves as the project grows. The retro proposes; a human approves the PR.

## Read first

- `AGENTS.md` (in context): Learning loop.
- `docs/specs/learning-loop.md`: what counts as "needed a human fix".
- `docs/retros/README.md`: the lessons log, so you don't repeat an old lesson.
- The Monday "Retro: week of <date>" issue, if one is open.
- `docs/setup.md`: the human setup ledger.

## Steps

1. Run `pnpm retro:collect --since <YYYY-MM-DD> --until <YYYY-MM-DD>` with the dates of the week the open `Retro:` issue names, or, with no open issue, of the last full Monday to Sunday (UTC). Check: you have the summary table with flagged PRs first. Then run `pnpm setup:check` and record each `fail` as a finding. Use the Verify commands in `docs/setup.md` only for the rows the command doesn't cover. A setting that is "not done" or no longer matches its row, or a live procedure pending for more than a week, is a finding.
   Then compare each measure the previous retro (the latest file in `docs/retros/`) named with its value in this week's data. It goes in the table under Data, with the number of PRs. Compare per PR, not raw totals. Leave out a lesson with `no column measures this`. With no earlier retro, or no measure to compare, write "None". A measure that did not improve, unless it is already at its best, is a finding for step 3.
2. Ask the human which tasks they fixed or steered by hand: a hook lockout, a plan they had to correct, a correction in chat. Nothing else records these. Wait for the answer.
3. For each flagged PR, each item from step 2 and each measure that did not improve (step 1), find the root cause: read the review comment, the CI log and the human commits' diff. Name the missing rule, skill step or test, not just the symptom.
4. Write `docs/retros/<YYYY>-W<ww>.md` from `docs/retros/_template.md`: data, what needed a human, root causes, changes, carried over.
   In the lesson table under Changes, name the `pnpm retro:collect` column each lesson should move and its value this week. Take that value from the collector's `Totals:` line, under its first line; it leaves PRs with `?` core lines out of that sum. Weeks differ in PR count, so record the number of PRs too (it is in the collector's first line), for example `3 CI failures in 11 PRs`. If no column covers a lesson, write `no column measures this`.
5. Make the small changes in the same branch: an `AGENTS.md` line, a skill step, a gotcha in a package `AGENTS.md`. Anything that changes behaviour or needs a new test gets a spec through the `write-spec` skill, as a draft for the human.
6. Add each lesson to the lessons log in `docs/retros/README.md`: date, lesson, where it was encoded, link.
7. Open the PR with the `open-pr` skill. The human queues it, or asks you to.

## Never in a retro

- Never edit a test to make it pass.
- Never weaken a guardrail (sandbox, permission rules, hooks) unless the human explicitly agrees in the session.
- Never edit an approved spec's acceptance criteria. Those changes go through the normal spec process.

## Stop and report if

- `gh` isn't logged in, so `pnpm retro:collect` fails.
- A lesson can only be encoded by weakening a guardrail and the human hasn't agreed.

## Report

- The retro file path, the lessons added to the log, the specs drafted, and the PR link.
- Each of the previous retro's measures, and whether it improved.
