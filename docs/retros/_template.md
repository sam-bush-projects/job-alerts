# Retro: week <YYYY>-W<ww>

Range: <since> to <until>

## Data

Paste the output of `pnpm retro:collect --since <date>`.

Compare each measure the previous retro (the latest file in `docs/retros/`) named with its value in this week's data. Give both values with their number of PRs, and compare per PR. Leave out a lesson with `no column measures this`. If nothing is left, or there is no earlier retro, say "None".

| Lesson | Measure | Value then | Value now |
| ------ | ------- | ---------- | --------- |

## What needed a human

Each flagged PR and each hand fix the human reported: what happened, in one or two lines.

## Root causes

For each item above, and each measure that did not improve and is not already at its best, the missing rule, skill step or test (not the symptom).

## Changes

What was written down, and where: an `AGENTS.md` line, a skill step, a test, or a draft spec.

Then table each lesson. Measure is the `pnpm retro:collect` column it should move, or `no column measures this`. This week is its value with the number of PRs, for example `3 CI failures in 11 PRs`.

| Lesson | Measure | This week |
| ------ | ------- | --------- |

## Carried over

Lessons not encoded this week, each with the reason.
