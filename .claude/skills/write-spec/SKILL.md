---
name: write-spec
description: Write a new feature spec in docs/specs from the template and leave it as a draft for human review. Use when a feature needs a spec, when the user asks for one, or before building anything that has no approved spec.
---

# write-spec

Purpose: produce `docs/specs/<feature-slug>.md` with `status: draft`. A human approves it. You never implement it.

## Read first

- `AGENTS.md` (in context): Conventions, Golden slice, Limits.
- `docs/specs/README.md`: workflow, how to write criteria, status values and the index.
- `docs/specs/_template.md`: the structure to copy.
- `docs/evidence.md`: basis labels, sources and the options table for open questions.
- `job-notification-app-project-plan.md`: the plan row for this feature, plus any rule it relies on.
- The `AGENTS.md` of each app or package the spec will name: lessons kept there are otherwise first seen after approval.

## Checklist

1. Look for an existing spec: list `docs/specs` and read the index in `docs/specs/README.md`. Check: no spec covers this feature. If one does, edit that spec instead of creating a second (keep its status unless a human says otherwise; a change to an approved spec needs a human). Then look for a brief on the topic in `docs/briefs/`: use it only when it says `status: agreed`, and don't ask again what it settles. With no agreed brief, work from the request unless it is a new idea.
   - A new idea is something that doesn't exist yet, such as a new app, feature or harness layer, that no agreed brief, spec or dated decision describes.
   - A plan row alone doesn't settle an idea.
   - These are not new ideas: a fix, a change to something an existing spec covers, a template port, or a lesson from a retro.
   - When you can't tell, treat the request as a new idea.
   - For a new idea with no agreed brief, say in one line that you start with a few questions, then run `grill-me` before you create the spec file.
   - When the brief is agreed, carry on from it here; the spec's PR holds the brief too.
   - Only the person can skip the interview, by saying so.
   - After a skip, work from the request, and each guess you make becomes an open question.
2. Read the plan row for the feature and every spec it depends on. Check: you can name the dependencies and quote the plan row. If the plan does not support the feature, stop and ask, unless the Decisions in an agreed brief already say yes to going outside the plan; then quote that decision instead of a plan row.
3. Copy `docs/specs/_template.md` to `docs/specs/<feature-slug>.md` (kebab-case slug). Check: the file exists and the frontmatter says `status: draft`. Set `evidence-date` to the day you read the sources.
4. If the feature uses an outside service or site, read its terms and limits first, and design within them: in another project, an approved criterion saved results that the service's terms ban saving. Fill in the problem and the scope. Every **Out** item says where it goes instead (another spec, a later tier, or "not planned"). Check: no Out item is bare.
5. Write the acceptance criteria as `AC-1`, `AC-2`, and so on, each Given / When / Then with a value someone can observe (a count, a stored field, an HTTP status, an email sent or not sent). Check: no vague words such as "fast" or "reliable" without a number.
6. Cover failure paths, not only the happy path. Check: at least one criterion per failure the plan row mentions.
7. Name the test file that proves each criterion. Check: every criterion names one. A criterion checked by a manual procedure says so and describes the procedure. If only a human can run it (outside the sandbox, on GitHub, in their own shell), give the exact commands so they can run them up front.
8. Number criteria once and never renumber. When you drop one, keep the number and write `~~AC-4~~ (removed: reason)`. Check: numbers are unique and ascending.
9. Group the criteria into slices in the `## Slices` table: slice 1 is a walking skeleton (the thinnest end-to-end path, `What ships` starts with `Walking skeleton:`), and each criterion is in exactly one slice. Check each slice against the size signs in `docs/specs/README.md` (Slice rules): split or merge one that shows a sign, or say in the spec why it stays. Then check the `AGENTS.md` Limits: the estimate is within the target (`Core lines per slice`) and the criteria are within the budget (`Acceptance criteria per slice`). The estimate includes tests, because `pnpm slice:size` counts them: expect the tests to be as long as the source or longer. Check: `pnpm check` passes `checkSpecSlices()`. To see what a good slice looks like, copy the file structure of the golden slice listed in the `AGENTS.md` Golden slice section.
10. List every undecided product question under open questions, each with a default you would use and, under it, the options table from `docs/evidence.md`, with the default as its `(recommended)` row. Cite only what you read. When you add a source to an existing spec, read its older sources again, then set `evidence-date` to today. When the recommended option is `judgment` only, say `No data, guide or survey behind this; it is judgment.` Check: no question lacks a default or a table. Do not guess at product behaviour silently. From an agreed brief, write its decisions into the spec, turn each of its assumptions into an open question with a default, and link the brief under Dependencies. List the brief as a file to commit with the spec.
11. Add a row to the index table in `docs/specs/README.md` (spec link, phase, packages, status `draft`) in slug order, as one unpadded line (Prettier does not format that table). If a "not written" row exists for this feature, replace it. Check: the row is present and the status matches the spec.
12. Run `pnpm format`, then `pnpm check`. Check: both exit 0.
13. Stop. Do not write tests or code for the spec. Ask a human to approve it, showing the Slices table in the approval request, and each open question with its options table and default (with the judgment sentence of step 10 where it applies). A human reviews it and sets `status: approved`.

## Stop and report if

- A spec already exists for this feature and the request would contradict it.
- The plan does not support the feature, or the plan row is missing, and no agreed brief says yes to going outside the plan. Ask before writing.
- Product behaviour is ambiguous in a way that changes scope and you cannot give a sensible default.
- `pnpm check` fails for a reason outside your files.
- A slice is over the core-lines target or over budget on criteria, and can't be split without breaking its end-to-end path.

## Report

Reply in this format:

```markdown
## write-spec: <spec slug>

### Files changed

- <path>: <what changed>

### Commands run

- `<command>` → <result>

### Needs human review

- The spec (status: draft).
- Each open question, with its options table (`docs/evidence.md`) and default. When the recommended option is `judgment` only: `No data, guide or survey behind this; it is judgment.`

### Stopped / reason

- <stop reason> (or "None")
```
