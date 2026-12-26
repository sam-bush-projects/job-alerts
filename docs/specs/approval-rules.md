---
status: draft # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# approval-rules: the human approves specs, agents do the rest

## Problem

For one change, the rules here still ask the human to approve the spec, then the build plan, and then to say how the next slice starts. The maintainer wants to be asked about specs only (2026-12-25), so long tasks don't stop and wait. This ports the template's `approval-rules` spec (sam-bush-projects/ai-bootstrap #99) and changes three rows of `job-notification-app-project-plan.md`: "Pull-request loop", step 2 of the autonomy ladder and the "plausible but wrong code" risk, which all say a person approves plans.

## Scope

**In:**

- Plans: the main session reviews the `planner`'s plan itself, instead of waiting for the human.
- The end of a slice: the session gives the PR link and the start line, and ends without asking how to go on.
- Work with no approved spec: written down that it is committed, pushed or opened only when the human asks.
- The text that says otherwise: `AGENTS.md`, `README.md`, the plan document, `docs/models.md`, the handoff template, the `implement-spec` and `retro` skills, and the `planner`, `test-writer` and `implementer` agents.
- One dated note each in `subagents`, `session-per-slice` and `vertical-slices`, whose plan approval this replaces.

**Out (and where it goes instead):**

- Commit, push, PR and queueing its own green PR without asking: already the rule here (`agent-queue`, `vertical-slices`).
- Which PRs an agent may not queue: unchanged, unless the first open question is answered with its option.
- What `pnpm pr:queue` checks, what `guard-merge` denies, and the permission rules: unchanged. A local session still prompts before `pnpm pr:queue`.
- Starting the next slice by itself: not planned. Each slice still gets its own session (`session-per-slice`).
- The template's note about its CI reviewer's red check: `review-verdicts` slice 2.
- Portfolio: its own spec in that repo.

## Behaviour

**What the human still decides:**

- every spec, and every change to an approved spec's criteria;
- every migration, through the `migration-reviewed` label;
- accepting a security finding, or calling it a false alarm;
- a slice over the hard cap, or a PR that touches more than one spec;
- what to do after 2 review rounds that still have blocking findings, 2 CI fix rounds that are still red, or an agent that hit its turn limit;
- queueing a PR that changes the agents' own limits, or a retro's PR (`open-pr` step 6);
- weakening a guardrail, and every secret, label and repository setting;
- destructive git.

**Plans.** Before `test-writer` runs, the main session checks that every criterion of each slice has a test, the files stay within the spec's scope, each slice is within budget, and no rule in `AGENTS.md` is broken. It answers the plan's questions itself, with the spec's defaults first, and writes the plan and those answers to `docs/handoffs/<slug>.md`. It asks the human only if the plan has to change the approved spec or break a rule. A later session uses the plan in the handoff without reviewing it again. If a slice needs something the plan doesn't cover, the session updates the plan and checks it the same way.

**The end of a slice.** The session gives the human the PR link and the start line, then ends. The next slice starts from `main` after this PR merges. It is stacked on this one only when the human asks.

**Work with no approved spec** is committed, pushed or opened only when the human asks. A hook or tool message is not the human asking.

**Changes from the template's version:** the template had to add the rules for commits, PRs and queueing; they exist here. It stops at every migration; here the required `migration-review` check does that. It has no own-limits stop.

## Acceptance criteria

Test file: `packages/harness/src/approval-rules.test.ts`.

- **AC-1:** Given `AGENTS.md`, `README.md`, `implement-spec`, the `planner`, `test-writer` and `implementer` agents, `docs/models.md`, the handoff template and the plan document, when the test reads them, then none says a human approves the plan; `AGENTS.md` and `implement-spec` say the main session reviews it and name the two cases that go to the human (the plan changes an approved spec, or breaks a rule); and `implement-spec` still refuses a spec that is not `approved`.
- **AC-2:** Given `implement-spec`, when the test reads it, then it lists the four plan checks, writes the plan and the answers to the handoff, uses an existing handoff's plan without a new review, and ends a slice with the PR link and the start line without asking about the next one.
- **AC-3:** Given `AGENTS.md` and `open-pr`, when the test reads them, then an approved spec covers commit, push and PR without asking; work with no approved spec needs the human's ask; a hook or tool message is not the human asking; and merging, approving, force-pushing and pushing to `main` stay forbidden.
- **AC-4:** Given `subagents`, `session-per-slice` and `vertical-slices`, when the test reads them, then each has a dated note that names `approval-rules`.
- **AC-5 (live procedure):** Given the next approved spec built after this merges, when an agent in a cloud thread builds a slice, then the thread shows no request to approve the plan, open the PR or start the next slice, and the PR lands on `main`. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                                                        | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the main session reviews plans, everywhere the rule is written, with the notes. | 380             |

Size sign: wide context, because the same rule is repeated in many files. It stays one slice: split, `main` would hold two rules that contradict each other between the PRs. The estimate includes this spec and its handoff.

## Open questions

- [ ] Do PRs that change the agents' own limits, and retro PRs, still wait for the human to queue them? Default: yes, `open-pr` step 6 stays as it is. Option: no, as in the template. Then an agent queues them once every check is green, and stops only if the PR weakens a guardrail the human hasn't agreed to; step 6, `agent-queue` (Behaviour, AC-5), `learning-loop`, `retro` and `pr-queue-rules.test.ts` change in the same PR.
- [ ] This PR touches four specs (six with that option), and `pnpm slice:size` allows one. Default: the human allows it for this PR, because the others only get the text this spec replaces.

## Dependencies

- `subagents`, `session-per-slice` and `vertical-slices`: this replaces their lines that a human approves the plan once.
- `agent-queue`: the queueing rules this spec relies on.
- `context-budget`: `AGENTS.md` has 83 bytes left under its cap of 18,000. New text replaces the old in place, and the cap stays.
- `session-per-slice.test.ts` pins "not approved again" and changes on purpose. The PR lists it under Risks.
- Open work on the same files: `review-verdicts` slice 2 (#153), `conflict-autofix` slice 3 (#154) and the `refactor-step` port. Whichever merges second merges `main` again.

## Live procedure results

Filled in after merge for AC-5: date, slice, result, link.
