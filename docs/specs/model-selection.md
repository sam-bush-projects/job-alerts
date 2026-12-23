---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Model selection

## Problem

The four agents name a model but no effort, and nothing records why or when that was last checked. The CI reviewer names neither. `subagents` Decision 1 puts the `reviewer` on Opus, but `pr-review.yml` drops the agent file's frontmatter, so CI falls back to the default for a `claude setup-token` token, which is Sonnet ([model configuration](https://code.claude.com/docs/en/model-config)). All 24 successful review runs from 2026-12-22 22:16 to 2026-12-23 19:49 UTC logged `claude-sonnet-5-5`.

This ports template PR sam-bush-projects/ai-bootstrap#73 (issue #87), adapted.

## Scope

**In:**

- `docs/models.md`: the table of which model and effort runs each agent and CI job, and why, with the date it was last checked. A second table advises which model to start a session on.
- `effort` in the four agent files, and `--model` and `--effort` in `pr-review.yml`. The agents' models don't change.
- `checkModels()`: fails `pnpm check` when a file and the table disagree.

**Out (and where it goes instead):**

- Escalation in `implement-spec`, and a `Models:` line in the PR body → template `model-selection` slice 2, not built yet. It arrives as its own `template-sync` issue, as a new slice of this spec.
- A Haiku `Explore` agent → template slice 3, the same way.
- A row for `conflict-autofix.yml` → issue #86, which adds the workflow. `checkModels()` fails its build until the row exists.
- Updating the pinned Claude action → its own PR. See Known limits.
- A model in `.claude/settings.json` → not planned. A project setting would put every new session on Opus, including the small ones the table gives to Sonnet.

## Behaviour

### `docs/models.md`

Starts with `Checked: YYYY-MM-DD`. Models are aliases (`opus`, `sonnet`, `haiku`), never full IDs, so the table doesn't age with each release.

**Agents** (checked against the files):

| Runs                              | Model  | Effort | Why                                                                                       |
| --------------------------------- | ------ | ------ | ----------------------------------------------------------------------------------------- |
| `planner`                         | opus   | medium | Turns a spec into decisions every later step follows. A wrong plan costs the whole slice. |
| `test-writer`                     | sonnet | medium | Well-scoped: the criteria and the AC → test map are given.                                |
| `implementer`                     | sonnet | medium | Well-scoped: an approved plan, failing tests and `pnpm check` say when it is done.        |
| `reviewer`                        | opus   | high   | Last check before a push. It must find what the author missed.                            |
| `.github/workflows/pr-review.yml` | opus   | high   | The same job as `reviewer`. Must be explicit: the CI token's default is Sonnet.           |

**Sessions** (advice; the human picks the model when starting one):

| Session                                                                            | Model  | Why                                                                        |
| ---------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| Write or amend a spec, run a retro                                                 | opus   | Open-ended judgment, little to check it against.                           |
| Build a slice (`implement-spec`)                                                   | opus   | Runs the agents, checks their reports, reads the diff. The bulk is Sonnet. |
| Fix one red CI check, do a port that needs no spec, record a result, small doc fix | sonnet | Small and well-scoped, with a check or a merged PR to compare with.        |
| A bug nobody has explained yet                                                     | opus   | The cause is unknown, so the task is not well-scoped.                      |

**Rules:** the main session passes no `model` or `effort` when it starts an agent, because either overrides the agent file. One exception: the `implementer` or `test-writer` run that fixes a review's blocking findings gets `model: opus`. The limit of 2 review rounds doesn't change.

### Checker

`checkModels(root)` in `packages/harness/src/models.ts` compares each Agents row with the agent file's `model` and `effort`, or with `--model` and `--effort` in the workflow's `claude_args`. It returns one message per problem:

- `docs/models.md: no Checked: YYYY-MM-DD line`
- `docs/models.md: <runs>: model "<value>" is not opus, sonnet or haiku`
- `docs/models.md: <runs>: effort "<value>" is not low, medium, high, xhigh or max`
- `docs/models.md: <runs>: file not found`
- `<file>: model "<found>" differs from docs/models.md ("<expected>")`, and the same for `effort`. An absent value is shown as `none`.
- `<file>: no row in docs/models.md`, for an agent, or a workflow that uses `anthropics/claude-code-action`.

An invalid value in the table is reported alone, without also comparing that field. `<file>` is the bare name for an agent (`reviewer.md`) and the full path for a workflow.

### Changes from the template's version

- **No notes in `subagents` or `pr-loop`.** The template replaced decisions in both. Here Decision 1 of `subagents` already names these models, and `pr-loop` names none, so the PR touches one spec. Changing an agent's model later means changing the table, the agent file, and Decision 1 with its test.
- **The CI reviewer runs on every push to a ready PR.** In the template it runs only when a human adds a label, so Opus costs more here (Decisions).
- **The checker reuses** `loadAgents()` and the table reader in `specs.ts`.

### Known limits

- The pinned action (v1.0.296) installs Claude Code 2.1.337, whose binary names Opus 5.5 and not 5.6, so CI will most likely review on Opus 5.5. The newest action release on 2026-12-23 (v1.0.298) installs 2.1.345, also older than the 2.1.354 that Opus 5.6 needs.
- `CLAUDE_CODE_EFFORT_LEVEL` in a person's shell overrides the agents' effort. The checker can't see it.

## Acceptance criteria

Test file: `packages/harness/src/models.test.ts`

- **AC-1:** Given the repo, when `checkModels()` runs, then it returns no messages, and `docs/models.md` has the `Checked:` line, both tables, and a row for each of the four agents and `pr-review.yml`.
- **AC-2:** Given a temp project where `implementer.md` has a model that differs from its row, `reviewer.md` has no `effort`, one row's model is `claude-opus-5-6`, one row's effort is `hihg`, one row names a missing file, an extra agent has no row, and the `Checked:` line is gone, when `checkModels()` runs, then it returns exactly the matching message from Behaviour for each.
- **AC-3:** Given a temp workflow that uses `anthropics/claude-code-action` with no `--model`, with a `--model` or `--effort` that differs from its row, or with no row, when `checkModels()` runs, then it returns a message naming the workflow. With matching flags it returns none.
- **AC-4:** Given `AGENTS.md` and `docs/models.md`, then the Subagents section links `docs/models.md` and says to pass no model or effort otherwise, and the Rules section has the one exception (`model: opus` for the run that fixes blocking findings).
- **AC-5 (live procedure):** Given the slice's PR, whose review run uses the PR's own `pr-review.yml`, when that run finishes, then its log shows a `"model"` that starts with `claude-opus-`, and the PR has the review comment. The agent runs `gh api repos/sam-bush-projects/job-alerts/actions/jobs/<job id>/logs | grep -E '"(model|num_turns|total_cost_usd)"'` and records the result below, before merge.

## Slices

| #   | ACs                          | What ships                                                                                                     | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: `docs/models.md`, the agents and the CI reviewer set from it, and the check in `pnpm check`. | 390             |

The estimate includes this spec, which ships in the same PR. The slice changes more than 4 files outside tests and docs (four agent files, one workflow, `models.ts`, `specs.ts`). It stays whole because each agent file changes by one line, and the check fails if any is left out.

## Decisions

- 2026-12-23 (Sam): approved, with `opus` at `high` for the CI reviewer. The alternative was `sonnet` at `medium`, today's cost.
  - The 24 runs above cost about $0.22 each at API prices, 12 to 32 cents. They bill to the Claude subscription, so this measures usage and is not a charge.
  - Opus 5.5 costs twice as much per token as Sonnet 5.5 ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)), so expect at least $0.44 a run. `high` effort adds more; AC-5 records the first run.
  - The longest of the 24 runs took 20 of its 30 turns. If Opus hits the limit before it comments, the review check goes red.

## Dependencies

- `subagents`: Decision 1 sets the agents' models. This adds effort and the check.
- `pr-loop`: the CI reviewer. This adds two flags to `claude_args`.
- `template-sync`: the ledger row for template PR #73.

## Live procedure results

- **AC-5, 2026-12-23: passed.** The [review run on PR #96](https://github.com/sam-bush-projects/job-alerts/actions/runs/51465004810/job/159039603319) logged `"model": "claude-opus-5-5"` and `--effort high`, and posted [its comment](https://github.com/sam-bush-projects/job-alerts/pull/96#issuecomment-8013221034). It took 11 of 30 turns, 73 seconds and $0.62 at API prices, against an average of $0.22 on Sonnet.
