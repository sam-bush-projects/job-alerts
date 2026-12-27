# Evidence for recommendations

When you ask a human to choose, say what each option rests on. Spec: `docs/specs/evidence-based-recommendations.md`.

## Basis labels

Each option has one or more labels, separated by commas.

| Label      | Means                                                | A valid source                                                                            |
| ---------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `data`     | Measured in this repo or its GitHub history.         | A command in backticks that reproduces it, or a repo path with a line, in backticks.      |
| `practice` | An official guide or named standard for the tool.    | An `https://` link to the vendor's docs or the standard. Not a blog post or forum answer. |
| `trend`    | Where the industry is moving: survey, radar, report. | An `https://` link and the source's date (`YYYY-MM`).                                     |
| `judgment` | Your reasoning, with no data, guide or survey.       | None. The Evidence cell gives the reasoning.                                              |

- Cite only what you read. Never give a source or a date from memory.
- When the recommended option is `judgment` only, say so in the ask:
  `No data, guide or survey behind this; it is judgment.`

## Options table

Each open question in a spec is a bullet at the start of a line, then a table with these four columns:

```markdown
- **Cap value for `AGENTS.md`.** Default: A.

  | Option                      | Basis    | Evidence                           | Source            |
  | --------------------------- | -------- | ---------------------------------- | ----------------- |
  | **A. 16,000 (recommended)** | data     | `AGENTS.md` is 32,472 bytes today. | `wc -c AGENTS.md` |
  | B. 12,000                   | judgment | Cuts rules agents read every task. |                   |
```

- Mark exactly one row `(recommended)`. It is the bullet's default.
- Write a pipe inside a cell as `\|`.
- No open questions: write `None open.` on its own line with no list. The template's guide text may stay above it. A bullet after it is still checked.
- Text with no bullet and no `None open.` line fails. When other text starts the section, a numbered or indented list, a heading, a table, a `default:` or a `?` anywhere in it fails too.
- Other plain text next to `None open.` or bullets isn't checked (`The cap is undecided.`): never put a question there.

## Freshness

- The spec's frontmatter has `evidence-date: YYYY-MM-DD`, the day the sources were read.
- A `trend` source may be at most `Trend source max age` months older than `evidence-date` (`AGENTS.md` Limits).
- Ages are compared with `evidence-date`, not today, so the check gives the same answer on any day.

## What `pnpm check` checks

`checkSpecEvidence()` in `packages/harness/src/specs.ts` reads every spec with open questions:

- The frontmatter has `evidence-date`.
- Each question has a table with the four columns and one `(recommended)` row.
- Each label is known and has its source. With several dates, the oldest counts; dates inside links or code don't.
- No `trend` source is too old.

It does not load links, read the sources or compare the bullet's default with the recommended row. The reviewer compares the default with the recommended row and reads repo sources, but can't open links. Open each link yourself before you cite it.

Specs older than the check are exempt by name (`LEGACY_NO_EVIDENCE`).
