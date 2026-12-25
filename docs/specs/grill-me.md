---
status: draft # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# grill-me

## Problem

A rough idea goes straight to `write-spec`, which drafts a whole spec and lists the gaps at the end. By then the agent has guessed what is being built, and the maintainer has to find the wrong guesses in a long document. A short interview before the spec draws the plan out one decision at a time, until both sides mean the same thing. This ports the template's `grill-me` spec (sam-bush-projects/ai-bootstrap #90) and extends the "Skills" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

The method comes from the `grill-me` and `grilling` skills in Matt Pocock's skills plugin (MIT license). This skill is written for this repo and doesn't need that plugin installed.

## Scope

**In:**

- A `grill-me` skill in `.claude/skills/grill-me/SKILL.md` that interviews the person and writes a brief.
- `docs/briefs/_template.md`: the one-page brief the interview ends in.
- `write-spec` starts from an agreed brief when there is one, and doesn't ask again what it settles.
- The skill in the harness skill tests, the `AGENTS.md` Skills list and the `README.md` "Spec first" step.

**Out (and where it goes instead):**

- Acceptance criteria, slices and file-level design: `write-spec` and `planner`, after the brief.
- Making the interview mandatory: not planned. A small fix or a clear request goes straight to `write-spec`.
- Checking each brief in `pnpm check`: not planned. The person confirms the brief, and the spec made from it is checked.
- The template's bootstrap prompt changes: template-only.
- Correcting the skill count in `docs/specs/skills.md` AC-1: its own docs PR, because a PR touches one spec.

## Behaviour

The person runs `/grill-me <idea>`, or says they want to plan or think something through before building it. The agent then:

1. Reads what the repo already says about the idea: `AGENTS.md`, `job-notification-app-project-plan.md`, the spec index, any brief on the topic and the code involved. It looks up facts itself and asks the person only for decisions.
2. Restates the idea in two or three sentences, so that a wrong reading shows up at once.
3. Asks in rounds. A round holds every question that can be answered now. A question that depends on an unanswered one waits for a later round. Each question is numbered and has a recommended answer with the reason, so the person can reply "yes to all" or "2: no, because …".
4. Covers these topics, skipping any that the idea or the repo already settles: the goal and who it is for, what success looks like, what is in and out, the main path a user takes, what happens when things go wrong, limits (data, cost, security, deadlines), and the smallest useful first version.
5. Follows up when an answer is vague, or contradicts an earlier one or the repo. It names the conflict and doesn't pick a side silently.
6. Ends when no question is left open, or when the person says to stop. Every question still open becomes an assumption, with the recommended answer.
7. Writes `docs/briefs/<slug>.md` from the template, shows it, and asks: "Is this what you want to build?" The brief stays `status: draft` until the person says yes. Then it becomes `status: agreed`, with the date.
8. Says that the brief is an uncommitted file, which only this worktree has until it is committed with the first spec's PR. Then it offers `write-spec` as the next step, and names the spec to write first.

The brief has these sections and fits on about one page: **Goal**, **Who it is for**, **Success looks like**, **In**, **Out**, **How it works**, **Decisions** (each with the reason), **Assumptions** (not confirmed by the person), **Specs to write** (in order).

`write-spec` looks for an agreed brief on the topic. It copies the brief's decisions into the spec, turns each assumption into an open question with its default, links the brief under Dependencies, and lists the brief as a file to commit with the spec. With no agreed brief it works as it does today. When a request is too vague to write a Problem section, it suggests `grill-me` once.

An agreed brief is not an approved spec. Nothing is built from a brief alone.

**Changes from the template's version:**

- The interview reads the project plan. When the idea is outside the plan or the MVP tier, the agent says so and asks whether to go on. A yes is recorded in the brief's Decisions, and `write-spec` takes it as the answer to its own "the plan does not support the feature" stop.
- The agent says the brief is uncommitted (step 8). The template's skill doesn't, and here each session works in its own worktree, so a brief left behind is easy to lose.

## Acceptance criteria

Test file: `packages/harness/src/grill-me.test.ts` unless stated.

- **AC-1:** Given `.claude/skills/` and `AGENTS.md`, when the harness tests run, then `grill-me` is one of exactly eight skills, it passes the checks every skill gets (name, description, `pnpm` scripts and paths that exist), and the `AGENTS.md` Skills section names it. Test files: `packages/harness/src/skills.test.ts` and `packages/harness/src/grill-me.test.ts`.
- **AC-2:** Given `grill-me`'s SKILL.md, when the test reads it, then its Steps say to look up facts and ask only for decisions, to ask in rounds of numbered questions, to give a recommended answer and a reason with each, to hold back a question that depends on an open one, to turn unanswered questions into assumptions, and to ask before going on with an idea outside the plan; and its Never section forbids writing code, tests or a spec during the interview, and setting `status: agreed` without the person's yes.
- **AC-3:** Given `docs/briefs/_template.md`, when the test reads it, then its frontmatter has `status: draft` and it has the nine sections from Behaviour in that order; and `grill-me`'s Steps name the template and `docs/briefs/<slug>.md`, and say the brief is uncommitted and is committed with the first spec's PR.
- **AC-4:** Given `write-spec` and `README.md`, when the test reads them, then `write-spec`'s Checklist uses a brief only when it says `status: agreed`, turns its assumptions into open questions, commits the brief with the spec and still works without a brief; and the README's "Spec first" step names `/grill-me`.
- **AC-5:** (live procedure, after merge) Given a real idea, when a human runs `/grill-me <idea>` in Claude Code in this repo, then the agent asks at least one round of numbered questions with recommended answers before it writes any file, and ends with a `docs/briefs/<slug>.md` whose status is `agreed` only after the human says yes. The result is recorded below.

## Slices

| #   | ACs                          | What ships                                                                                                             | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the `grill-me` skill, the brief template and `write-spec` starting from an agreed brief, with tests. | 400             |

One slice, because a brief that `write-spec` ignores is no use on its own. The estimate includes this spec and its handoff.

## Open questions

- [ ] What happens when the idea is outside the plan or the MVP tier? Default: `grill-me` says so and asks. A yes goes in the brief's Decisions, and `write-spec` doesn't ask again.
- [ ] When is the brief committed? Default: with the first spec's PR, and `grill-me` tells the person it is uncommitted until then. A separate PR for each brief would be one more thing to review.

## Dependencies

- `skills`: the checks every skill gets. Its AC-1 text still lists three skills (see Out).
- `template-sync`: this is the port of ai-bootstrap #90.
- `context-budget`: `AGENTS.md` has 242 bytes and one line free under its caps, so the Skills list gets one short line.

## Live procedure results

Filled in after merge: date, command, result.
