---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
evidence-date: 2026-12-26
---

# evidence-based-recommendations: label every recommendation with its basis and source

## Problem

Specs and plans here ask the maintainer to pick between options, each with a default the agent recommends. Nothing asks the agent to say what the default rests on. The maintainer can't tell a choice backed by this repo's own numbers or an official guide from one that is only the model's judgment, or from a "trend" it remembers from training. This ports the template's `evidence-based-recommendations` spec (sam-bush-projects/ai-bootstrap #115, #116 and #117). It follows the "AI-led development harness" section of `job-notification-app-project-plan.md`.

The gap here, on 2026-12-26:

- `docs/specs/_template.md` asks only for "the default you'd pick".
- `write-spec` step 10 asks for "a default you would use", the `planner` for "a recommended default", and `implement-spec` step 3 for nothing.
- The `reviewer` gives a scenario and a fix for each finding, but not the rule or criterion that makes it one.
- A `retro` lesson says where it was written down, but not how the next retro can tell whether it worked.

## Scope

**In:**

- `docs/evidence.md`: four basis labels, what counts as a source for each, the options table, and an age limit for trends.
- The spec template: the options table under Open questions, and `evidence-date` in the frontmatter.
- `checkSpecEvidence()` in `pnpm check`: fails a new spec whose open questions lack the table, a known label, a source or a fresh trend date.
- `write-spec`, `implement-spec` and `planner` show choices in that table, and say so when a recommendation is judgment only.
- `reviewer` names the basis of each blocking and should-fix finding, and checks the sources of new options.
- `retro`: each lesson names the `pnpm retro:collect` column it should move, and the next retro compares it.
- `AGENTS.md`: a pointer to `docs/evidence.md` in Conventions, and a `Trend source max age` value in Limits.

**Out (and where it goes instead):**

- Rewriting the open questions of older specs: not planned. They are decided, and stay exempt by name until they are next changed.
- Checking that a link loads or says what the row claims: not in `pnpm check`, which runs offline (`docs/testing.md`). The author opens each link before citing it. The reviewer can't open links.
- Options offered in chat, outside a spec or plan: only the skill text covers them; no script can check chat.
- `grill-me` briefs: unchanged. An assumption from a brief gets its table when `write-spec` turns it into an open question.
- Raising the 18,000-byte or 200-line limit of `AGENTS.md`: not planned (Behaviour, last part).
- The other copies of the template: each has its own port.

## Behaviour

### Basis labels (`docs/evidence.md`)

Each option has one or more labels, separated by commas:

| Label      | Means                                                 | A valid source                                                                            |
| ---------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `data`     | Measured in this repo or its GitHub history.          | A command in backticks that reproduces it, or a repo path with a line, in backticks.      |
| `practice` | An official guide or named standard for the tool.     | An `https://` link to the vendor's docs or the standard. Not a blog post or forum answer. |
| `trend`    | Where the industry is moving: survey, radar, report.  | An `https://` link and the source's date (`YYYY-MM`).                                     |
| `judgment` | The agent's reasoning, with no data, guide or survey. | None. The Evidence cell gives the reasoning.                                              |

- Cite only what was read. Never give a source or a date from memory.
- When the recommended option is `judgment` only, the ask says: `No data, guide or survey behind this; it is judgment.`
- `evidence-date` is the day the sources were read. A `trend` source may be at most `Trend source max age` months (12) older than it. Ages are compared with that date, not today, so the check gives the same answer on any day.

### Options table

Each open question is a bullet at the start of a line, then a table with the columns `Option`, `Basis`, `Evidence` and `Source`. Exactly one row is marked `(recommended)`, and it is the bullet's default. The Open questions below show the format. A spec with none writes `None open.`

### Checker

`checkSpecEvidence(specsDir, agentsMd)` in `packages/harness/src/specs.ts` reads every spec not in `LEGACY_NO_EVIDENCE`. It returns:

- `<slug>: frontmatter has no evidence-date`
- `<slug>: open question <n> has no options table`
- `<slug>: open question <n> needs exactly one (recommended) row, found <k>`
- `<slug>: open question <n> row "<option>" has unknown basis "<label>"`
- `<slug>: open question <n> row "<option>" (<label>) has no source`
- `<slug>: open question <n> row "<option>" trend source dated <YYYY-MM> is older than <m> months before evidence-date`

A spec with no open questions passes, with or without `evidence-date`. Questions written in another form (numbered, or plain text that doesn't start with "None") fail instead of passing unchecked. Plain text with a `None open.` line of its own, such as the template's guide text, has no open questions, unless it also holds a list, a heading, a table, a `default:` or a `?`.

### Changes from the template's version

- The checker uses the table and section readers already in `specs.ts`.
- The exempt list holds this repo's own specs (first open question).
- The `reviewer` here writes one numbered list of findings, so `Basis:` goes at the end of each blocking and should-fix item. The `**Verdict:**` line and the severity words stay as they are, because the `review-record` hook reads them.
- The retro template here has no "Changes made" section: the lesson table goes under `## Changes`.

### Room in `AGENTS.md`

`AGENTS.md` is 17,984 bytes and 199 lines, against limits of 18,000 bytes and fewer than 200 lines. Slice 1 makes room by joining or shortening lines that repeat each other. It drops no rule and leaves both limits as they are. If that can't be done, it stops and asks.

## Acceptance criteria

Test file: `packages/harness/src/evidence.test.ts`. The numbers match the template's.

- **AC-1:** Given a fixture spec with an open question and no options table, when `checkSpecEvidence()` runs, then it returns `<slug>: open question 1 has no options table`. Given the same spec with a valid table, or a spec that says `None open.`, then it returns no errors. Given a question that is not a `- ` bullet, then it returns the same error. On this repo's own specs, this one included, it returns no errors.
- **AC-2:** Given fixture specs with zero and with two `(recommended)` rows, an unknown basis `opinion`, a `practice` row with no link, a `data` row with no backtick span, a `trend` row with no date, and no `evidence-date`, when the checker runs, then each returns its error from Behaviour, naming the question number and row.
- **AC-3:** Given a `trend` row dated 13 months before `evidence-date` and a `Trend source max age` Limits value of 12, when the checker runs, then it returns the trend-age error. A row dated 12 months before passes. With no such Limits row it returns only `evidence: AGENTS.md Limits has no "Trend source max age" row`.
- **AC-4:** Given `docs/evidence.md`, `docs/specs/_template.md` and `AGENTS.md`, then the evidence doc defines the four labels, the template's frontmatter has `evidence-date` and its Open questions section has the header `| Option | Basis | Evidence | Source |`, and `AGENTS.md` Conventions names `docs/evidence.md`.
- **AC-5:** Given `write-spec`, `implement-spec` and `planner`, then each says to show options in the table from `docs/evidence.md` and to say `it is judgment` when the recommended option is `judgment` only, and the planner's output format has the table header under Questions.
- **AC-6:** Given `reviewer`, then its output format has `Basis:` on the blocking and the should-fix item, and its checklist reports as should-fix a new spec option whose source is missing, a trend older than the Limits value, and a default that isn't the `(recommended)` row.
- **AC-7:** Given the `retro` skill and `docs/retros/_template.md`, then each lesson names the `retro:collect` column it should move, or `no column measures this`, and its value this week, and the retro's steps and Data section compare it with the previous retro's value.

## Slices

One slice per template PR, as `port-template` asks.

| #   | ACs                    | What ships                                                                                                                                                                  | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: `docs/evidence.md`, the template's options table, and `checkSpecEvidence()` in `pnpm check` with its exempt list, Limits row and Conventions line (#115). | 390             |
| 2   | AC-5, AC-6             | The ask: `write-spec`, `implement-spec`, `planner` and `reviewer` name the basis of what they recommend or report (#116).                                                   | 100             |
| 3   | AC-7                   | The loop: a retro lesson names a measure, and the next retro checks whether it moved (#117).                                                                                | 80              |

## Open questions

- **Which specs does the check cover?** Default: A.

  | Option                                       | Basis          | Evidence                                                                                                                                                                                        | Source                        |
  | -------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
  | **A. Every new spec (recommended)**          | data, judgment | 7 of the 11 specs with listed questions are product specs (`MVP`), so a harness-only check would miss most choices. A product choice with no data behind it can say `judgment`, which is cheap. | `grep "^phase:" docs/specs/*` |
  | B. Only harness specs (`phase: Foundations`) | judgment       | Less to write for a product spec, but product defaults would still come with no reason given.                                                                                                   |                               |

- **What happens to the older specs?** Default: A.

  | Option                                                      | Basis    | Evidence                                                                                                                                        | Source                                                                                             |
  | ----------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
  | **A. Exempt the 11 that would fail, by name (recommended)** | data     | Besides the template, 11 specs list questions without the table, all of them approved or implemented. `LEGACY_UNSLICED` already works this way. | `awk '/^## /{p=/Open questions/} p&&/^- /{n[FILENAME]++} END{for(f in n)print f}' docs/specs/*.md` |
  | B. Rewrite their questions                                  | judgment | Consistent, but it writes reasons after the fact for choices already made, and takes slice 1 far over its 400-line target.                      |                                                                                                    |

- **How old may a `trend` source be?** Default: A.

  | Option                         | Basis           | Evidence                                                                                                                    | Source                                                |
  | ------------------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
  | **A. 12 months (recommended)** | trend, judgment | The Thoughtworks Technology Radar comes out twice a year, so 12 months spans two editions. It is also the template's value. | https://www.thoughtworks.com/radar (vol. 35, 2026-11) |
  | B. 6 months                    | judgment        | Fresher, but one late edition would fail a spec.                                                                            |                                                       |

## Decisions

- 2026-12-26: Sam approved the spec with every open question at its default: the check covers every new spec, the 11 older specs that would fail are exempt by name, and a trend source is at most 12 months old.
- 2026-12-27: a `None open.` line below plain text counts as no open questions (template PR 128). The template fails only a line that ends in `?`; here any `?` fails, which the agent chose in PR #221 after a review finding.

## Dependencies

- `vertical-slices` (`specs.ts` and the exempt-by-name pattern), `context-budget` (the `AGENTS.md` limits), `subagents`, `skills`, `pre-push-review` (the `review-record` hook reads the reviewer's report), `learning-loop` and `retro-collect-accuracy` (the columns of `pnpm retro:collect`).
- No human setup.
