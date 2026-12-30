---
status: approved # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
evidence-date: 2026-12-30 # the day the sources were read
---

# grill-me

## Problem

A rough idea goes straight to `write-spec`, which drafts a whole spec and lists the gaps at the end. By then the agent has guessed what is being built, and the maintainer has to find the wrong guesses in a long document. A short interview before the spec draws the plan out one decision at a time, until both sides mean the same thing. This ports the template's `grill-me` spec (sam-bush-projects/ai-bootstrap #90) and extends the "Skills" row of the plan's AI-led development harness (`job-notification-app-project-plan.md`).

The method comes from the `grill-me` and `grilling` skills in Matt Pocock's skills plugin (MIT license). This skill is written for this repo and doesn't need that plugin installed.

Slice 1 made the interview optional, and `write-spec` suggests it only when a request is too vague to write a Problem section. So a new idea can still go straight to a draft spec with the agent's guesses in it. Slice 2 makes the interview the first step of every new idea. It ports sam-bush-projects/ai-bootstrap#152.

## Scope

**In:**

- A `grill-me` skill in `.claude/skills/grill-me/SKILL.md` that interviews the person and writes a brief.
- `docs/briefs/_template.md`: the one-page brief the interview ends in.
- `write-spec` starts from an agreed brief when there is one, and doesn't ask again what it settles.
- The skill in the harness skill tests, the `AGENTS.md` Skills list and the `README.md` "Spec first" step.
- Slice 2: `write-spec` runs the interview first when a request is a new idea, and carries on from the agreed brief.

**Out (and where it goes instead):**

- Acceptance criteria, slices and file-level design: `write-spec` and `planner`, after the brief.
- An interview for work that is not a new idea (see What counts as a new idea): it goes straight to `write-spec`.
- A hook or check that blocks a spec with no brief: not planned. The skills carry the rule.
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

`write-spec` looks for an agreed brief on the topic. It copies the brief's decisions into the spec, turns each assumption into an open question with its default, links the brief under Dependencies, and lists the brief as a file to commit with the spec. With no agreed brief it works from the request, but a new idea gets its brief first (slice 2, below).

An agreed brief is not an approved spec. Nothing is built from a brief alone.

**Changes from the template's version:**

- The interview reads the project plan. When the idea is outside the plan or the MVP tier, the agent says so and asks whether to go on. A yes is recorded in the brief's Decisions, and `write-spec` takes it as the answer to its own "the plan does not support the feature" stop.
- The agent says the brief is uncommitted (step 8). The template's skill doesn't, and here each session works in its own worktree, so a brief left behind is easy to lose.

### A new idea starts with the interview (slice 2)

**What counts as a new idea:** a request for something that doesn't exist yet, such as a new app, feature or harness layer, that no agreed brief, spec or dated decision describes. A row in the project plan doesn't settle it: the row is one line. These are not new ideas:

- a fix, or a change to something an existing spec covers;
- a template port;
- a lesson from a retro.

When the agent can't tell, it treats the request as a new idea.

1. The person describes the idea in their own words. They don't need to name a skill.
2. `write-spec` finds no agreed brief, says in one line that it starts with a few questions, and runs `grill-me`. No spec file exists yet.
3. The interview fits the idea. `grill-me` already skips every topic that the idea, the plan or the repo settles, so a clear idea gets the restatement and one short round. It never skips the restatement or the "Is this what you want to build?" question.
4. After the yes, `grill-me` hands the agreed brief back to `write-spec`, which drafts the spec in the same session without asking whether to go on. The spec's PR holds the brief too.
5. The person can skip the interview by saying so. `write-spec` then works from the request, and each guess it makes becomes an open question. The agent never skips it on its own.

With no person there to answer, `grill-me` stops and reports its questions, as it does today, and no spec is drafted.

## Acceptance criteria

Test file: `packages/harness/src/grill-me.test.ts` unless stated.

- **AC-1:** Given `.claude/skills/` and `AGENTS.md`, when the harness tests run, then `grill-me` is one of exactly eight skills, it passes the checks every skill gets (name, description, `pnpm` scripts and paths that exist), and the `AGENTS.md` Skills section names it. Test files: `packages/harness/src/skills.test.ts` and `packages/harness/src/grill-me.test.ts`.
- **AC-2:** Given `grill-me`'s SKILL.md, when the test reads it, then its Steps say to look up facts and ask only for decisions, to ask in rounds of numbered questions, to give a recommended answer and a reason with each, to hold back a question that depends on an open one, to turn unanswered questions into assumptions, and to ask before going on with an idea outside the plan; and its Never section forbids writing code, tests or a spec during the interview, and setting `status: agreed` without the person's yes.
- **AC-3:** Given `docs/briefs/_template.md`, when the test reads it, then its frontmatter has `status: draft` and it has the nine sections from Behaviour in that order; and `grill-me`'s Steps name the template and `docs/briefs/<slug>.md`, and say the brief is uncommitted and is committed with the first spec's PR.
- **AC-4:** Given `write-spec` and `README.md`, when the test reads them, then `write-spec`'s Checklist uses a brief only when it says `status: agreed`, turns its assumptions into open questions, commits the brief with the spec and still works without a brief; and the README's "Spec first" step names `/grill-me`.
- **AC-5:** (live procedure, after merge) Given a real idea, when a human runs `/grill-me <idea>` in Claude Code in this repo, then the agent asks at least one round of numbered questions with recommended answers before it writes any file, and ends with a `docs/briefs/<slug>.md` whose status is `agreed` only after the human says yes. The result is recorded below.
- **AC-6:** Given `write-spec`'s SKILL.md, when the test reads it, then its Checklist says to run `grill-me` before creating the spec file when the request is a new idea with no agreed brief, says a plan row alone doesn't settle an idea, names the kinds of request that are not new ideas, treats an unclear case as a new idea, and lets only the person skip the interview; and it no longer says to suggest `grill-me` once.
- **AC-7:** Given `grill-me`'s SKILL.md, when the test reads it, then its description says to use it when a human brings a new idea, and its Steps say to restate the idea and ask for the final yes even when the idea is clear, and to go back to `write-spec` with the agreed brief, without asking, when `write-spec` started the interview.
- **AC-8:** Given `AGENTS.md` and `README.md`, when the test reads them, then the `AGENTS.md` Skills section and the README's "Spec first" step say a new idea starts with `grill-me`.
- **AC-9:** (live procedure, after merge) Given a new session in this repo, when a human describes a new idea without naming a skill, then the agent's first questions are a numbered `grill-me` round, no new file is in `docs/specs/` until the brief is `agreed`, and the draft spec links that brief. The result is recorded below.

## Slices

| #   | ACs                          | What ships                                                                                                             | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the `grill-me` skill, the brief template and `write-spec` starting from an agreed brief, with tests. | 400             |
| 2   | AC-6, AC-7, AC-8, AC-9       | A new idea starts with the interview: `write-spec` runs `grill-me` first and drafts the spec from the agreed brief.    | 200             |

Slice 1 is one slice, because a brief that `write-spec` ignores is no use on its own. The estimate includes this spec and its handoff.

## Open questions

- **When the interview runs (slice 2).** Default: A.

  | Option                                                           | Basis          | Evidence                                                                                                                                                 | Source                                                                                       |
  | ---------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | **A. Every new idea, unless the person says skip (recommended)** | data, judgment | Since slice 1 merged (2026-12-25), 12 specs were added here, four of them for the product, and no brief was written. A clear idea costs one short round. | `git log --since=2026-12-25T22:44:00Z --diff-filter=A --name-only -- docs/specs docs/briefs` |
  | B. Every request, fixes and ports included                       | judgment       | Nothing slips through, but a one-line fix or a port gets an interview about something already settled.                                                   |                                                                                              |
  | C. Only when the agent finds the idea unclear                    | judgment       | The fewest questions, but an agent that guessed wrong doesn't know that it is unclear. This is close to today's rule.                                    |                                                                                              |

- **A feature that has a row in the project plan, but no spec.** Default: A.

  | Option                                                       | Basis          | Evidence                                                                                                                                                                 | Source                                    |
  | ------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
  | **A. It is a new idea and gets the interview (recommended)** | data, judgment | A plan row is one line, such as "Daily digest option and per-watch check frequency". It says what and why, not how it behaves. The interview skips what the row settles. | `job-notification-app-project-plan.md:32` |
  | B. The plan settles it, so it goes straight to `write-spec`  | judgment       | One round less for v1 features, but the agent guesses the behaviour again, which is the problem this slice fixes.                                                        |                                           |

## Decisions

Approved by Sam on 2026-12-25, with both open questions at their defaults.

1. **An idea outside the plan or the MVP tier:** `grill-me` says so and asks. A yes goes in the brief's Decisions, and `write-spec` doesn't ask again.
2. **Committing the brief:** with the first spec's PR. `grill-me` tells the person it is uncommitted until then.

Approved by Sam on 2026-12-30 (decision card in the project thread), slice 2 with both open questions at their defaults: every new idea starts with the interview unless the person says skip, and a plan row alone doesn't settle an idea.

## Dependencies

- `skills`: the checks every skill gets. Its AC-1 text still lists three skills (see Out).
- `template-sync`: slice 1 is the port of ai-bootstrap #90, and slice 2 of #152.
- `context-budget`: `AGENTS.md` has 242 bytes and one line free under its caps, so the Skills list gets one short line.

## Live procedure results

Filled in after merge: date, command, result.
