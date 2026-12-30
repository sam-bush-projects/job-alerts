---
name: grill-me
description: Interviews the person about an idea and writes a one-page brief both sides agree on. Use when a human brings a new idea, runs /grill-me, or wants to plan or think through something before building it.
---

# grill-me

Draw the plan out of the person, one decision at a time, until you both mean the same thing. It ends in a brief for `write-spec`. An agreed brief is not an approved spec, and nothing is built from a brief alone. Method adapted from Matt Pocock's skills plugin (MIT); this skill doesn't need the plugin.

## Read first

- `AGENTS.md` (in context): the product, Conventions and Boundaries.
- `job-notification-app-project-plan.md`: what the plan says about the idea, and whether it is in the MVP tier.
- `docs/specs/README.md`: the spec index, to see what already covers the idea.
- `docs/briefs/_template.md`: the sections of a brief.
- Any brief on the same topic in `docs/briefs/`, and the code the idea involves.

## Steps

1. Look up facts yourself, in the files above, and ask the person only for decisions.
2. Restate the idea in two or three sentences, so that a wrong reading shows up at once. Even when the idea is clear, restate it, ask one short round and still ask the final question in step 10.
3. If the idea is outside the plan or its MVP tier, say so and ask whether to go on. Record a yes under Decisions in the brief, with the reason.
4. Ask in rounds: each round holds every question that can be answered now. A question that depends on an unanswered one waits for a later round.
5. Number the questions. Give each one a recommended answer and the reason for it, so the person can reply briefly. For example:

   ```text
   1. Who is it for? Recommended: only you, because nothing in the idea needs other users.
   2. What if the page is down? Recommended: retry next run, because a late alert costs little.

   Reply "yes to all", or "2: no, because …".
   ```

6. Cover these topics, skipping any that the idea or the repo already settles:
   - the goal, and who it is for;
   - what success looks like;
   - what is in and out;
   - the main path a user takes;
   - what happens when things go wrong;
   - limits: data, cost, security, deadlines;
   - the smallest useful first version.
7. Follow up on a vague answer. When an answer contradicts an earlier one or the repo, name the conflict and ask; never pick a side silently.
8. End when no question is left open, or when the person says to stop. Every question still open then becomes an assumption, with the recommended answer. When the person says to skip the interview instead, write no brief and go to `write-spec`, which works from the request.
9. Write `docs/briefs/<slug>.md` (kebab-case slug) from `docs/briefs/_template.md`, on about one page, with `status: draft`. If that file exists, continue a draft, and ask before you change an agreed one.
10. Show the brief and ask: "Is this what you want to build?" Only after a yes, set `status: agreed` and put today's date (YYYY-MM-DD) in `agreed-date`. Otherwise change the brief, keep it a draft and ask again.
11. Say that the brief is an uncommitted file, which only this worktree has until it is committed with the first spec's PR.
12. When `write-spec` started the interview, or the person described a new idea without naming a skill, go back to `write-spec` with the agreed brief, without asking whether to go on. Otherwise offer `write-spec` as the next step. When the brief lists more than one spec, name the one to write first.

## Never

- Never write code, tests or a spec during the interview.
- Never set `status: agreed` without the person's yes.
- Never ask the person for a fact you can look up.
- Never treat an agreed brief as an approved spec, or build from it.
- Never put secrets, tokens or real credentials in a brief.

## Stop and report if

- No person is there to answer, as in a CI run or a subagent. Don't answer your own questions; report the questions instead.
- The idea contradicts `AGENTS.md` or an approved spec. Name both and ask which wins.
- A spec already covers the idea. Name it and ask whether to go on.

## Report

Tell the person, in this order:

- the brief's path and status (`draft`, or `agreed` with the date);
- that the brief is uncommitted, and only this worktree has it;
- the assumptions they have not confirmed;
- the specs to write, in order, and which is first.
